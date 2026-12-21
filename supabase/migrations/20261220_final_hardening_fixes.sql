-- =============================================================================
-- 2026-12-20 Final Hardening Fixes (Idempotent Incremental Migration)
-- Run this script once in the Supabase SQL Editor after 20261220_workflow_security_fixes.sql.
-- Safe to re-run multiple times.
-- =============================================================================

-- 0. Ensure required columns exist before any function creation
alter table public.profiles
  add column if not exists onboarding_completed boolean not null default false;
alter table public.profiles
  add column if not exists deleted_at timestamptz;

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

-- 1. P0: Sponsor banner strict 1 | 3 | 7 day normalization in create_automated_campaign_for_user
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
  v_banner_days integer := case when p_banner_days in (1, 3, 7) then p_banner_days else 7 end;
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
      where nullif(trim(coalesce(elem->>'trapExpectedValue', '')), '') is null
        and coalesce(elem->>'id', '') not like 'trap_%';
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
    v_price_mnt := case v_banner_days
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
    'banner_days', v_banner_days,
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

-- 2. P0: Payout destination canonicalization & strict category validation (all 7 categories + non-empty lock)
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
        substring(upper(regexp_replace(lower(trim(coalesce(p_destination, ''))), '[\s-]+', '', 'g')) from 'MN[0-9]{14,18}'),
        regexp_replace(lower(trim(coalesce(p_destination, ''))), '[^a-z0-9]', '', 'g')
      )
    when p_account_type = 'mlbb' then
      regexp_replace(
        coalesce(
          substring(lower(trim(coalesce(p_destination, ''))) from '^\d{5,12}\s*\(\d{3,6}\)'),
          lower(trim(coalesce(p_destination, '')))
        ),
        '[^0-9()]', '', 'g'
      )
    when p_account_type in ('pubg', 'freefire') then
      regexp_replace(lower(trim(coalesce(p_destination, ''))), '\D', '', 'g')
    when p_account_type = 'genshin' then
      coalesce(
        substring(lower(trim(coalesce(p_destination, ''))) from '\d{8,12}'),
        regexp_replace(lower(trim(coalesce(p_destination, ''))), '\D', '', 'g')
      )
    when p_account_type = 'roblox' then
      regexp_replace(lower(trim(coalesce(p_destination, ''))), '^@|\s+', '', 'g')
    else
      regexp_replace(lower(trim(coalesce(p_destination, ''))), '\s+', '', 'g')
  end;
$$;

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

  -- Strict destination validation for ALL reward categories
  if v_reward.account_type = 'mlbb'
    and v_clean_dest !~ '^\d{5,12}\s*\(\d{3,6}\)' then
    raise exception 'INVALID_MLBB_ID';
  elsif v_reward.account_type = 'pubg'
    and v_clean_dest !~ '^\d{8,12}$' then
    raise exception 'INVALID_PUBG_ID';
  elsif v_reward.account_type = 'freefire'
    and v_clean_dest !~ '^\d{5,15}$' then
    raise exception 'INVALID_FREEFIRE_ID';
  elsif v_reward.account_type = 'genshin'
    and v_clean_dest !~ '^\d{8,12}(\s*(\((asia|eu|europe|na|america|tw_hk_mo|tw|hk|mo)\)|(asia|eu|europe|na|america|tw_hk_mo|tw|hk|mo)))?$' then
    raise exception 'INVALID_GENSHIN_ID';
  elsif v_reward.account_type = 'roblox'
    and v_clean_dest !~ '^@?[a-z0-9_]{3,20}$' then
    raise exception 'INVALID_ROBLOX_USERNAME';
  elsif v_reward.account_type = 'valorant'
    and v_clean_dest !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then
    raise exception 'INVALID_VALORANT_EMAIL';
  elsif v_reward.account_type = 'cash'
    and upper(regexp_replace(v_clean_dest, '[\s-]+', '', 'g')) !~ 'MN[0-9]{14,18}' then
    raise exception 'INVALID_CASH_IBAN';
  end if;

  v_lock_dest := public.canonicalize_payout_destination(v_reward.account_type, p_destination);

  if v_lock_dest is null or char_length(v_lock_dest) < 3 then
    raise exception 'INVALID_DESTINATION';
  end if;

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

-- 3. P1: Lock down submit_my_task_proof to service_role only (routed via /api/verify-proof)
drop function if exists public.submit_my_task_proof(uuid, text, text, text, text);
drop function if exists public.submit_my_task_proof(uuid, uuid, text, text, boolean, text);
create or replace function public.submit_my_task_proof(
  p_user_id uuid,
  p_task_id uuid,
  p_proof_text text,
  p_proof_image_url text default null,
  p_ai_verified boolean default false,
  p_ai_note text default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := p_user_id;
  v_profile record;
  v_task record;
  v_clean_proof text := left(trim(coalesce(p_proof_text, '')), 500);
  v_clean_img text := nullif(trim(coalesce(p_proof_image_url, '')), '');
  v_clean_note text := nullif(left(trim(coalesce(p_ai_note, '')), 300), '');
  v_clean_hash text := null;
  v_allowed_ages text[];
  v_allowed_occs text[];
  v_sub_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'SERVICE_ROLE_ONLY';
  end if;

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
      p_task_id, v_uid, v_clean_proof, v_clean_img, v_clean_hash, v_clean_note, 'pending', coalesce(p_ai_verified, false)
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
revoke all on function public.submit_my_task_proof(uuid, uuid, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.submit_my_task_proof(uuid, uuid, text, text, boolean, text) to service_role;

-- 4. P1: Support ticket anti-abuse (onboarding_completed, fake-claim >= 3 block, 24h 3-ticket limit, CSP-safe image_url)
drop function if exists public.create_support_ticket(text, text, text);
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
  v_recent_count integer;
  v_fake_count integer;
  v_cat text := trim(coalesce(p_category, ''));
  v_subj text := left(trim(coalesce(p_subject, '')), 120);
  v_msg text := left(trim(coalesce(p_message, '')), 1000);
  v_img text := nullif(trim(coalesce(p_image_url, '')), '');
  v_id uuid;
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

  if v_cat not in ('missing_points', 'payout', 'other') then
    raise exception 'INVALID_CATEGORY';
  end if;

  if char_length(v_subj) < 4 or char_length(v_msg) < 8 then
    raise exception 'INVALID_INPUT';
  end if;

  if v_cat = 'missing_points' then
    select count(*)::integer into v_fake_count
      from public.support_tickets
      where user_id = v_uid
        and is_fake_claim = true;
    if v_fake_count >= 3 then
      raise exception 'FAKE_CLAIM_BLOCKED';
    end if;
  end if;

  select count(*)::integer into v_recent_count
    from public.support_tickets
    where user_id = v_uid
      and created_at > now() - interval '24 hours';

  if v_recent_count >= 3 then
    raise exception 'DAILY_TICKET_LIMIT';
  end if;

  select count(*)::integer into v_open_count
    from public.support_tickets
    where user_id = v_uid and status in ('open', 'waiting_offerwall');

  if v_open_count >= 3 then
    raise exception 'TOO_MANY_OPEN_TICKETS';
  end if;

  -- Restrict image_url strictly to data:image/... or https://*.supabase.co/... (matching CSP img-src)
  if v_img is not null then
    if v_img ~ '^https://[a-z0-9-]+\.supabase\.co/' and char_length(v_img) <= 1000 then
      v_img := left(v_img, 1000);
    elsif v_img ~ '^data:image/(?:webp|png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$' and char_length(v_img) <= 350000 then
      v_img := left(v_img, 350000);
    else
      v_img := null;
    end if;
  end if;

  insert into public.support_tickets (user_id, category, subject, message, image_url)
  values (v_uid, v_cat, v_subj, v_msg, v_img)
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function public.create_support_ticket(text, text, text, text) from public, anon;
grant execute on function public.create_support_ticket(text, text, text, text) to authenticated, service_role;

-- 5. P2: Exclude banned/deleted referrers when resolving referred_by in handle_new_user
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ref_code text := upper(trim(coalesce(new.raw_user_meta_data->>'referred_by_code', '')));
  v_inviter_id uuid;
  v_raw_username text := lower(regexp_replace(coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), split_part(new.email, '@', 1), 'user'), '[^a-z0-9_.-]', '_', 'g'));
  v_final_username text;
begin
  if new.email is not null and exists (
    select 1 from public.profiles
    where (lower(email) = lower(new.email) or public.canonicalize_email(email) = public.canonicalize_email(new.email))
      and id <> new.id
  ) then
    raise exception 'EMAIL_TAKEN';
  end if;

  if length(v_ref_code) >= 4 then
    select id into v_inviter_id
      from public.profiles
      where referral_code = v_ref_code
        and id <> new.id
        and is_banned = false
        and deleted_at is null
      limit 1;
  end if;

  if length(v_raw_username) < 3 then
    v_raw_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;
  v_final_username := left(v_raw_username, 24);
  if exists (select 1 from public.profiles where lower(username) = v_final_username) then
    if coalesce(new.raw_user_meta_data->>'strict_identity', '') = 'true' then
      raise exception 'USERNAME_TAKEN';
    end if;
    v_final_username := left(v_raw_username, 18) || '_' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;

  insert into public.profiles (id, username, display_name, email, referral_code, referred_by, age_group, occupation, location)
  values (
    new.id,
    v_final_username,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), v_final_username, 'Хэрэглэгч'), 48),
    new.email,
    upper(substr(replace(new.id::text, '-', ''), 1, 8)),
    v_inviter_id,
    case
      when trim(coalesce(new.raw_user_meta_data->>'age_group', '')) in ('13-17', '18-24', '25-34', '35+')
        then trim(new.raw_user_meta_data->>'age_group')
      else null
    end,
    case
      when trim(coalesce(new.raw_user_meta_data->>'occupation', '')) in ('student_school', 'student_uni', 'employed', 'other')
        then trim(new.raw_user_meta_data->>'occupation')
      else null
    end,
    case
      when trim(coalesce(new.raw_user_meta_data->>'location', '')) in ('ulaanbaatar', 'province')
        then trim(new.raw_user_meta_data->>'location')
      else null
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 6. P0: Clamp banner_days strictly to 1 | 3 | 7 inside refund_campaign_order_atomic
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
  v_raw_banner_days integer := 7;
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

  if not (
    v_order.status in ('live', 'completed', 'paid_pending_review')
    or (v_order.status = 'new' and v_order.payment_method = 'points_instant' and v_order.package_type = 'banner')
  ) then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_PAID', 'error', 'Төлбөр баталгаажаагүй захиалгад буцаалт хийх боломжгүй.');
  end if;

  v_owner_id := v_order.creator_id;

  if v_order.package_type = 'banner' then
    begin
      v_raw_banner_days := coalesce((v_order.campaign_payload->>'banner_days')::integer, 7);
    exception when others then
      v_raw_banner_days := 7;
    end;
    v_banner_days := case when v_raw_banner_days in (1, 3, 7) then v_raw_banner_days else 7 end;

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

notify pgrst, 'reload schema';
