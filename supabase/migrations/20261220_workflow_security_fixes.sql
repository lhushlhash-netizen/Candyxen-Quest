-- =============================================================================
-- 2026-12-20 Workflow, Security & Contradictory-Behavior Fixes (Idempotent)
-- Run this script once in the Supabase SQL Editor.
-- Safe to re-run multiple times without breaking existing tables or data.
-- =============================================================================

-- 1. Profiles: server-side onboarding_completed flag + auth.users email sync trigger
alter table public.profiles
  add column if not exists onboarding_completed boolean not null default false;
alter table public.profiles
  add column if not exists deleted_at timestamptz;

-- Ensure advertiser_orders & support_tickets columns exist BEFORE functions that reference them
alter table public.advertiser_orders
  add column if not exists refunded_mnt integer not null default 0;
alter table public.advertiser_orders
  add column if not exists refund_status text;
alter table public.advertiser_orders
  add column if not exists refund_mode text;
alter table public.advertiser_orders
  add column if not exists refund_note text;
alter table public.advertiser_orders
  add column if not exists original_payer_bank text;
alter table public.advertiser_orders
  add column if not exists ebarimt_status text not null default 'none';

alter table public.support_tickets
  add column if not exists is_fake_claim boolean not null default false;
alter table public.support_tickets
  add column if not exists image_url text;
alter table public.support_tickets
  add column if not exists wait_until timestamptz;

update public.profiles
  set onboarding_completed = true
  where onboarding_completed = false
    and phone is not null
    and age_group is not null
    and occupation is not null
    and location is not null;

create or replace function public.sync_profile_email_from_auth()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(trim(coalesce(new.email, '')));
  v_canonical text;
begin
  if v_email = '' or v_email = lower(trim(coalesce(old.email, ''))) then
    return new;
  end if;
  if v_email like '%@deleted.candyxen.local' then
    return new;
  end if;

  v_canonical := public.canonicalize_email(v_email);

  update public.profiles
    set email = v_email,
        email_canonical = v_canonical
    where id = new.id;

  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row
  execute function public.sync_profile_email_from_auth();

-- 2. Lock down public.tasks direct SELECT (prevent trapExpectedValue/answer-key leaks)
drop policy if exists "tasks_select_active_or_own" on public.tasks;
revoke select on public.tasks from anon, authenticated;
grant select on public.tasks to service_role;

-- Harden get_advertiser_survey_report (service_role only; k-anonymity >= 5, deterministic hash ordering)
create or replace function public.get_advertiser_survey_report(
  p_task_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_task record;
  v_total integer;
  v_rows jsonb;
begin
  if auth.role() <> 'service_role' then
    if v_uid is null then
      raise exception 'UNAUTHORIZED';
    end if;
  end if;

  select id, creator_id, questions
    into v_task
    from public.tasks
    where id = p_task_id;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if auth.role() <> 'service_role' and v_task.creator_id is distinct from v_uid then
    raise exception 'FORBIDDEN';
  end if;

  select count(*)::integer into v_total
    from public.task_submissions
    where task_id = p_task_id
      and status = 'approved';

  if v_total < 5 then
    return jsonb_build_object(
      'task_id', p_task_id,
      'total_approved', v_total,
      'min_required', 5,
      'locked', true,
      'rows', '[]'::jsonb
    );
  end if;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into v_rows
    from (
      select jsonb_build_object(
        'seed', md5(s.id::text || p_task_id::text),
        'date', to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD'),
        'answers', coalesce(s.answers, '{}'::jsonb)
      ) as item
      from public.task_submissions s
      where s.task_id = p_task_id
        and s.status = 'approved'
      order by md5(s.id::text || p_task_id::text)
    ) sub;

  return jsonb_build_object(
    'task_id', p_task_id,
    'total_approved', v_total,
    'min_required', 5,
    'locked', false,
    'rows', v_rows
  );
end;
$$;
revoke all on function public.get_advertiser_survey_report(uuid) from public, anon, authenticated;
grant execute on function public.get_advertiser_survey_report(uuid) to service_role;

-- Creator-only sanitized tasks RPC (includes inactive/closed/expired + aggregate counts, strips trap questions completely)
drop function if exists public.get_my_tasks();
create or replace function public.get_my_tasks()
returns table (
  id uuid,
  creator_id uuid,
  slug text,
  title text,
  description text,
  category text,
  reward_points integer,
  estimated_minutes integer,
  quota_total integer,
  quota_used integer,
  external_url text,
  instructions text,
  require_screenshot boolean,
  verification_mode text,
  target_handle text,
  telegram_channel text,
  target_age_group text,
  target_occupation text,
  is_featured boolean,
  platform text,
  questions jsonb,
  is_active boolean,
  closes_at timestamptz,
  created_at timestamptz,
  approved_count integer,
  pending_count integer,
  rejected_count integer
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    t.id,
    t.creator_id,
    t.slug,
    t.title,
    t.description,
    t.category,
    t.reward_points,
    t.estimated_minutes,
    t.quota_total,
    t.quota_used,
    t.external_url,
    t.instructions,
    t.require_screenshot,
    t.verification_mode,
    t.target_handle,
    t.telegram_channel,
    t.target_age_group,
    t.target_occupation,
    t.is_featured,
    t.platform,
    case
      when jsonb_typeof(t.questions) = 'array' then (
        select coalesce(
          jsonb_agg(
            (elem - 'trapExpectedValue' - 'correctAnswer' - 'correctAnswers')
          ),
          '[]'::jsonb
        )
        from jsonb_array_elements(t.questions) elem
        where nullif(trim(coalesce(elem->>'trapExpectedValue', '')), '') is null
          and coalesce(elem->>'id', '') not like 'trap_%'
      )
      else null
    end as questions,
    t.is_active,
    t.closes_at,
    t.created_at,
    coalesce((
      select count(*)::integer from public.task_submissions s
      where s.task_id = t.id and s.status = 'approved'
    ), 0) as approved_count,
    coalesce((
      select count(*)::integer from public.task_submissions s
      where s.task_id = t.id and s.status = 'pending'
    ), 0) as pending_count,
    coalesce((
      select count(*)::integer from public.task_submissions s
      where s.task_id = t.id and s.status = 'rejected'
    ), 0) as rejected_count
  from public.tasks t
  where auth.uid() is not null
    and t.creator_id = auth.uid()
  order by t.created_at desc;
$$;
revoke all on function public.get_my_tasks() from public, anon;
grant execute on function public.get_my_tasks() to authenticated, service_role;

-- 2b. SECURITY DEFINER submission helpers & RPCs so public.tasks stays completely revoked from anon/authenticated
create or replace function public.can_submit_to_task(
  p_task_id uuid,
  p_user_id uuid
) returns boolean
language sql
security definer
set search_path = public, pg_temp
as $$
  select (auth.role() = 'service_role' or p_user_id = auth.uid())
    and exists (
      select 1
      from public.tasks t
      where t.id = p_task_id
        and t.is_active = true
        and (t.closes_at is null or t.closes_at > now())
        and t.quota_used < t.quota_total
        and t.creator_id is distinct from p_user_id
        and not exists (
          select 1 from public.advertiser_orders ao
          where ao.published_task_id = t.id
            and (ao.status = 'refunded' or ao.refund_status in ('requested', 'completed'))
        )
    );
$$;
revoke all on function public.can_submit_to_task(uuid, uuid) from public, anon;
grant execute on function public.can_submit_to_task(uuid, uuid) to authenticated, service_role;

drop function if exists public.get_my_submissions();
create or replace function public.get_my_submissions()
returns table (
  id uuid,
  task_id uuid,
  user_id uuid,
  task_title text,
  task_reward_points integer,
  task_category text,
  proof_text text,
  proof_image_url text,
  proof_image_hash text,
  ai_verified boolean,
  ai_note text,
  device_hash text,
  duration_sec integer,
  quality_score integer,
  fraud_flags jsonb,
  status text,
  created_at timestamptz
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    s.id,
    s.task_id,
    s.user_id,
    coalesce(t.title, 'Даалгавар') as task_title,
    coalesce(t.reward_points, 0) as task_reward_points,
    coalesce(t.category, 'social') as task_category,
    s.proof_text,
    s.proof_image_url,
    s.proof_image_hash,
    s.ai_verified,
    s.ai_note,
    s.device_hash,
    s.duration_sec,
    s.quality_score,
    s.fraud_flags,
    s.status,
    s.created_at
  from public.task_submissions s
  left join public.tasks t on t.id = s.task_id
  where auth.uid() is not null
    and s.user_id = auth.uid()
  order by s.created_at desc;
$$;
revoke all on function public.get_my_submissions() from public, anon;
grant execute on function public.get_my_submissions() to authenticated, service_role;

drop function if exists public.submit_my_task_proof(uuid, text, text, text, text);
create or replace function public.submit_my_task_proof(
  p_task_id uuid,
  p_proof_text text,
  p_proof_image_url text default null,
  p_proof_image_hash text default null,
  p_ai_note text default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_task record;
  v_clean_proof text := left(trim(coalesce(p_proof_text, '')), 500);
  v_clean_img text := nullif(trim(coalesce(p_proof_image_url, '')), '');
  v_clean_hash text := null;
  v_allowed_ages text[];
  v_allowed_occs text[];
  v_sub_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if char_length(v_clean_proof) < 3 then
    raise exception 'INVALID_PROOF';
  end if;

  select is_banned, deleted_at, onboarding_completed, phone, age_group, occupation, location
    into v_profile
    from public.profiles
    where id = v_uid;

  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    raise exception 'ONBOARDING_REQUIRED';
  end if;

  select * into v_task
    from public.tasks
    where id = p_task_id
    for share;

  if not found
    or not v_task.is_active
    or (v_task.closes_at is not null and v_task.closes_at <= now())
    or v_task.quota_used >= v_task.quota_total then
    raise exception 'TASK_UNAVAILABLE';
  end if;

  if v_task.category <> 'social' or coalesce(v_task.verification_mode, 'manual') = 'telegram' then
    raise exception 'INVALID_TASK_MODE';
  end if;

  if v_task.creator_id is not null and v_task.creator_id = v_uid then
    raise exception 'OWN_CAMPAIGN';
  end if;

  if exists (
    select 1 from public.advertiser_orders ao
    where ao.published_task_id = p_task_id
      and (ao.status = 'refunded' or ao.refund_status in ('requested', 'completed'))
  ) then
    raise exception 'TASK_REFUNDED';
  end if;

  if coalesce(nullif(trim(v_task.target_age_group), ''), 'all') <> 'all' then
    v_allowed_ages := string_to_array(replace(v_task.target_age_group, ' ', ''), ',');
    if not (coalesce(v_profile.age_group, '') = any(v_allowed_ages)) then
      raise exception 'DEMOGRAPHIC_MISMATCH';
    end if;
  end if;

  if coalesce(nullif(trim(v_task.target_occupation), ''), 'all') <> 'all' then
    v_allowed_occs := string_to_array(replace(v_task.target_occupation, ' ', ''), ',');
    if not (coalesce(v_profile.occupation, '') = any(v_allowed_occs)) then
      raise exception 'DEMOGRAPHIC_MISMATCH';
    end if;
  end if;

  if exists (
    select 1 from public.task_submissions
    where task_id = p_task_id and user_id = v_uid
  ) then
    raise exception 'ALREADY_SUBMITTED';
  end if;

  if v_clean_img is not null then
    if char_length(v_clean_img) > 350000
      or v_clean_img !~ '^data:image/(?:webp|png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$' then
      v_clean_img := null;
    end if;
  end if;

  if coalesce(v_task.require_screenshot, false) and v_clean_img is null then
    raise exception 'SCREENSHOT_REQUIRED';
  end if;

  v_clean_hash := case when v_clean_img is not null then md5(v_clean_img) else null end;

  if v_clean_hash is not null and exists (
    select 1 from public.task_submissions
    where proof_image_hash = v_clean_hash
  ) then
    raise exception 'DUPLICATE_IMAGE';
  end if;

  begin
    insert into public.task_submissions (
      task_id, user_id, proof_text, proof_image_url, proof_image_hash, ai_note, status, ai_verified
    ) values (
      p_task_id, v_uid, v_clean_proof, v_clean_img, v_clean_hash, null, 'pending', false
    )
    returning id into v_sub_id;
  exception when unique_violation then
    if sqlerrm like '%idx_unique_proof_image_hash%' then
      raise exception 'DUPLICATE_IMAGE';
    end if;
    raise exception 'ALREADY_SUBMITTED';
  end;

  return v_sub_id;
end;
$$;
revoke all on function public.submit_my_task_proof(uuid, text, text, text, text) from public, anon;
grant execute on function public.submit_my_task_proof(uuid, text, text, text, text) to authenticated, service_role;

-- 2c. Lightweight full-history milestone & task completion summary RPC (fixes point_ledger limit(50) truncation)
drop function if exists public.get_my_progress_summary();
create or replace function public.get_my_progress_summary()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_claimed text[];
  v_offerwall_count integer := 0;
  v_approved_social integer := 0;
  v_approved_total integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object(
      'claimed_milestone_keys', '[]'::jsonb,
      'offerwall_completions_count', 0,
      'approved_social_count', 0,
      'approved_total_count', 0
    );
  end if;

  select coalesce(array_agg(distinct split_part(reference_id, ':', 2)), array[]::text[])
    into v_claimed
    from public.point_ledger
    where user_id = v_uid
      and source = 'milestone'
      and reference_id is not null
      and split_part(reference_id, ':', 2) <> '';

  select count(*)::integer into v_offerwall_count
    from public.point_ledger
    where user_id = v_uid
      and entry_type = 'offerwall'
      and amount > 0;

  select count(*)::integer into v_approved_total
    from public.task_submissions
    where user_id = v_uid
      and status = 'approved';

  select count(*)::integer into v_approved_social
    from public.task_submissions ts
    join public.tasks t on t.id = ts.task_id
    where ts.user_id = v_uid
      and ts.status = 'approved'
      and t.category = 'social';

  return jsonb_build_object(
    'claimed_milestone_keys', to_jsonb(coalesce(v_claimed, array[]::text[])),
    'offerwall_completions_count', v_offerwall_count,
    'approved_social_count', v_approved_social,
    'approved_total_count', v_approved_total
  );
end;
$$;
revoke all on function public.get_my_progress_summary() from public, anon;
grant execute on function public.get_my_progress_summary() to authenticated, service_role;

-- 3. Lock down direct INSERT on public.task_submissions (all manual submissions must use submit_my_task_proof RPC)
drop policy if exists "submissions_insert_own" on public.task_submissions;
revoke insert on public.task_submissions from anon, authenticated;
grant insert on public.task_submissions to service_role;

-- 4. Harden toggle_my_task_active (check is_banned, deleted_at, closes_at, quota, refunded orders)
create or replace function public.toggle_my_task_active(
  p_task_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_task record;
  v_next boolean;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select is_banned, deleted_at into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  select * into v_task
    from public.tasks
    where id = p_task_id
      and creator_id = v_uid
    for update;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  if not v_task.is_active then
    if v_task.closes_at is not null and v_task.closes_at <= now() then
      raise exception 'TASK_EXPIRED';
    end if;
    if v_task.quota_used >= v_task.quota_total then
      raise exception 'TASK_FULL';
    end if;
    if exists (
      select 1 from public.advertiser_orders ao
      where ao.published_task_id = p_task_id
        and (ao.status = 'refunded' or ao.refund_status in ('requested', 'completed'))
    ) then
      raise exception 'TASK_REFUNDED';
    end if;
  end if;

  v_next := not v_task.is_active;
  update public.tasks
    set is_active = v_next,
        updated_at = now()
    where id = p_task_id;

  return v_next;
end;
$$;
revoke all on function public.toggle_my_task_active(uuid) from public, anon;
grant execute on function public.toggle_my_task_active(uuid) to authenticated, service_role;

-- 4b. Shared 5-branch payout destination canonicalizer (matches request_redemption exactly)
create or replace function public.canonicalize_payout_destination(
  p_account_type text,
  p_destination text
) returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_account_type = 'cash' then
      coalesce(
        substring(upper(regexp_replace(lower(trim(coalesce(p_destination, ''))), '\s+', '', 'g')) from 'MN[0-9]{14,18}'),
        regexp_replace(lower(trim(coalesce(p_destination, ''))), '[^a-z0-9]', '', 'g')
      )
    when p_account_type = 'mlbb' then
      regexp_replace(
        coalesce(
          substring(lower(trim(coalesce(p_destination, ''))) from '^\d{5,12}\s*\(\d{2,6}\)'),
          lower(trim(coalesce(p_destination, '')))
        ),
        '[^0-9()]', '', 'g'
      )
    when p_account_type in ('pubg', 'freefire') then
      regexp_replace(lower(trim(coalesce(p_destination, ''))), '\D', '', 'g')
    when p_account_type = 'roblox' then
      regexp_replace(lower(trim(coalesce(p_destination, ''))), '^@|\s+', '', 'g')
    else
      regexp_replace(lower(trim(coalesce(p_destination, ''))), '\s+', '', 'g')
  end;
$$;

-- 5. Harden cancel_my_redemption (check is_banned, deleted_at, full 5-branch payout lock canonicalization)
create or replace function public.cancel_my_redemption(
  p_redemption_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_red record;
  v_reward record;
  v_lock_dest text;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select is_banned, deleted_at into v_profile from public.profiles where id = v_uid for update;
  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  select * into v_red
    from public.redemptions
    where id = p_redemption_id
      and user_id = v_uid
    for update;

  if not found or v_red.status <> 'pending' then
    raise exception 'CANNOT_CANCEL';
  end if;

  update public.redemptions
    set status = 'cancelled'
    where id = p_redemption_id
      and user_id = v_uid
      and status = 'pending';

  update public.profiles
    set points_balance = points_balance + v_red.points_cost
    where id = v_uid;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
  values (
    v_uid,
    v_red.points_cost,
    'refund',
    'refund',
    p_redemption_id::text,
    'Таталт цуцалсан буцаалт: ' || v_red.reward_title
  )
  on conflict (source, reference_id) do nothing;

  select account_type into v_reward
    from public.reward_catalog
    where key = v_red.reward_key;

  if found then
    v_lock_dest := public.canonicalize_payout_destination(v_reward.account_type, v_red.destination);

    if not exists (
      select 1
      from public.redemptions r
      join public.reward_catalog rc on rc.key = r.reward_key
      where r.user_id = v_uid
        and r.id <> p_redemption_id
        and r.status in ('pending', 'processing', 'paid')
        and rc.account_type = v_reward.account_type
        and public.canonicalize_payout_destination(rc.account_type, r.destination) = v_lock_dest
    ) then
      delete from public.payout_accounts
        where user_id = v_uid
          and account_type = v_reward.account_type
          and account_value = v_lock_dest;
    end if;
  end if;

  return true;
end;
$$;
revoke all on function public.cancel_my_redemption(uuid) from public, anon;
grant execute on function public.cancel_my_redemption(uuid) to authenticated, service_role;

-- 6. Fix review_redemption: release payout_accounts lock using full 5-branch canonicalization when refunding
create or replace function public.review_redemption(
  p_redemption_id uuid,
  p_paid boolean,
  p_delivery_note text
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_red record;
  v_reward record;
  v_lock_dest text;
begin
  if auth.role() <> 'service_role' and not exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  ) then
    raise exception 'ADMIN_ONLY';
  end if;

  select * into v_red from public.redemptions where id = p_redemption_id for update;
  if not found or v_red.status not in ('pending', 'processing') then
    return false;
  end if;

  if p_paid then
    update public.redemptions
      set status = 'paid',
          delivery_note = coalesce(nullif(trim(p_delivery_note), ''), 'Амжилттай олгогдлоо')
      where id = p_redemption_id;
  else
    update public.redemptions
      set status = 'refunded',
          delivery_note = coalesce(nullif(trim(p_delivery_note), ''), 'Мэдээлэл буруу тул оноо буцаагдлаа')
      where id = p_redemption_id;

    update public.profiles
      set points_balance = points_balance + v_red.points_cost
      where id = v_red.user_id;

    insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
      values (v_red.user_id, v_red.points_cost, 'refund', 'refund', p_redemption_id::text, 'Буцаалт: ' || v_red.reward_title)
      on conflict (source, reference_id) do nothing;

    select account_type into v_reward
      from public.reward_catalog
      where key = v_red.reward_key;

    if found then
      v_lock_dest := public.canonicalize_payout_destination(v_reward.account_type, v_red.destination);

      if not exists (
        select 1
        from public.redemptions r
        join public.reward_catalog rc on rc.key = r.reward_key
        where r.user_id = v_red.user_id
          and r.id <> p_redemption_id
          and r.status in ('pending', 'processing', 'paid')
          and rc.account_type = v_reward.account_type
          and public.canonicalize_payout_destination(rc.account_type, r.destination) = v_lock_dest
      ) then
        delete from public.payout_accounts
          where user_id = v_red.user_id
            and account_type = v_reward.account_type
            and account_value = v_lock_dest;
      end if;
    end if;
  end if;

  return true;
end;
$$;
revoke all on function public.review_redemption(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.review_redemption(uuid, boolean, text) to service_role;

-- 7. Harden credit_offerwall_postback (skip banned/deleted users & banned/deleted referrers)
create or replace function public.credit_offerwall_postback(
  p_user_id uuid,
  p_source text,
  p_reference_id text,
  p_points integer,
  p_description text
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile record;
  v_ref_profile record;
  v_ref_rate numeric;
  v_ref_bonus integer;
  v_orig_ref text;
  v_orig_points integer;
  v_effective_points integer := p_points;
begin
  if auth.role() <> 'service_role' then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_points = 0 then
    return false;
  end if;

  if exists (
    select 1 from public.point_ledger
    where source = p_source and reference_id = p_reference_id
  ) then
    return false;
  end if;

  if p_points < 0 then
    v_orig_ref := regexp_replace(p_reference_id, '^(cb_|rev_)', '');
    select amount into v_orig_points
      from public.point_ledger
      where source = p_source
        and reference_id = v_orig_ref
        and user_id = p_user_id
        and amount > 0
      limit 1;

    if not found then
      return false;
    end if;
    v_effective_points := -least(abs(p_points), v_orig_points);
  end if;

  select points_balance, referred_by, is_banned, deleted_at
    into v_profile
    from public.profiles
    where id = p_user_id
    for update;

  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    return false;
  end if;

  update public.profiles
    set points_balance = greatest(0, points_balance + v_effective_points)
    where id = p_user_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (p_user_id, v_effective_points, 'offerwall', p_source, p_reference_id, p_description);

  if v_effective_points > 0 and v_profile.referred_by is not null and v_profile.referred_by <> p_user_id then
    select id, is_banned, deleted_at, email
      into v_ref_profile
      from public.profiles
      where id = v_profile.referred_by
      for update;

    if found and not v_ref_profile.is_banned and v_ref_profile.deleted_at is null and coalesce(v_ref_profile.email, '') not like 'deleted_%' then
      v_ref_rate := public.get_referral_commission_rate(v_profile.referred_by);
      v_ref_bonus := floor(v_effective_points * v_ref_rate)::integer;
      if v_ref_bonus > 0 then
        update public.profiles
          set points_balance = points_balance + v_ref_bonus,
              referral_earned_points = referral_earned_points + v_ref_bonus
          where id = v_profile.referred_by;

        insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
          values (
            v_profile.referred_by,
            v_ref_bonus,
            'referral_bonus',
            'ref_' || p_source,
            p_reference_id,
            'Урилгын ' || round(v_ref_rate * 100)::integer || '% урамшуулал (' || p_description || ')'
          )
          on conflict (source, reference_id) do nothing;
      end if;
    end if;
  end if;

  return true;
end;
$$;
revoke all on function public.credit_offerwall_postback(uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.credit_offerwall_postback(uuid, text, text, integer, text) to service_role;

-- 8. Harden review_submission (quota cap reserves pending slots on refund + check user not banned/deleted + skip banned/deleted referrers)
create or replace function public.review_submission(
  p_submission_id uuid,
  p_approve boolean
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub record;
  v_task record;
  v_profile record;
  v_ref_profile record;
  v_bonus_rate numeric := 0;
  v_rank_bonus integer := 0;
  v_total_earned integer := 0;
  v_ref_rate numeric;
  v_ref_bonus integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'SERVICE_ROLE_ONLY';
  end if;

  select * into v_sub
    from public.task_submissions
    where id = p_submission_id
    for update;

  if not found or v_sub.status <> 'pending' then
    return false;
  end if;

  select * into v_task from public.tasks where id = v_sub.task_id for update;

  if p_approve then
    if not found or v_task.quota_used >= v_task.quota_total then
      return false;
    end if;

    select referred_by, hidden_rank_score, is_banned, deleted_at into v_profile
      from public.profiles
      where id = v_sub.user_id
      for update;

    if not found or v_profile.is_banned or v_profile.deleted_at is not null then
      return false;
    end if;

    update public.task_submissions set status = 'approved' where id = p_submission_id;
    update public.tasks set quota_used = least(quota_total, quota_used + 1) where id = v_sub.task_id;

    v_bonus_rate := case
      when coalesce(v_profile.hidden_rank_score, 0) >= 1600 then 0.10
      when coalesce(v_profile.hidden_rank_score, 0) >= 1000 then 0.08
      when coalesce(v_profile.hidden_rank_score, 0) >= 600 then 0.06
      when coalesce(v_profile.hidden_rank_score, 0) >= 300 then 0.04
      when coalesce(v_profile.hidden_rank_score, 0) >= 100 then 0.02
      else 0
    end;
    v_rank_bonus := round(v_task.reward_points * v_bonus_rate)::integer;
    v_total_earned := v_task.reward_points + v_rank_bonus;

    update public.profiles
      set points_balance = points_balance + v_total_earned,
          hidden_rank_score = hidden_rank_score + 40,
          trust_score = least(100, trust_score + 5)
      where id = v_sub.user_id;

    insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (v_sub.user_id, v_task.reward_points, 'task', 'submission', p_submission_id::text, v_task.title)
    on conflict (source, reference_id) do nothing;

    if v_rank_bonus > 0 then
      insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
      values (v_sub.user_id, v_rank_bonus, 'rank_bonus', 'rank_submission', p_submission_id::text, 'Rank урамшуулал (' || v_task.title || ')')
      on conflict (source, reference_id) do nothing;
    end if;

    if v_profile.referred_by is not null and v_profile.referred_by <> v_sub.user_id then
      select id, is_banned, deleted_at, email
        into v_ref_profile
        from public.profiles
        where id = v_profile.referred_by
        for update;

      if found and not v_ref_profile.is_banned and v_ref_profile.deleted_at is null and coalesce(v_ref_profile.email, '') not like 'deleted_%' then
        v_ref_rate := public.get_referral_commission_rate(v_profile.referred_by);
        v_ref_bonus := floor(v_total_earned * v_ref_rate)::integer;
        if v_ref_bonus > 0 then
          update public.profiles
            set points_balance = points_balance + v_ref_bonus,
                referral_earned_points = referral_earned_points + v_ref_bonus
            where id = v_profile.referred_by;

          insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
          values (
            v_profile.referred_by, v_ref_bonus, 'referral_bonus', 'ref_submission', p_submission_id::text,
            'Урилгын ' || round(v_ref_rate * 100)::integer || '% урамшуулал (' || v_task.title || ')'
          ) on conflict (source, reference_id) do nothing;
        end if;
      end if;
    end if;
  else
    update public.task_submissions set status = 'rejected' where id = p_submission_id;
  end if;

  return true;
end;
$$;
revoke all on function public.review_submission(uuid, boolean) from public, anon, authenticated;
grant execute on function public.review_submission(uuid, boolean) to service_role;

-- 9. Harden complete_verified_survey (closes_at + only stamp last_trust_penalty_at when penalty > 0 + skip banned/deleted referrers)
create or replace function public.complete_verified_survey(
  p_user_id uuid,
  p_task_id uuid,
  p_passed boolean,
  p_duration_sec integer,
  p_quality_score integer,
  p_fraud_flags jsonb,
  p_trust_penalty integer,
  p_reason text,
  p_device_hash text,
  p_answers jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile record;
  v_ref_profile record;
  v_task record;
  v_bonus_rate numeric := 0;
  v_rank_bonus integer := 0;
  v_total_earned integer := 0;
  v_rank_xp integer := 0;
  v_ref_rate numeric;
  v_ref_bonus integer := 0;
  v_applied_penalty integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'USER_NOT_FOUND');
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'ONBOARDING_REQUIRED');
  end if;

  if v_profile.trust_score < 60 then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'TRUST_RESTRICTED');
  end if;

  select * into v_task from public.tasks where id = p_task_id and is_active = true for update;
  if not found
    or (v_task.closes_at is not null and v_task.closes_at <= now())
    or v_task.quota_used >= v_task.quota_total
    or exists (
      select 1 from public.advertiser_orders ao
      where ao.published_task_id = p_task_id
        and (ao.status = 'refunded' or ao.refund_status in ('requested', 'completed'))
    ) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'TASK_UNAVAILABLE');
  end if;

  if v_task.creator_id is not null and v_task.creator_id = p_user_id then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'OWN_CAMPAIGN');
  end if;

  if exists (select 1 from public.task_submissions where task_id = p_task_id and user_id = p_user_id) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'ALREADY_SUBMITTED');
  end if;

  if not p_passed then
    v_applied_penalty := greatest(0, coalesce(p_trust_penalty, 15));
    insert into public.task_submissions (
      task_id, user_id, proof_text, duration_sec, device_hash, quality_score, fraud_flags, passed_trap, status
    ) values (
      p_task_id, p_user_id, left(coalesce(p_reason, 'Rejected'), 500), p_duration_sec, nullif(trim(p_device_hash), ''),
      p_quality_score, coalesce(p_fraud_flags, '[]'::jsonb), false, 'rejected'
    );

    update public.profiles
      set trust_score = greatest(0, trust_score - v_applied_penalty),
          last_trust_penalty_at = case
            when v_applied_penalty > 0 then now()
            else last_trust_penalty_at
          end
      where id = p_user_id;

    return jsonb_build_object('ok', false, 'points_earned', 0);
  end if;

  v_bonus_rate := case
    when v_profile.hidden_rank_score >= 1600 then 0.10
    when v_profile.hidden_rank_score >= 1000 then 0.08
    when v_profile.hidden_rank_score >= 600 then 0.06
    when v_profile.hidden_rank_score >= 300 then 0.04
    when v_profile.hidden_rank_score >= 100 then 0.02
    else 0
  end;

  v_rank_bonus := round(v_task.reward_points * v_bonus_rate)::integer;
  v_total_earned := v_task.reward_points + v_rank_bonus;
  v_rank_xp := case when coalesce(p_quality_score, 0) >= 90 then 85 else 65 end;

  insert into public.task_submissions (
    task_id, user_id, proof_text, answers, duration_sec, device_hash, quality_score, fraud_flags, passed_trap, status
  ) values (
    p_task_id, p_user_id, 'Verified survey', p_answers, p_duration_sec, nullif(trim(p_device_hash), ''),
    p_quality_score, coalesce(p_fraud_flags, '[]'::jsonb), true, 'approved'
  );

  update public.tasks set quota_used = least(quota_total, quota_used + 1) where id = p_task_id;
  update public.profiles
    set points_balance = points_balance + v_total_earned,
        hidden_rank_score = hidden_rank_score + v_rank_xp,
        completed_surveys_count = completed_surveys_count + 1,
        trust_score = least(100, trust_score + 5)
    where id = p_user_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (p_user_id, v_task.reward_points, 'survey', 'survey', p_task_id::text || ':' || p_user_id::text, v_task.title);

  if v_rank_bonus > 0 then
    insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
      values (p_user_id, v_rank_bonus, 'rank_bonus', 'rank_survey', p_task_id::text || ':' || p_user_id::text, 'Rank урамшуулал (' || v_task.title || ')');
  end if;

  if v_profile.referred_by is not null and v_profile.referred_by <> p_user_id then
    select id, is_banned, deleted_at, email
      into v_ref_profile
      from public.profiles
      where id = v_profile.referred_by
      for update;

    if found and not v_ref_profile.is_banned and v_ref_profile.deleted_at is null and coalesce(v_ref_profile.email, '') not like 'deleted_%' then
      v_ref_rate := public.get_referral_commission_rate(v_profile.referred_by);
      v_ref_bonus := floor(v_total_earned * v_ref_rate)::integer;
      if v_ref_bonus > 0 then
        update public.profiles
          set points_balance = points_balance + v_ref_bonus,
              referral_earned_points = referral_earned_points + v_ref_bonus
          where id = v_profile.referred_by;

        insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
          values (
            v_profile.referred_by, v_ref_bonus, 'referral_bonus', 'ref_survey',
            p_task_id::text || ':' || p_user_id::text,
            'Урилгын ' || round(v_ref_rate * 100)::integer || '% урамшуулал (' || v_task.title || ')'
          ) on conflict (source, reference_id) do nothing;
      end if;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'points_earned', v_total_earned, 'rank_bonus', v_rank_bonus);
end;
$$;
revoke all on function public.complete_verified_survey(uuid, uuid, boolean, integer, integer, jsonb, integer, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.complete_verified_survey(uuid, uuid, boolean, integer, integer, jsonb, integer, text, text, jsonb) to service_role;

-- 10. Harden complete_auto_task (closes_at + skip banned/deleted referrers)
create or replace function public.complete_auto_task(
  p_user_id uuid,
  p_task_id uuid,
  p_proof_text text,
  p_note text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile record;
  v_ref_profile record;
  v_task record;
  v_bonus_rate numeric := 0;
  v_rank_bonus integer := 0;
  v_total_earned integer := 0;
  v_ref_rate numeric;
  v_ref_bonus integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'USER_RESTRICTED');
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'ONBOARDING_REQUIRED');
  end if;

  select * into v_task from public.tasks where id = p_task_id and is_active = true for update;
  if not found
    or (v_task.closes_at is not null and v_task.closes_at <= now())
    or v_task.quota_used >= v_task.quota_total
    or exists (
      select 1 from public.advertiser_orders ao
      where ao.published_task_id = p_task_id
        and (ao.status = 'refunded' or ao.refund_status in ('requested', 'completed'))
    ) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'TASK_UNAVAILABLE');
  end if;

  if v_task.creator_id is not null and v_task.creator_id = p_user_id then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'OWN_CAMPAIGN');
  end if;

  if exists (select 1 from public.task_submissions where task_id = p_task_id and user_id = p_user_id) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'ALREADY_SUBMITTED');
  end if;

  if nullif(trim(coalesce(p_proof_text, '')), '') is not null and exists (
    select 1 from public.task_submissions
    where task_id = p_task_id
      and lower(trim(proof_text)) = lower(trim(p_proof_text))
  ) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'TELEGRAM_ALREADY_USED');
  end if;

  v_bonus_rate := case
    when v_profile.hidden_rank_score >= 1600 then 0.10
    when v_profile.hidden_rank_score >= 1000 then 0.08
    when v_profile.hidden_rank_score >= 600 then 0.06
    when v_profile.hidden_rank_score >= 300 then 0.04
    when v_profile.hidden_rank_score >= 100 then 0.02
    else 0
  end;

  v_rank_bonus := round(v_task.reward_points * v_bonus_rate)::integer;
  v_total_earned := v_task.reward_points + v_rank_bonus;

  insert into public.task_submissions (
    task_id, user_id, proof_text, ai_verified, ai_note, status
  ) values (
    p_task_id, p_user_id, left(coalesce(p_proof_text, ''), 300), true, left(coalesce(p_note, ''), 300), 'approved'
  );

  update public.tasks set quota_used = least(quota_total, quota_used + 1) where id = p_task_id;
  update public.profiles
    set points_balance = points_balance + v_total_earned,
        hidden_rank_score = hidden_rank_score + 40
    where id = p_user_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (p_user_id, v_task.reward_points, 'task', 'auto_task', p_task_id::text || ':' || p_user_id::text, v_task.title);

  if v_rank_bonus > 0 then
    insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
      values (p_user_id, v_rank_bonus, 'rank_bonus', 'rank_task', p_task_id::text || ':' || p_user_id::text, 'Rank урамшуулал (' || v_task.title || ')');
  end if;

  if v_profile.referred_by is not null and v_profile.referred_by <> p_user_id then
    select id, is_banned, deleted_at, email
      into v_ref_profile
      from public.profiles
      where id = v_profile.referred_by
      for update;

    if found and not v_ref_profile.is_banned and v_ref_profile.deleted_at is null and coalesce(v_ref_profile.email, '') not like 'deleted_%' then
      v_ref_rate := public.get_referral_commission_rate(v_profile.referred_by);
      v_ref_bonus := floor(v_total_earned * v_ref_rate)::integer;
      if v_ref_bonus > 0 then
        update public.profiles
          set points_balance = points_balance + v_ref_bonus,
              referral_earned_points = referral_earned_points + v_ref_bonus
          where id = v_profile.referred_by;

        insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
          values (
            v_profile.referred_by, v_ref_bonus, 'referral_bonus', 'ref_task',
            p_task_id::text || ':' || p_user_id::text,
            'Урилгын ' || round(v_ref_rate * 100)::integer || '% урамшуулал (' || v_task.title || ')'
          ) on conflict (source, reference_id) do nothing;
      end if;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'points_earned', v_total_earned, 'rank_bonus', v_rank_bonus);
end;
$$;
revoke all on function public.complete_auto_task(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.complete_auto_task(uuid, uuid, text, text) to service_role;

-- 10b. Harden claim_daily_checkin (check deleted_at is null)
create or replace function public.claim_daily_checkin(
  p_user_id uuid
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile record;
  v_today date := current_date;
  v_next_streak integer;
  v_earned integer;
  v_trust_bump integer := 0;
begin
  if auth.role() <> 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_profile
    from public.profiles
    where id = p_user_id
    for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  if v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_BANNED';
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    raise exception 'ONBOARDING_REQUIRED';
  end if;

  if v_profile.last_checkin_date = v_today then
    raise exception 'ALREADY_CHECKED_IN';
  end if;

  if v_profile.last_checkin_date = (v_today - 1) then
    v_next_streak := (v_profile.checkin_streak % 7) + 1;
  else
    v_next_streak := 1;
  end if;

  v_earned := case when v_next_streak = 7 then 150 else 30 end;

  if v_profile.trust_score < 100 and (
    v_profile.last_trust_penalty_at is null
    or v_profile.last_trust_penalty_at <= now() - interval '7 days'
  ) then
    v_trust_bump := 15;
  end if;

  update public.profiles
    set points_balance = points_balance + v_earned,
        hidden_rank_score = hidden_rank_score + 15,
        last_checkin_date = v_today,
        checkin_streak = v_next_streak,
        trust_score = least(100, trust_score + v_trust_bump),
        last_trust_penalty_at = case when v_trust_bump > 0 then now() else last_trust_penalty_at end
    where id = p_user_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (
      p_user_id,
      v_earned,
      'checkin',
      'checkin',
      p_user_id::text || ':' || v_today::text,
      'Өдрийн ирц (' || v_next_streak || '-р өдөр)'
    );

  return v_earned;
end;
$$;
revoke all on function public.claim_daily_checkin(uuid) from public, anon;
grant execute on function public.claim_daily_checkin(uuid) to authenticated, service_role;

-- 11. Harden update_my_profile_settings (is_banned + deleted_at + ONLY stamp demographics_updated_at when v_demo_changed)
create or replace function public.update_my_profile_settings(
  p_display_name text,
  p_hide_name boolean,
  p_hide_points boolean,
  p_age_group text,
  p_occupation text,
  p_location text
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_name text := left(trim(coalesce(p_display_name, '')), 48);
  v_profile record;
  v_next_age text;
  v_next_occ text;
  v_next_loc text;
  v_demo_changed boolean := false;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if length(v_clean_name) < 2 then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;

  select is_banned, deleted_at, age_group, occupation, location, demographics_updated_at
    into v_profile
    from public.profiles
    where id = v_uid
    for update;

  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  v_next_age := case
    when trim(coalesce(p_age_group, '')) in ('13-17', '18-24', '25-34', '35+') then trim(p_age_group)
    else v_profile.age_group
  end;
  v_next_occ := case
    when trim(coalesce(p_occupation, '')) in ('student_school', 'student_uni', 'employed', 'other') then trim(p_occupation)
    else v_profile.occupation
  end;
  v_next_loc := case
    when trim(coalesce(p_location, '')) in ('ulaanbaatar', 'province') then trim(p_location)
    else v_profile.location
  end;

  v_demo_changed := (
    (v_profile.age_group is not null and v_next_age is distinct from v_profile.age_group) or
    (v_profile.occupation is not null and v_next_occ is distinct from v_profile.occupation) or
    (v_profile.location is not null and v_next_loc is distinct from v_profile.location)
  );

  if v_demo_changed
    and v_profile.demographics_updated_at is not null
    and v_profile.demographics_updated_at > now() - interval '30 days' then
    raise exception 'Хүн ам зүйн мэдээллийг 30 хоногт 1 удаа өөрчлөх боломжтой.';
  end if;

  update public.profiles
    set display_name = v_clean_name,
        hide_name = coalesce(p_hide_name, hide_name),
        hide_points = coalesce(p_hide_points, hide_points),
        age_group = v_next_age,
        occupation = v_next_occ,
        location = v_next_loc,
        demographics_updated_at = case
          when v_demo_changed then now()
          else demographics_updated_at
        end
    where id = v_uid;

  return found;
end;
$$;
revoke all on function public.update_my_profile_settings(text, boolean, boolean, text, text, text) from public, anon;
grant execute on function public.update_my_profile_settings(text, boolean, boolean, text, text, text) to authenticated, service_role;

-- 12. Align get_my_referral_count & claim_milestone_bonus (minor-safe ms_task_2)
create or replace function public.get_my_referral_count()
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
  from public.profiles
  where referred_by = auth.uid()
    and is_banned = false
    and deleted_at is null
    and completed_surveys_count >= 1
    and coalesce(email, '') not like 'deleted_%';
$$;
revoke all on function public.get_my_referral_count() from public, anon;
grant execute on function public.get_my_referral_count() to authenticated, service_role;

create or replace function public.claim_milestone_bonus(
  p_milestone_key text
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_reward integer := 0;
  v_label text := '';
  v_progress integer := 0;
  v_target integer := 0;
  v_ref_id text;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    raise exception 'ONBOARDING_REQUIRED';
  end if;

  v_ref_id := v_uid::text || ':' || trim(coalesce(p_milestone_key, ''));
  if exists (
    select 1 from public.point_ledger
    where source = 'milestone' and reference_id = v_ref_id
  ) then
    raise exception 'ALREADY_CLAIMED';
  end if;

  case trim(coalesce(p_milestone_key, ''))
    when 'ms_survey_1' then
      v_reward := 200;
      v_target := 1;
      v_label := 'Анхны судалгаа';
      v_progress := coalesce(v_profile.completed_surveys_count, 0);
    when 'ms_survey_3' then
      v_reward := 500;
      v_target := 3;
      v_label := 'Тууштай судлаач';
      v_progress := coalesce(v_profile.completed_surveys_count, 0);
    when 'ms_task_2' then
      v_reward := 400;
      v_target := 2;
      v_label := 'Даалгавар гүйцэтгэгч';
      if coalesce(v_profile.age_group, '') = '13-17' then
        select (
          (select count(*) from public.task_submissions ts where ts.user_id = v_uid and ts.status = 'approved') +
          (select count(*) from public.point_ledger pl where pl.user_id = v_uid and pl.entry_type = 'offerwall' and pl.amount > 0)
        )::integer into v_progress;
      else
        select (
          (select count(*) from public.task_submissions ts join public.tasks t on t.id = ts.task_id where ts.user_id = v_uid and ts.status = 'approved' and t.category = 'social') +
          (select count(*) from public.point_ledger pl where pl.user_id = v_uid and pl.entry_type = 'offerwall' and pl.amount > 0)
        )::integer into v_progress;
      end if;
    when 'ms_invite_1' then
      v_reward := 300;
      v_target := 1;
      v_label := 'Анхны урилга';
      select count(*)::integer into v_progress
        from public.profiles
        where referred_by = v_uid
          and is_banned = false
          and deleted_at is null
          and completed_surveys_count >= 1
          and coalesce(email, '') not like 'deleted_%';
    when 'ms_invite_5' then
      v_reward := 1000;
      v_target := 5;
      v_label := '4% Урилгын шат';
      select count(*)::integer into v_progress
        from public.profiles
        where referred_by = v_uid
          and is_banned = false
          and deleted_at is null
          and completed_surveys_count >= 1
          and coalesce(email, '') not like 'deleted_%';
    else
      raise exception 'INVALID_MILESTONE';
  end case;

  if v_progress < v_target then
    raise exception 'MILESTONE_NOT_REACHED';
  end if;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
  values (v_uid, v_reward, 'milestone', 'milestone', v_ref_id, 'Шатны урамшуулал: ' || v_label);

  update public.profiles
    set points_balance = points_balance + v_reward
    where id = v_uid;

  return v_reward;
end;
$$;
revoke all on function public.claim_milestone_bonus(text) from public, anon;
grant execute on function public.claim_milestone_bonus(text) to authenticated, service_role;

-- 12b. Harden legacy RPCs (request_creator_access, request_redemption, redeem_promo_code: deleted_at + onboarding_completed)
create or replace function public.request_creator_access(
  p_org_name text,
  p_contact text,
  p_purpose text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_org text := left(trim(coalesce(p_org_name, '')), 120);
  v_contact text := left(trim(coalesce(p_contact, '')), 120);
  v_purpose text := left(trim(coalesce(p_purpose, '')), 600);
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select is_banned, deleted_at, can_create_campaigns, onboarding_completed, phone, age_group, occupation, location
    into v_profile
    from public.profiles
    where id = v_uid;

  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    raise exception 'ONBOARDING_REQUIRED';
  end if;

  if coalesce(v_profile.can_create_campaigns, false) then
    return jsonb_build_object('ok', true, 'status', 'approved');
  end if;

  if char_length(v_org) < 2 or char_length(v_contact) < 3 or char_length(v_purpose) < 8 then
    raise exception 'INVALID_INPUT';
  end if;

  insert into public.creator_access_requests (user_id, org_name, contact, purpose, status, review_note, updated_at)
  values (v_uid, v_org, v_contact, v_purpose, 'pending', null, now())
  on conflict (user_id) do update set
    org_name = excluded.org_name,
    contact = excluded.contact,
    purpose = excluded.purpose,
    status = 'pending',
    review_note = null,
    updated_at = now();

  return jsonb_build_object('ok', true, 'status', 'pending');
end;
$$;
revoke all on function public.request_creator_access(text, text, text) from public, anon;
grant execute on function public.request_creator_access(text, text, text) to authenticated, service_role;

create or replace function public.request_redemption(
  p_user_id uuid,
  p_reward_key text,
  p_reward_title text,
  p_points_cost integer,
  p_account_type text,
  p_destination text
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reward record;
  v_profile record;
  v_existing_owner uuid;
  v_redemption_id uuid;
  v_clean_dest text := lower(trim(coalesce(p_destination, '')));
  v_lock_dest text;
begin
  if auth.role() <> 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'UNAUTHORIZED';
  end if;

  if length(v_clean_dest) < 3 or length(v_clean_dest) > 200 then
    raise exception 'INVALID_INPUT';
  end if;

  select key, title, account_type, points_cost
    into v_reward
    from public.reward_catalog
    where key = trim(p_reward_key)
      and is_active = true;

  if not found then
    raise exception 'INVALID_REWARD';
  end if;

  select points_balance, is_banned, deleted_at, completed_surveys_count, onboarding_completed, phone, age_group, occupation, location
    into v_profile
    from public.profiles
    where id = p_user_id
    for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  if v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_BANNED';
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    raise exception 'ONBOARDING_REQUIRED';
  end if;

  if v_profile.points_balance < v_reward.points_cost then
    raise exception 'INSUFFICIENT_POINTS';
  end if;

  if coalesce(v_profile.completed_surveys_count, 0) < 1 and not exists (
    select 1 from public.point_ledger
    where user_id = p_user_id
      and amount > 0
      and entry_type in ('survey', 'task', 'offerwall')
  ) then
    raise exception 'ACTIVITY_REQUIRED';
  end if;

  if v_reward.account_type = 'pubg' and regexp_replace(v_clean_dest, '\D', '', 'g') !~ '^\d{8,12}$' then
    raise exception 'INVALID_PUBG_ID';
  end if;

  v_lock_dest := public.canonicalize_payout_destination(v_reward.account_type, p_destination);

  select user_id
    into v_existing_owner
    from public.payout_accounts
    where account_type = v_reward.account_type
      and account_value = v_lock_dest;

  if v_existing_owner is not null and v_existing_owner <> p_user_id then
    raise exception 'DESTINATION_LOCKED_TO_OTHER_USER';
  end if;

  if v_existing_owner is null then
    insert into public.payout_accounts (user_id, account_type, account_value)
    values (p_user_id, v_reward.account_type, v_lock_dest);
  end if;

  update public.profiles
    set points_balance = points_balance - v_reward.points_cost
    where id = p_user_id;

  insert into public.redemptions (user_id, reward_key, reward_title, points_cost, destination)
    values (p_user_id, v_reward.key, v_reward.title, v_reward.points_cost, left(trim(p_destination), 200))
    returning id into v_redemption_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (p_user_id, -v_reward.points_cost, 'redeem', 'redemption', v_redemption_id::text, v_reward.title);

  return v_redemption_id;
end;
$$;
revoke all on function public.request_redemption(uuid, text, text, integer, text, text) from public, anon;
grant execute on function public.request_redemption(uuid, text, text, integer, text, text) to authenticated, service_role;

create or replace function public.redeem_promo_code(
  p_user_id uuid,
  p_code text
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_promo record;
  v_profile record;
  v_clean_code text := upper(trim(coalesce(p_code, '')));
begin
  if auth.role() <> 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'UNAUTHORIZED';
  end if;

  if length(v_clean_code) < 3 or length(v_clean_code) > 24 then
    raise exception 'INVALID_CODE';
  end if;

  select * into v_promo
    from public.promo_codes
    where code = v_clean_code
      and is_active = true
    for update;

  if not found then
    raise exception 'PROMO_NOT_FOUND';
  end if;

  if v_promo.used_count >= v_promo.max_uses then
    raise exception 'PROMO_EXHAUSTED';
  end if;

  select is_banned, deleted_at, onboarding_completed, phone, age_group, occupation, location
    into v_profile
    from public.profiles
    where id = p_user_id
    for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  if v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_BANNED';
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    raise exception 'ONBOARDING_REQUIRED';
  end if;

  insert into public.promo_redemptions (promo_id, user_id)
    values (v_promo.id, p_user_id);

  update public.promo_codes
    set used_count = used_count + 1
    where id = v_promo.id;

  update public.profiles
    set points_balance = points_balance + v_promo.points
    where id = p_user_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (
      p_user_id,
      v_promo.points,
      'promo',
      'promo',
      v_promo.id::text || ':' || p_user_id::text,
      'Промо код (' || v_promo.code || ')'
    );

  return v_promo.points;
end;
$$;
revoke all on function public.redeem_promo_code(uuid, text) from public, anon;
grant execute on function public.redeem_promo_code(uuid, text) to authenticated, service_role;

-- 13. Advertiser orders refund & ebarimt columns + extended status CHECK + direct INSERT lockdown + inquiry/campaign/refund RPCs
alter table public.advertiser_orders
  add column if not exists refunded_mnt integer not null default 0;
alter table public.advertiser_orders
  add column if not exists refund_status text;
alter table public.advertiser_orders
  add column if not exists refund_mode text;
alter table public.advertiser_orders
  add column if not exists refund_note text;
alter table public.advertiser_orders
  add column if not exists original_payer_bank text;
alter table public.advertiser_orders
  add column if not exists ebarimt_status text not null default 'none';

update public.advertiser_orders
  set ebarimt_status = 'issued'
  where qpay_ebarimt_id is not null
    and ebarimt_status = 'none';

-- Normalize legacy refund_mode values to unified 'points' / 'bank'
update public.advertiser_orders
  set refund_mode = 'points'
  where refund_mode = 'points_instant';
update public.advertiser_orders
  set refund_mode = 'bank'
  where refund_mode in ('bank_manual', 'bank_transfer');
update public.advertiser_orders
  set refund_mode = null
  where refund_mode is not null
    and trim(refund_mode) = '';
update public.advertiser_orders
  set refund_mode = 'bank'
  where refund_mode is not null
    and refund_mode not in ('points', 'bank');

alter table public.advertiser_orders drop constraint if exists advertiser_orders_refund_status_check;
alter table public.advertiser_orders add constraint advertiser_orders_refund_status_check
  check (refund_status is null or refund_status in ('none', 'requested', 'completed'));

alter table public.advertiser_orders drop constraint if exists advertiser_orders_refund_mode_check;
alter table public.advertiser_orders add constraint advertiser_orders_refund_mode_check
  check (refund_mode is null or refund_mode in ('points', 'bank'));

alter table public.advertiser_orders drop constraint if exists advertiser_orders_ebarimt_status_check;
alter table public.advertiser_orders add constraint advertiser_orders_ebarimt_status_check
  check (ebarimt_status in ('none', 'issued', 'cancelled'));

alter table public.advertiser_orders drop constraint if exists advertiser_orders_status_check;
alter table public.advertiser_orders add constraint advertiser_orders_status_check
  check (status in ('new', 'contacted', 'awaiting_payment', 'paid_pending_review', 'live', 'completed', 'refunded'));

drop policy if exists "advertiser_orders_insert_any" on public.advertiser_orders;
revoke insert on public.advertiser_orders from anon, authenticated;
grant insert on public.advertiser_orders to service_role;

drop function if exists public.submit_advertiser_inquiry(text, text, text, integer, integer, text);
create or replace function public.submit_advertiser_inquiry(
  p_package_type text,
  p_org_name text,
  p_contact text,
  p_participants_count integer default 0,
  p_questions_count integer default 0,
  p_notes text default ''
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_pkg text := trim(coalesce(p_package_type, ''));
  v_org text := left(trim(coalesce(p_org_name, '')), 120);
  v_contact text := left(trim(coalesce(p_contact, '')), 120);
  v_notes text := left(trim(coalesce(p_notes, '')), 1000);
  v_order_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select is_banned, deleted_at, onboarding_completed, phone, age_group, occupation, location
    into v_profile
    from public.profiles
    where id = v_uid;

  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    raise exception 'ONBOARDING_REQUIRED';
  end if;

  if v_pkg not in ('survey', 'social', 'banner') then
    raise exception 'INVALID_PACKAGE';
  end if;

  if char_length(v_org) < 2 or char_length(v_contact) < 3 then
    raise exception 'INVALID_INPUT';
  end if;

  insert into public.advertiser_orders (
    creator_id,
    package_type,
    org_name,
    contact,
    participants_count,
    questions_count,
    estimated_price_mnt,
    points_cost,
    payment_method,
    payment_ref,
    published_task_id,
    campaign_payload,
    notes,
    status,
    refund_status,
    refunded_mnt,
    refund_mode,
    ebarimt_status
  ) values (
    v_uid,
    v_pkg,
    v_org,
    v_contact,
    greatest(0, least(500, coalesce(p_participants_count, 0))),
    greatest(0, least(100, coalesce(p_questions_count, 0))),
    0,
    0,
    'inquiry',
    null,
    null,
    null,
    v_notes,
    'new',
    null,
    0,
    null,
    'none'
  )
  returning id into v_order_id;

  return v_order_id;
end;
$$;
revoke all on function public.submit_advertiser_inquiry(text, text, text, integer, integer, text) from public, anon;
grant execute on function public.submit_advertiser_inquiry(text, text, text, integer, integer, text) to authenticated, service_role;

drop function if exists public.create_automated_campaign_for_user(
  uuid, text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text
);
drop function if exists public.create_automated_campaign_for_user(
  uuid, text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text, boolean
);
create or replace function public.create_automated_campaign_for_user(
  p_user_id uuid,
  p_package_type text,
  p_payment_method text,
  p_org_name text,
  p_contact text,
  p_title text,
  p_description text,
  p_participants_count integer,
  p_questions jsonb,
  p_target_age_group text,
  p_target_occupation text,
  p_external_url text,
  p_target_handle text,
  p_telegram_channel text,
  p_verification_mode text,
  p_banner_days integer,
  p_banner_config jsonb,
  p_notes text,
  p_bypass_creator_check boolean default false,
  p_closes_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := p_user_id;
  v_profile record;
  v_participants integer := greatest(5, least(500, coalesce(p_participants_count, 10)));
  v_q_count integer := 0;
  v_per_person_mnt integer;
  v_price_mnt integer;
  v_points_cost integer;
  v_reward_points integer;
  v_task_id uuid;
  v_order_id uuid;
  v_payment_ref text;
  v_payload jsonb;
  v_banner_url text := trim(coalesce(p_banner_config->>'targetUrl', ''));
  v_valid_closes_at timestamptz := case
    when p_closes_at is not null and p_closes_at > now() then p_closes_at
    else null
  end;
begin
  if auth.role() <> 'service_role' then
    raise exception 'SERVICE_ROLE_ONLY';
  end if;

  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_package_type not in ('survey', 'social', 'banner') then
    raise exception 'INVALID_PACKAGE';
  end if;
  if p_payment_method not in ('points_instant', 'invoice_auto') then
    raise exception 'INVALID_PAYMENT_METHOD';
  end if;

  if p_package_type = 'banner'
    and v_banner_url <> ''
    and (
      v_banner_url !~ '^(/|https://)'
      or v_banner_url ~ '^//'
      or strpos(v_banner_url, chr(92)) > 0
      or v_banner_url ~ '[[:space:][:cntrl:]]'
    ) then
    raise exception 'INVALID_BANNER_URL';
  end if;

  if jsonb_typeof(p_questions) = 'array' then
    select count(*)::integer into v_q_count
      from jsonb_array_elements(p_questions) elem
      where nullif(trim(coalesce(elem->>'trapExpectedValue', '')), '') is null;
  end if;

  if p_package_type = 'survey' and v_q_count < 2 then
    raise exception 'INVALID_SURVEY_QUESTIONS';
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  if not (
    coalesce(v_profile.onboarding_completed, false)
    or (
      v_profile.phone is not null
      and v_profile.age_group is not null
      and v_profile.occupation is not null
      and v_profile.location is not null
    )
  ) then
    raise exception 'ONBOARDING_REQUIRED';
  end if;

  if not coalesce(v_profile.can_create_campaigns, false) and not coalesce(p_bypass_creator_check, false) then
    raise exception 'CREATOR_ACCESS_REQUIRED';
  end if;

  if p_package_type = 'banner' then
    v_participants := 0;
    v_price_mnt := case coalesce(p_banner_days, 7)
      when 1 then 6000
      when 3 then 15000
      else 35000
    end;
    v_reward_points := 0;
  elsif p_package_type = 'social' then
    v_per_person_mnt := 250;
    v_price_mnt := v_participants * v_per_person_mnt;
    v_reward_points := 1500;
  else
    v_per_person_mnt := 350 + v_q_count * 50;
    v_price_mnt := v_participants * v_per_person_mnt;
    v_reward_points := round(v_per_person_mnt * 10 * 0.50)::integer;
  end if;

  v_points_cost := v_price_mnt * 10;
  v_payload := jsonb_build_object(
    'title', left(trim(coalesce(p_title, 'Судалгаа')), 140),
    'description', left(trim(coalesce(p_description, '')), 400),
    'reward_points', v_reward_points,
    'participants_count', v_participants,
    'questions', p_questions,
    'target_age_group', coalesce(nullif(trim(p_target_age_group), ''), 'all'),
    'target_occupation', coalesce(nullif(trim(p_target_occupation), ''), 'all'),
    'external_url', case when p_package_type = 'survey' then null else nullif(trim(coalesce(p_external_url, '')), '') end,
    'target_handle', nullif(trim(coalesce(p_target_handle, '')), ''),
    'telegram_channel', nullif(trim(coalesce(p_telegram_channel, '')), ''),
    'verification_mode', coalesce(nullif(trim(p_verification_mode), ''), 'ai_proof'),
    'banner_days', coalesce(p_banner_days, 7),
    'banner_config', p_banner_config,
    'closes_at', v_valid_closes_at
  );

  if p_payment_method = 'points_instant' then
    if v_profile.points_balance < v_points_cost then
      raise exception 'INSUFFICIENT_POINTS';
    end if;

    update public.profiles
      set points_balance = points_balance - v_points_cost
      where id = v_uid;

    if p_package_type = 'banner' then
      insert into public.advertiser_orders (
        creator_id, package_type, org_name, contact, participants_count, questions_count,
        estimated_price_mnt, points_cost, payment_method, campaign_payload, notes, status
      ) values (
        v_uid, 'banner', left(trim(p_org_name), 120), left(trim(p_contact), 120),
        0, 0, v_price_mnt, v_points_cost, 'points_instant',
        v_payload,
        left(coalesce(p_notes, ''), 1000), 'paid_pending_review'
      )
      returning id into v_order_id;
    else
      insert into public.tasks (
        creator_id, title, description, category, reward_points, estimated_minutes,
        quota_total, external_url, instructions, require_screenshot, verification_mode,
        target_handle, telegram_channel, target_age_group, target_occupation, questions, closes_at, is_active
      ) values (
        v_uid,
        left(trim(coalesce(p_title, 'Судалгаа')), 140),
        left(trim(coalesce(p_description, '')), 400),
        case when p_package_type = 'survey' then 'survey' else 'social' end,
        v_reward_points,
        case when p_package_type = 'survey' then greatest(2, ceil(v_q_count * 0.5)::integer) else 2 end,
        v_participants,
        case when p_package_type = 'survey' then null else nullif(trim(coalesce(p_external_url, '')), '') end,
        left(trim(coalesce(p_description, '')), 1000),
        case when p_package_type = 'social' and coalesce(p_verification_mode, 'ai_proof') = 'ai_proof' then true else false end,
        case when p_package_type = 'social' then coalesce(nullif(trim(p_verification_mode), ''), 'ai_proof') else null end,
        nullif(trim(coalesce(p_target_handle, '')), ''),
        nullif(trim(coalesce(p_telegram_channel, '')), ''),
        coalesce(nullif(trim(p_target_age_group), ''), 'all'),
        coalesce(nullif(trim(p_target_occupation), ''), 'all'),
        case when p_package_type = 'survey' then p_questions else null end,
        v_valid_closes_at,
        true
      )
      returning id into v_task_id;

      insert into public.advertiser_orders (
        creator_id, package_type, org_name, contact, participants_count, questions_count,
        estimated_price_mnt, points_cost, payment_method, published_task_id, campaign_payload, notes, status
      ) values (
        v_uid, p_package_type, left(trim(p_org_name), 120), left(trim(p_contact), 120),
        v_participants, v_q_count, v_price_mnt, v_points_cost, 'points_instant', v_task_id, v_payload,
        left(coalesce(p_notes, ''), 1000), 'live'
      )
      returning id into v_order_id;
    end if;

    insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (
      v_uid, -v_points_cost, 'campaign', 'campaign', v_order_id::text,
      'Автомат захиалга: ' || left(trim(coalesce(p_title, p_org_name)), 80)
    );

    return jsonb_build_object(
      'ok', true,
      'status', case when p_package_type = 'banner' then 'paid_pending_review' else 'live' end,
      'order_id', v_order_id,
      'task_id', v_task_id,
      'points_cost', v_points_cost
    );
  end if;

  v_payment_ref := 'DAAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.advertiser_orders (
    creator_id, package_type, org_name, contact, participants_count, questions_count,
    estimated_price_mnt, points_cost, payment_method, payment_ref, campaign_payload, notes, status
  ) values (
    v_uid, p_package_type, left(trim(p_org_name), 120), left(trim(p_contact), 120),
    v_participants, v_q_count, v_price_mnt, v_points_cost, 'invoice_auto', v_payment_ref,
    v_payload, left(coalesce(p_notes, ''), 1000), 'awaiting_payment'
  )
  returning id into v_order_id;

  return jsonb_build_object(
    'ok', true,
    'status', 'awaiting_payment',
    'order_id', v_order_id,
    'payment_ref', v_payment_ref,
    'estimated_price_mnt', v_price_mnt
  );
end;
$$;
revoke all on function public.create_automated_campaign_for_user(
  uuid, text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text, boolean, timestamptz
) from public, anon, authenticated;
grant execute on function public.create_automated_campaign_for_user(
  uuid, text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text, boolean, timestamptz
) to service_role;

-- 13b. Atomic campaign refund RPC (FOR UPDATE locks, pending submission reservation, banner policy, unified 'points'/'bank' mode)
drop function if exists public.refund_campaign_order_atomic(uuid, uuid, boolean, text, text, text);
create or replace function public.refund_campaign_order_atomic(
  p_order_id uuid,
  p_actor_id uuid,
  p_is_admin boolean,
  p_refund_mode text,
  p_reason text default '',
  p_bank_details text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_task record;
  v_owner_id uuid;
  v_pending_count integer := 0;
  v_quota_total integer := 0;
  v_quota_used integer := 0;
  v_reserved integer := 0;
  v_remaining integer := 0;
  v_ratio numeric := 0;
  v_refund_mnt integer := 0;
  v_refund_points integer := 0;
  v_effective_mode text;
  v_clean_reason text := left(trim(coalesce(p_reason, '')), 300);
  v_clean_bank text := nullif(left(trim(coalesce(p_bank_details, '')), 160), '');
  v_banner_setting jsonb;
  v_banner_expires timestamptz;
  v_banner_days integer := 7;
  v_banner_matches boolean := false;
  v_note text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'SERVICE_ROLE_ONLY';
  end if;

  select * into v_order
    from public.advertiser_orders
    where id = p_order_id
    for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Захиалга олдсонгүй.');
  end if;

  if not coalesce(p_is_admin, false) and v_order.creator_id is distinct from p_actor_id then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Энэ захиалгыг цуцлах эрхгүй байна.');
  end if;

  if v_order.status = 'refunded' or v_order.refund_status in ('requested', 'completed') then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REFUNDED', 'error', 'Энэ захиалгын буцаалтын хүсэлт аль хэдийн бүртгэгдсэн эсвэл хийгдсэн байна.');
  end if;

  -- Reject unpaid orders (awaiting_payment / contacted / inquiry / unpaid 'new')
  if not (
    v_order.status in ('live', 'completed', 'paid_pending_review')
    or (v_order.status = 'new' and v_order.payment_method = 'points_instant' and v_order.package_type = 'banner')
  ) then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_PAID', 'error', 'Төлбөр баталгаажаагүй захиалгад буцаалт хийх боломжгүй.');
  end if;

  v_owner_id := v_order.creator_id;

  if v_order.package_type = 'banner' then
    v_banner_days := greatest(1, least(90, coalesce((v_order.campaign_payload->>'banner_days')::integer, 7)));
    if v_order.status = 'paid_pending_review'
      or (v_order.status = 'new' and v_order.payment_method = 'points_instant') then
      v_ratio := 1;
      v_quota_total := v_banner_days;
      v_remaining := v_banner_days;
    elsif v_order.status = 'live' then
      select value into v_banner_setting
        from public.site_settings
        where key = 'sponsor_banner'
        for update;

      v_banner_matches := (
        v_banner_setting is not null
        and coalesce((v_banner_setting->>'enabled')::boolean, false) = true
        and (
          nullif(v_banner_setting->>'orderId', '') = v_order.id::text
          or (
            nullif(v_banner_setting->>'orderId', '') is null
            and coalesce(v_banner_setting->>'title', '') = coalesce(v_order.campaign_payload->'banner_config'->>'title', '')
          )
        )
      );

      if v_banner_matches and nullif(v_banner_setting->>'expiresAt', '') is not null then
        begin
          v_banner_expires := (v_banner_setting->>'expiresAt')::timestamptz;
        exception when others then
          v_banner_expires := null;
        end;

        if v_banner_expires is not null and v_banner_expires > now() then
          v_ratio := least(1, greatest(0, extract(epoch from (v_banner_expires - now())) / (v_banner_days * 86400.0)));
          v_quota_total := v_banner_days;
          v_remaining := greatest(0, floor(extract(epoch from (v_banner_expires - now())) / 86400.0)::integer);
        else
          v_ratio := 0;
        end if;
      else
        v_ratio := 0;
      end if;

      if v_ratio <= 0 then
        return jsonb_build_object('ok', false, 'code', 'BANNER_EXPIRED', 'error', 'Баннерын байрших хугацаа дууссан эсвэл идэвхгүй болсон тул буцаалт хийх боломжгүй.');
      end if;
    else
      return jsonb_build_object('ok', false, 'code', 'BANNER_COMPLETED', 'error', 'Дууссан баннерын захиалгад буцаалт хийх боломжгүй.');
    end if;
  else
    -- Non-banner campaigns MUST use authoritative order.published_task_id exclusively
    if v_order.published_task_id is null then
      return jsonb_build_object('ok', false, 'code', 'NO_LINKED_TASK', 'error', 'Холбогдсон даалгавар олдсонгүй.');
    end if;

    select * into v_task
      from public.tasks
      where id = v_order.published_task_id
      for update;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'NO_LINKED_TASK', 'error', 'Холбогдсон даалгавар олдсонгүй.');
    end if;

    select count(*)::integer into v_pending_count
      from public.task_submissions
      where task_id = v_task.id
        and status = 'pending';

    v_quota_total := greatest(0, coalesce(v_task.quota_total, 0));
    v_quota_used := greatest(0, coalesce(v_task.quota_used, 0));
    v_reserved := least(v_quota_total, v_quota_used + v_pending_count);
    v_remaining := greatest(0, v_quota_total - v_reserved);

    if v_quota_total <= 0 or v_remaining <= 0 then
      return jsonb_build_object('ok', false, 'code', 'NO_REMAINING_QUOTA', 'error', 'Үлдсэн буцаах квот байхгүй байна (хянагдаж буй оролцогчдыг тооцсон).');
    end if;

    v_ratio := v_remaining::numeric / v_quota_total::numeric;
  end if;

  v_refund_mnt := greatest(0, floor(coalesce(v_order.estimated_price_mnt, 0) * v_ratio)::integer);
  v_refund_points := greatest(
    0,
    case
      when coalesce(v_order.points_cost, 0) > 0 then floor(v_order.points_cost * v_ratio)::integer
      else v_refund_mnt * 10
    end
  );

  if v_refund_mnt <= 0 and v_refund_points <= 0 then
    return jsonb_build_object('ok', false, 'code', 'ZERO_REFUND', 'error', 'Буцаах боломжтой дүн 0 байна.');
  end if;

  if v_order.payment_method = 'points_instant' then
    v_effective_mode := 'points';
  elsif p_refund_mode = 'points' then
    v_effective_mode := 'points';
  else
    v_effective_mode := 'bank';
  end if;

  if v_effective_mode = 'points' then
    if v_refund_points <= 0 then
      return jsonb_build_object('ok', false, 'code', 'ZERO_REFUND', 'error', 'Буцаах боломжтой оноо 0 байна.');
    end if;
    if v_owner_id is null then
      return jsonb_build_object('ok', false, 'code', 'NO_OWNER', 'error', 'Энэ захиалгад хэрэглэгчийн бүртгэл холбогдоогүй тул оноогоор буцаах боломжгүй.');
    end if;
  else
    if v_refund_mnt <= 0 then
      return jsonb_build_object('ok', false, 'code', 'ZERO_REFUND', 'error', 'Буцаах боломжтой мөнгөн дүн 0₮ байна.');
    end if;
  end if;

  -- All validations passed: now perform side-effecting writes atomically
  if v_order.package_type = 'banner' then
    if v_banner_matches then
      update public.site_settings
        set value = jsonb_set(v_banner_setting, '{enabled}', 'false'::jsonb, true)
        where key = 'sponsor_banner';
    end if;
  else
    update public.tasks
      set is_active = false,
          closes_at = least(coalesce(closes_at, now()), now()),
          quota_total = v_reserved,
          updated_at = now()
      where id = v_task.id;
  end if;

  if v_effective_mode = 'points' then
    v_note := coalesce(
      nullif(v_clean_reason, ''),
      'Үлдсэн ' || v_remaining || '/' || v_quota_total || ' квотын оноо буцаагдлаа (+' || v_refund_points || ' оноо)'
    );

    update public.advertiser_orders
      set status = 'refunded',
          refund_status = 'completed',
          refund_mode = 'points',
          refunded_mnt = v_refund_mnt,
          refund_note = v_note
      where id = v_order.id;

    perform 1 from public.profiles where id = v_owner_id for update;
    update public.profiles
      set points_balance = points_balance + v_refund_points
      where id = v_owner_id;

    insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (
      v_owner_id,
      v_refund_points,
      'refund',
      'campaign_refund',
      v_order.id::text,
      'Захиалга хааж буцаасан: ' || left(coalesce(v_order.org_name, ''), 60) || ' (' || v_remaining || '/' || v_quota_total || ')'
    )
    on conflict (source, reference_id) do nothing;

    return jsonb_build_object(
      'ok', true,
      'mode', 'points',
      'refunded_points', v_refund_points,
      'refunded_mnt', v_refund_mnt,
      'remaining', v_remaining,
      'quota_total', v_quota_total,
      'pending_reserved', v_pending_count
    );
  end if;

  -- Bank manual refund request
  v_note := coalesce(
    nullif(v_clean_reason, ''),
    'Үлдсэн ' || v_remaining || '/' || v_quota_total || ' квотын банкны буцаалт хүссэн (' || v_refund_mnt || '₮)'
  );

  update public.advertiser_orders
    set refund_status = 'requested',
        refund_mode = 'bank',
        refunded_mnt = v_refund_mnt,
        original_payer_bank = coalesce(nullif(trim(original_payer_bank), ''), v_clean_bank),
        refund_note = v_note
    where id = v_order.id;

  if v_owner_id is not null then
    insert into public.support_tickets (user_id, category, subject, message, status)
    values (
      v_owner_id,
      'payout',
      left('Захиалгын буцаалт (' || coalesce(v_order.payment_ref, v_order.id::text) || ')', 120),
      left(
        'Байгууллага: ' || coalesce(v_order.org_name, '') ||
        '. Үлдсэн квот: ' || v_remaining || '/' || v_quota_total ||
        '. Тооцсон буцаалт: ' || v_refund_mnt || '₮. ' ||
        coalesce(v_clean_bank, '') || ' ' || v_clean_reason,
        1000
      ),
      'open'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'mode', 'bank',
    'refunded_points', 0,
    'refunded_mnt', v_refund_mnt,
    'remaining', v_remaining,
    'quota_total', v_quota_total,
    'pending_reserved', v_pending_count
  );
end;
$$;
revoke all on function public.refund_campaign_order_atomic(uuid, uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.refund_campaign_order_atomic(uuid, uuid, boolean, text, text, text) to service_role;

-- 14. Support tickets: extended statuses + is_fake_claim + image_url + wait_until + data:image support
alter table public.support_tickets
  add column if not exists is_fake_claim boolean not null default false;
alter table public.support_tickets
  add column if not exists image_url text;
alter table public.support_tickets
  add column if not exists wait_until timestamptz;

alter table public.support_tickets drop constraint if exists support_tickets_status_check;
alter table public.support_tickets add constraint support_tickets_status_check
  check (status in ('open', 'waiting_offerwall', 'resolved', 'rejected'));

drop function if exists public.create_support_ticket(text, text, text);
drop function if exists public.create_support_ticket(text, text, text, text);
create or replace function public.create_support_ticket(
  p_category text,
  p_subject text,
  p_message text,
  p_image_url text default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_open_count integer;
  v_cat text := trim(coalesce(p_category, ''));
  v_subj text := left(trim(coalesce(p_subject, '')), 120);
  v_msg text := left(trim(coalesce(p_message, '')), 1000);
  v_img text := nullif(trim(coalesce(p_image_url, '')), '');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select is_banned, deleted_at into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.is_banned or v_profile.deleted_at is not null then
    raise exception 'USER_RESTRICTED';
  end if;

  if v_cat not in ('missing_points', 'payout', 'other') then
    raise exception 'INVALID_CATEGORY';
  end if;

  if char_length(v_subj) < 4 or char_length(v_msg) < 8 then
    raise exception 'INVALID_INPUT';
  end if;

  if v_img is not null then
    if v_img ~ '^https://' and char_length(v_img) <= 1000 then
      v_img := left(v_img, 1000);
    elsif v_img ~ '^data:image/(?:webp|png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$' and char_length(v_img) <= 350000 then
      v_img := left(v_img, 350000);
    else
      v_img := null;
    end if;
  end if;

  select count(*)::integer into v_open_count
    from public.support_tickets
    where user_id = v_uid and status in ('open', 'waiting_offerwall');

  if v_open_count >= 3 then
    raise exception 'TOO_MANY_OPEN_TICKETS';
  end if;

  insert into public.support_tickets (user_id, category, subject, message, image_url)
  values (v_uid, v_cat, v_subj, v_msg, v_img)
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function public.create_support_ticket(text, text, text, text) from public, anon;
grant execute on function public.create_support_ticket(text, text, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
