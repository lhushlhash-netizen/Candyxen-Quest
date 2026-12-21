-- Zero-Defect Polish Migration (2026-12-20)
-- 1. Add refund_lock_at column to advertiser_orders for QPay refund lock TTL recovery (>120s)
-- 2. Include 'processing' in refund_status blocklists across:
--    can_submit_to_task, toggle_my_task_active, complete_verified_survey, complete_auto_task, submit_my_task_proof
-- 3. Clear stale e-Barimt 'ISSUING' locks (>90s old with ebarimt_status = 'none' or null) inside refund_campaign_order_atomic

alter table public.advertiser_orders
  add column if not exists refund_lock_at timestamptz;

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
            and (ao.status = 'refunded' or ao.refund_status in ('requested', 'processing', 'completed'))
        )
    );
$$;
revoke all on function public.can_submit_to_task(uuid, uuid) from public, anon;
grant execute on function public.can_submit_to_task(uuid, uuid) to authenticated, service_role;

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
        and (ao.status = 'refunded' or ao.refund_status in ('requested', 'processing', 'completed'))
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
        and (ao.status = 'refunded' or ao.refund_status in ('requested', 'processing', 'completed'))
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
        and (ao.status = 'refunded' or ao.refund_status in ('requested', 'processing', 'completed'))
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
      and (ao.status = 'refunded' or ao.refund_status in ('requested', 'processing', 'completed'))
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
  v_ebarimt_warn text := '';
  v_clear_stale_issuing boolean := false;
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

  if v_order.status = 'refunded' or v_order.refund_status in ('requested', 'processing', 'completed') then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REFUNDED', 'error', 'Энэ захиалгын буцаалтын хүсэлт аль хэдийн бүртгэгдсэн эсвэл хийгдсэн байна.');
  end if;

  if v_order.qpay_ebarimt_id = 'ISSUING' then
    if v_order.ebarimt_lock_at is not null
      and v_order.ebarimt_lock_at > now() - interval '90 seconds' then
      return jsonb_build_object(
        'ok', false,
        'code', 'EBARIMT_ISSUING_LOCKED',
        'error', 'Энэ захиалгад e-Баримт одоо үүсгэгдэж байна. Түр хүлээгээд дахин оролдоно уу.'
      );
    elsif coalesce(v_order.ebarimt_status, 'none') = 'none' then
      v_clear_stale_issuing := true;
    end if;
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

  if v_order.ebarimt_status = 'issued' then
    v_ebarimt_warn := ' [АНХААР: e-Баримт олгогдсон (DDTD: ' ||
      coalesce(nullif(v_order.ebarimt_ddtd, ''), 'N/A') ||
      ', QPay eBarimt ID: ' ||
      coalesce(nullif(v_order.qpay_ebarimt_id, ''), 'N/A') ||
      ') — буцаалт батлахаас өмнө татварын баримтыг шалгаж цуцална уу!]';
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
          refund_lock_at = null,
          refund_mode = 'points',
          refunded_mnt = v_refund_mnt,
          refund_note = v_note,
          qpay_ebarimt_id = case when v_clear_stale_issuing then null else qpay_ebarimt_id end,
          ebarimt_lock_at = case when v_clear_stale_issuing then null else ebarimt_lock_at end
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

    if v_order.payment_method <> 'points_instant'
      and v_order.ebarimt_status = 'issued'
      and v_owner_id is not null then
      insert into public.support_tickets (user_id, category, subject, message, status)
      values (
        v_owner_id,
        'payout',
        left('[Татвар / e-Баримт хяналт] Онооны буцаалт (' || coalesce(v_order.payment_ref, v_order.id::text) || ')', 120),
        left(
          'QPay-ээр төлөгдөж e-Баримт олгогдсон захиалгын үлдэгдэл (' || v_refund_mnt || '₮ -> +' || v_refund_points ||
          ' оноо) онооны кредитээр буцаагдлаа. Байгууллага: ' || coalesce(v_order.org_name, '') ||
          '. Үлдсэн квот: ' || v_remaining || '/' || v_quota_total || '.' || v_ebarimt_warn,
          1000
        ),
        'open'
      );
    end if;

    return jsonb_build_object(
      'ok', true,
      'mode', 'points',
      'refunded_points', v_refund_points,
      'refunded_mnt', v_refund_mnt,
      'remaining', v_remaining,
      'quota_total', v_quota_total,
      'pending_reserved', v_pending_count,
      'ebarimt_status', v_order.ebarimt_status
    );
  end if;

  v_note := coalesce(
    nullif(v_clean_reason, ''),
    'Үлдсэн ' || v_remaining || '/' || v_quota_total || ' квотын банкны буцаалт хүссэн (' || v_refund_mnt || '₮)'
  );

  update public.advertiser_orders
    set refund_status = 'requested',
        refund_lock_at = null,
        refund_mode = 'bank',
        refunded_mnt = v_refund_mnt,
        original_payer_bank = coalesce(nullif(trim(original_payer_bank), ''), v_clean_bank),
        refund_note = v_note,
        qpay_ebarimt_id = case when v_clear_stale_issuing then null else qpay_ebarimt_id end,
        ebarimt_lock_at = case when v_clear_stale_issuing then null else ebarimt_lock_at end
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
        coalesce(v_clean_bank, '') || ' ' || v_clean_reason || v_ebarimt_warn,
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
    'pending_reserved', v_pending_count,
    'ebarimt_status', v_order.ebarimt_status
  );
end;
$$;
revoke all on function public.refund_campaign_order_atomic(uuid, uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.refund_campaign_order_atomic(uuid, uuid, boolean, text, text, text) to service_role;

notify pgrst, 'reload schema';
