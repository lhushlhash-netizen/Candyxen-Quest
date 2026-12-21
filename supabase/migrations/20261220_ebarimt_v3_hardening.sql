-- =============================================================================
-- 2026-12-20 eBarimt 3.0 + QPay Hardening Migration (Idempotent)
-- Run this script once in the Supabase SQL Editor after 20261220_final_hardening_fixes.sql.
-- Safe to re-run multiple times without breaking existing tables or data.
-- =============================================================================

-- 1. Persist full eBarimt 3.0 receipt data, 33-digit DDTD, lock TTL, timestamps, and dedicated note column
alter table public.advertiser_orders
  add column if not exists ebarimt_status text not null default 'none';
alter table public.advertiser_orders
  add column if not exists qpay_ebarimt_data jsonb;
alter table public.advertiser_orders
  add column if not exists ebarimt_ddtd text;
alter table public.advertiser_orders
  add column if not exists ebarimt_lock_at timestamptz;
alter table public.advertiser_orders
  add column if not exists ebarimt_issued_at timestamptz;
alter table public.advertiser_orders
  add column if not exists ebarimt_cancelled_at timestamptz;
alter table public.advertiser_orders
  add column if not exists ebarimt_note text;

create index if not exists idx_advertiser_orders_ebarimt_ddtd
  on public.advertiser_orders (ebarimt_ddtd)
  where ebarimt_ddtd is not null;

-- 2. Fix backfill condition: never classify transient 'ISSUING' lock as 'issued'
update public.advertiser_orders
  set ebarimt_status = 'issued'
  where qpay_ebarimt_id is not null
    and qpay_ebarimt_id <> 'ISSUING'
    and ebarimt_status = 'none';

-- 3. Extend refund_status CHECK constraint to support atomic DB lock ('processing')
alter table public.advertiser_orders drop constraint if exists advertiser_orders_refund_status_check;
alter table public.advertiser_orders add constraint advertiser_orders_refund_status_check
  check (refund_status is null or refund_status in ('none', 'requested', 'processing', 'completed'));

-- 4. Harden refund_campaign_order_atomic:
--    - Guard against active 'ISSUING' eBarimt lock (90s TTL) -> EBARIMT_ISSUING_LOCKED
--    - Guard against in-flight 'processing' refund lock
--    - Attach clear e-Barimt warning + DDTD/ID on bank refund tickets when ebarimt_status = 'issued'
--    - Create admin tax-review alert ticket if points refund is executed on a QPay order with ebarimt_status = 'issued'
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

  if v_order.qpay_ebarimt_id = 'ISSUING'
    and v_order.ebarimt_lock_at is not null
    and v_order.ebarimt_lock_at > now() - interval '90 seconds' then
    return jsonb_build_object(
      'ok', false,
      'code', 'EBARIMT_ISSUING_LOCKED',
      'error', 'Энэ захиалгад e-Баримт одоо үүсгэгдэж байна. Түр хүлээгээд дахин оролдоно уу.'
    );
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

    -- Prevent silent tax orphan when a QPay-paid order with an issued e-Barimt is refunded to points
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
