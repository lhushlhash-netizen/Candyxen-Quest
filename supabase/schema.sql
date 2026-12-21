-- =====================================================================
-- Daalgavar GPT / Rewards Platform - Supabase PostgreSQL Schema
-- Run this once inside Supabase Dashboard -> SQL Editor
-- =====================================================================

create extension if not exists "pgcrypto";

-- Canonicalizes email addresses to prevent +alias and Gmail .dot duplicates
create or replace function public.canonicalize_email(p_email text)
returns text
language plpgsql
immutable
strict
set search_path = public, pg_temp
as $$
declare
  v_clean text := lower(trim(p_email));
  v_at integer := strpos(v_clean, '@');
  v_local text;
  v_domain text;
  v_base text;
begin
  if v_at <= 1 then
    return v_clean;
  end if;
  v_local := substr(v_clean, 1, v_at - 1);
  v_domain := substr(v_clean, v_at + 1);
  if v_domain = 'googlemail.com' then
    v_domain := 'gmail.com';
  end if;
  v_base := split_part(v_local, '+', 1);
  if v_domain = 'gmail.com' then
    v_base := replace(v_base, '.', '');
  end if;
  if length(v_base) = 0 then
    v_base := v_local;
  end if;
  return v_base || '@' || v_domain;
end;
$$;

-- 1. Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (lower(username) ~ '^[a-z0-9_.-]{3,24}$'),
  display_name text not null default 'Хэрэглэгч',
  email text,
  role text not null default 'user' check (role in ('user', 'admin')),
  points_balance integer not null default 0 check (points_balance >= 0),
  trust_score integer not null default 100 check (trust_score between 0 and 100),
  hidden_rank_score integer not null default 0 check (hidden_rank_score >= 0),
  referral_code text unique not null,
  referred_by uuid references public.profiles(id) on delete set null,
  last_checkin_date date,
  checkin_streak integer not null default 0,
  completed_surveys_count integer not null default 0,
  hide_name boolean not null default false,
  hide_points boolean not null default false,
  referral_earned_points integer not null default 0 check (referral_earned_points >= 0),
  age_group text,
  occupation text,
  location text,
  can_create_campaigns boolean not null default false,
  is_banned boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username));

create unique index if not exists idx_profiles_email_lower
  on public.profiles (lower(email))
  where email is not null;

create unique index if not exists idx_profiles_canonical_email
  on public.profiles (public.canonicalize_email(email))
  where email is not null;

-- 2. Tasks & Surveys
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid references public.profiles(id) on delete set null,
  slug text unique,
  title text not null,
  description text not null,
  category text not null check (category in ('survey', 'social', 'quiz')),
  reward_points integer not null check (reward_points > 0),
  estimated_minutes integer not null default 2,
  quota_total integer not null default 100,
  quota_used integer not null default 0,
  external_url text,
  instructions text not null default '',
  require_screenshot boolean not null default false,
  verification_mode text check (verification_mode in ('manual', 'ai_proof', 'telegram')),
  target_handle text,
  telegram_channel text,
  target_age_group text not null default 'all',
  target_occupation text not null default 'all',
  is_featured boolean not null default false,
  platform text not null default 'all' check (platform in ('all', 'mobile', 'desktop')),
  questions jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.tasks add column if not exists platform text not null default 'all';

-- 3. Task Submissions (1 submission per user per task)
create table if not exists public.task_submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  proof_text text,
  proof_image_url text,
  proof_image_hash text,
  ai_verified boolean not null default false,
  ai_note text,
  answers jsonb,
  duration_sec integer,
  device_hash text,
  ip_hash text,
  quality_score integer,
  fraud_flags jsonb not null default '[]'::jsonb,
  passed_trap boolean not null default true,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  unique (task_id, user_id)
);

-- Prevent duplicate screenshot reuse across all accounts
create unique index if not exists idx_unique_proof_image_hash
  on public.task_submissions (proof_image_hash)
  where proof_image_hash is not null;

-- Prevent the same device from submitting the same survey across multiple accounts
create unique index if not exists idx_unique_task_device
  on public.task_submissions (task_id, device_hash)
  where device_hash is not null;

-- 4. Point Ledger (idempotent source + reference_id prevents double-credit)
create table if not exists public.point_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null,
  entry_type text not null check (entry_type in ('checkin', 'task', 'survey', 'offerwall', 'redeem', 'refund', 'vip_bonus', 'rank_bonus', 'referral_bonus', 'promo', 'campaign', 'milestone')),
  source text not null,
  reference_id text not null,
  description text not null,
  created_at timestamptz not null default now(),
  unique (source, reference_id)
);

alter table public.point_ledger drop constraint if exists point_ledger_entry_type_check;
alter table public.point_ledger add constraint point_ledger_entry_type_check
  check (entry_type in ('checkin', 'task', 'survey', 'offerwall', 'redeem', 'refund', 'vip_bonus', 'rank_bonus', 'referral_bonus', 'promo', 'campaign', 'milestone'));

-- 5. Anti-Multi-Account Payout Locks (1 Game ID / Bank / MonPay = 1 user)
create table if not exists public.payout_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  account_type text not null,
  account_value text not null,
  created_at timestamptz not null default now(),
  unique (account_type, account_value)
);

-- 6. Redemption Requests
create table if not exists public.redemptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  reward_key text not null,
  reward_title text not null,
  points_cost integer not null check (points_cost > 0),
  destination text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'refunded', 'cancelled')),
  delivery_note text,
  created_at timestamptz not null default now()
);

alter table public.redemptions drop constraint if exists redemptions_status_check;
alter table public.redemptions add constraint redemptions_status_check
  check (status in ('pending', 'paid', 'refunded', 'cancelled'));

-- =====================================================================
-- Row Level Security (RLS)
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.tasks enable row level security;
alter table public.task_submissions enable row level security;
alter table public.point_ledger enable row level security;
alter table public.payout_accounts enable row level security;
alter table public.redemptions enable row level security;

create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

create policy "tasks_select_active_or_own" on public.tasks
  for select using (is_active = true or auth.uid() = creator_id);

create policy "submissions_select_own" on public.task_submissions
  for select using (auth.uid() = user_id);

create policy "submissions_insert_own" on public.task_submissions
  for insert with check (
    auth.uid() = user_id
    and status = 'pending'
    and ai_verified = false
    and not exists (
      select 1 from public.tasks t
      where t.id = task_id and t.creator_id = auth.uid()
    )
  );

create policy "ledger_select_own" on public.point_ledger
  for select using (auth.uid() = user_id);

create policy "payout_accounts_select_own" on public.payout_accounts
  for select using (auth.uid() = user_id);

create policy "redemptions_select_own" on public.redemptions
  for select using (auth.uid() = user_id);

-- 7. Security Audit Logs (service_role only, zero public RLS policies)
create table if not exists public.security_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  ip_hash text,
  created_at timestamptz not null default now()
);

alter table public.security_audit_logs enable row level security;

-- 8. Promo Codes & Redemptions
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  points integer not null check (points > 0),
  max_uses integer not null default 100,
  used_count integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_id uuid not null references public.promo_codes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (promo_id, user_id)
);

alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;

create policy "promo_redemptions_select_own" on public.promo_redemptions
  for select using (auth.uid() = user_id);

-- 9. Advertiser Orders (/advertise - Automated Self-Service & Inquiries)
create table if not exists public.advertiser_orders (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid references public.profiles(id) on delete set null,
  package_type text not null check (package_type in ('survey', 'social', 'banner')),
  org_name text not null,
  contact text not null,
  participants_count integer not null default 0,
  questions_count integer not null default 0,
  estimated_price_mnt integer not null default 0,
  points_cost integer not null default 0,
  payment_method text not null default 'inquiry' check (payment_method in ('points_instant', 'invoice_auto', 'inquiry')),
  payment_ref text unique,
  published_task_id uuid references public.tasks(id) on delete set null,
  campaign_payload jsonb,
  notes text,
  status text not null default 'new' check (status in ('new', 'contacted', 'awaiting_payment', 'live', 'completed')),
  created_at timestamptz not null default now()
);

alter table public.advertiser_orders enable row level security;

create policy "advertiser_orders_select_own" on public.advertiser_orders
  for select using (auth.uid() = creator_id);

create policy "advertiser_orders_insert_any" on public.advertiser_orders
  for insert with check (
    status = 'new'
    and payment_method = 'inquiry'
    and char_length(org_name) between 2 and 120
    and char_length(contact) between 3 and 120
    and coalesce(char_length(notes), 0) <= 1000
  );

-- 9b. Creator Access Requests (user requests permission -> owner approves/rejects in /admin)
create table if not exists public.creator_access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  org_name text not null,
  contact text not null,
  purpose text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.creator_access_requests enable row level security;

create policy "creator_requests_select_own" on public.creator_access_requests
  for select using (auth.uid() = user_id);

-- 9c. Support Tickets (/wallet#support -> /admin review)
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('missing_points', 'payout', 'other')),
  subject text not null,
  message text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  admin_reply text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.support_tickets enable row level security;

create policy "support_tickets_select_own" on public.support_tickets
  for select using (auth.uid() = user_id);

-- 10. Official Server-Side Reward Catalog (prevents client price tampering)
create table if not exists public.reward_catalog (
  key text primary key,
  title text not null,
  account_type text not null check (account_type in ('mlbb', 'roblox', 'pubg', 'cash')),
  points_cost integer not null check (points_cost > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.reward_catalog drop constraint if exists reward_catalog_account_type_check;
alter table public.reward_catalog add constraint reward_catalog_account_type_check
  check (account_type in ('mlbb', 'roblox', 'pubg', 'cash'));

alter table public.reward_catalog enable row level security;

create policy "reward_catalog_select_active" on public.reward_catalog
  for select using (is_active = true);

insert into public.reward_catalog (key, title, account_type, points_cost, is_active) values
  ('mlbb_20', 'MLBB · 20 Алмаз', 'mlbb', 14000, true),
  ('mlbb_60', 'MLBB · 60 Алмаз', 'mlbb', 36000, true),
  ('mlbb_wdp', 'MLBB · Долоо хоногийн эрх (Weekly Pass)', 'mlbb', 82000, true),
  ('pubg_60', 'PUBG Mobile · 60 UC', 'pubg', 38000, true),
  ('pubg_325', 'PUBG Mobile · 325 + 25 UC', 'pubg', 185000, true),
  ('robux_70_gp', 'Roblox · 70 Robux (Plus Send)', 'roblox', 42000, true),
  ('robux_100_pin', 'Roblox · 100 Robux (Plus Send)', 'roblox', 62000, true),
  ('cash_5000', 'Бэлэн мөнгө · 5,000 ₮', 'cash', 50000, true)
on conflict (key) do update set
  title = excluded.title,
  account_type = excluded.account_type,
  points_cost = excluded.points_cost,
  is_active = excluded.is_active;

delete from public.reward_catalog where key = 'robux_1000_pin';

-- 10. Site Settings (Sponsor Banner etc.)
create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.site_settings enable row level security;

create policy "site_settings_select_public" on public.site_settings
  for select using (true);

-- =====================================================================
-- Atomic RPCs with Row-Level Locking (FOR UPDATE) & Hardened Privileges
-- =====================================================================

-- A. Atomic Redemption Request (prevents double-spend, price tampering & multi-account payout)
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
  v_balance integer;
  v_banned boolean;
  v_completed_surveys integer;
  v_existing_owner uuid;
  v_redemption_id uuid;
  v_clean_dest text := lower(trim(p_destination));
  v_lock_dest text;
begin
  if auth.role() <> 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'UNAUTHORIZED';
  end if;

  if length(v_clean_dest) < 3 or length(v_clean_dest) > 200 then
    raise exception 'INVALID_INPUT';
  end if;

  -- Authoritative server-side catalog lookup (ignores client-supplied price/title)
  select key, title, account_type, points_cost
    into v_reward
    from public.reward_catalog
    where key = trim(p_reward_key)
      and is_active = true;

  if not found then
    raise exception 'INVALID_REWARD';
  end if;

  select points_balance, is_banned, completed_surveys_count
    into v_balance, v_banned, v_completed_surveys
    from public.profiles
    where id = p_user_id
    for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  if v_banned then
    raise exception 'USER_BANNED';
  end if;

  if v_balance < v_reward.points_cost then
    raise exception 'INSUFFICIENT_POINTS';
  end if;

  if coalesce(v_completed_surveys, 0) < 1 and not exists (
    select 1 from public.point_ledger
    where user_id = p_user_id
      and amount > 0
      and entry_type in ('survey', 'task', 'offerwall')
  ) then
    raise exception 'ACTIVITY_REQUIRED';
  end if;

  if v_reward.account_type = 'pubg' and v_clean_dest !~ '^\d{8,12}$' then
    raise exception 'INVALID_PUBG_ID';
  end if;

  v_lock_dest := case
    when v_reward.account_type = 'mlbb' then
      coalesce(
        regexp_replace(
          coalesce(substring(v_clean_dest from '^\d{5,12}\s*\(\d{2,6}\)'), v_clean_dest),
          '\s+', '', 'g'
        ),
        v_clean_dest
      )
    else v_clean_dest
  end;

  -- Lock payout destination to a single account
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

-- Tiered Referral Rate Helper (5% -> 7% at 5+ friends -> 10% at 15+ friends)
create or replace function public.get_referral_commission_rate(p_referrer_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when (select count(*) from public.profiles where referred_by = p_referrer_id and is_banned = false) >= 15 then 0.10
    when (select count(*) from public.profiles where referred_by = p_referrer_id and is_banned = false) >= 5 then 0.07
    else 0.05
  end;
$$;

-- B. Idempotent Offerwall Postback Credit / Chargeback (+ Tiered Referral Commission)
-- Strictly callable by service_role only (never anon/authenticated clients)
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
  v_balance integer;
  v_referred_by uuid;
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

  -- Prevent duplicate postback processing
  if exists (
    select 1 from public.point_ledger
    where source = p_source and reference_id = p_reference_id
  ) then
    return false;
  end if;

  -- Verify & cap chargebacks/reversals against original credited transaction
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

  select points_balance, referred_by
    into v_balance, v_referred_by
    from public.profiles
    where id = p_user_id
    for update;

  if not found then
    return false;
  end if;

  update public.profiles
    set points_balance = greatest(0, points_balance + v_effective_points)
    where id = p_user_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (p_user_id, v_effective_points, 'offerwall', p_source, p_reference_id, p_description);

  -- Credit tiered referral bonus (5% / 7% / 10%) to inviter on positive earnings
  if v_effective_points > 0 and v_referred_by is not null and v_referred_by <> p_user_id then
    v_ref_rate := public.get_referral_commission_rate(v_referred_by);
    v_ref_bonus := floor(v_effective_points * v_ref_rate)::integer;
    if v_ref_bonus > 0 then
      perform 1 from public.profiles where id = v_referred_by for update;
      if found then
        update public.profiles
          set points_balance = points_balance + v_ref_bonus,
              referral_earned_points = referral_earned_points + v_ref_bonus
          where id = v_referred_by;

        insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
          values (
            v_referred_by,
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

-- C. Admin Review Submission (+ Rank Bonus & Tiered Referral Commission on Approval)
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
  v_bonus_rate numeric := 0;
  v_rank_bonus integer := 0;
  v_total_earned integer := 0;
  v_ref_rate numeric;
  v_ref_bonus integer;
begin
  if auth.role() <> 'service_role' and not exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  ) then
    raise exception 'ADMIN_ONLY';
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
    update public.task_submissions set status = 'approved' where id = p_submission_id;
    update public.tasks set quota_used = least(quota_total, quota_used + 1) where id = v_sub.task_id;

    select referred_by, hidden_rank_score into v_profile
      from public.profiles
      where id = v_sub.user_id
      for update;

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
          hidden_rank_score = hidden_rank_score + 40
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
      v_ref_rate := public.get_referral_commission_rate(v_profile.referred_by);
      v_ref_bonus := floor(v_total_earned * v_ref_rate)::integer;
      if v_ref_bonus > 0 then
        perform 1 from public.profiles where id = v_profile.referred_by for update;
        if found then
          update public.profiles
            set points_balance = points_balance + v_ref_bonus,
                referral_earned_points = referral_earned_points + v_ref_bonus
            where id = v_profile.referred_by;

          insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
          values (
            v_profile.referred_by,
            v_ref_bonus,
            'referral_bonus',
            'ref_submission',
            p_submission_id::text,
            'Урилгын ' || round(v_ref_rate * 100)::integer || '% урамшуулал (' || v_task.title || ')'
          )
          on conflict (source, reference_id) do nothing;
        end if;
      end if;
    end if;
  else
    update public.task_submissions set status = 'rejected' where id = p_submission_id;
  end if;

  return true;
end;
$$;

-- D. Bind Referral Code Once (cannot self-refer or overwrite)
create or replace function public.claim_referral(
  p_user_id uuid,
  p_referral_code text
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing_referrer uuid;
  v_inviter_id uuid;
begin
  if auth.role() <> 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'UNAUTHORIZED';
  end if;

  select referred_by into v_existing_referrer
    from public.profiles
    where id = p_user_id
    for update;

  if not found or v_existing_referrer is not null then
    return false;
  end if;

  select id into v_inviter_id
    from public.profiles
    where referral_code = upper(trim(p_referral_code))
      and id <> p_user_id;

  if not found then
    return false;
  end if;

  update public.profiles
    set referred_by = v_inviter_id
    where id = p_user_id;

  return true;
end;
$$;

-- E. Atomic Promo Code Redemption (prevents Limit Overrun Race Conditions via FOR UPDATE)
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
  v_clean_code text := upper(trim(p_code));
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

  perform 1
    from public.profiles
    where id = p_user_id
    for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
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

-- F. Atomic Daily Check-in (prevents parallel multi-claim race conditions via FOR UPDATE)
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

  if v_profile.last_checkin_date = v_today then
    raise exception 'ALREADY_CHECKED_IN';
  end if;

  if v_profile.last_checkin_date = (v_today - 1) then
    v_next_streak := (v_profile.checkin_streak % 7) + 1;
  else
    v_next_streak := 1;
  end if;

  v_earned := case when v_next_streak = 7 then 150 else 30 end;

  update public.profiles
    set points_balance = points_balance + v_earned,
        hidden_rank_score = hidden_rank_score + 15,
        last_checkin_date = v_today,
        checkin_streak = v_next_streak
    where id = p_user_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (
      p_user_id,
      v_earned,
      'checkin',
      'checkin',
      p_user_id::text || ':' || to_char(v_today, 'YYYY-MM-DD'),
      'Ирц — ' || v_next_streak || '/7 өдөр (+' || v_earned || ' оноо)'
    );

  return v_earned;
end;
$$;

-- G. Update Safe Profile Settings (blocks Mass Assignment of points/role/rank)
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
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if length(v_clean_name) < 2 then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;

  update public.profiles
    set display_name = v_clean_name,
        hide_name = coalesce(p_hide_name, hide_name),
        hide_points = coalesce(p_hide_points, hide_points),
        age_group = case
          when trim(coalesce(p_age_group, '')) in ('13-17', '18-24', '25-34', '35+') then trim(p_age_group)
          else age_group
        end,
        occupation = case
          when trim(coalesce(p_occupation, '')) in ('student_school', 'student_uni', 'employed', 'other') then trim(p_occupation)
          else occupation
        end,
        location = case
          when trim(coalesce(p_location, '')) in ('ulaanbaatar', 'province') then trim(p_location)
          else location
        end
    where id = v_uid;

  return found;
end;
$$;

-- H. Server-Only Verified Survey Completion (callable ONLY by service_role)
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
  v_task record;
  v_bonus_rate numeric := 0;
  v_rank_bonus integer := 0;
  v_total_earned integer := 0;
  v_rank_xp integer := 0;
  v_ref_rate numeric;
  v_ref_bonus integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found or v_profile.is_banned then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'USER_NOT_FOUND');
  end if;

  if v_profile.trust_score < 60 then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'TRUST_RESTRICTED');
  end if;

  select * into v_task from public.tasks where id = p_task_id and is_active = true for update;
  if not found or v_task.quota_used >= v_task.quota_total then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'TASK_UNAVAILABLE');
  end if;

  if v_task.creator_id is not null and v_task.creator_id = p_user_id then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'OWN_CAMPAIGN');
  end if;

  if exists (select 1 from public.task_submissions where task_id = p_task_id and user_id = p_user_id) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'ALREADY_SUBMITTED');
  end if;

  if not p_passed then
    insert into public.task_submissions (
      task_id, user_id, proof_text, duration_sec, device_hash, quality_score, fraud_flags, passed_trap, status
    ) values (
      p_task_id, p_user_id, left(coalesce(p_reason, 'Rejected'), 500), p_duration_sec, nullif(trim(p_device_hash), ''),
      p_quality_score, coalesce(p_fraud_flags, '[]'::jsonb), false, 'rejected'
    );

    update public.profiles
      set trust_score = greatest(0, trust_score - greatest(0, coalesce(p_trust_penalty, 15)))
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
        completed_surveys_count = completed_surveys_count + 1
    where id = p_user_id;

  insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (p_user_id, v_task.reward_points, 'survey', 'survey', p_task_id::text || ':' || p_user_id::text, v_task.title);

  if v_rank_bonus > 0 then
    insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
      values (p_user_id, v_rank_bonus, 'rank_bonus', 'rank_survey', p_task_id::text || ':' || p_user_id::text, 'Rank урамшуулал (' || v_task.title || ')');
  end if;

  if v_profile.referred_by is not null and v_profile.referred_by <> p_user_id then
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

  return jsonb_build_object('ok', true, 'points_earned', v_total_earned, 'rank_bonus', v_rank_bonus);
end;
$$;

-- I. Server-Only Auto-Verified Task Completion (e.g. Telegram join)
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
  if not found or v_profile.is_banned then
    return jsonb_build_object('ok', false, 'points_earned', 0);
  end if;

  select * into v_task from public.tasks where id = p_task_id and is_active = true for update;
  if not found or v_task.quota_used >= v_task.quota_total then
    return jsonb_build_object('ok', false, 'points_earned', 0);
  end if;

  if v_task.creator_id is not null and v_task.creator_id = p_user_id then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'OWN_CAMPAIGN');
  end if;

  if exists (select 1 from public.task_submissions where task_id = p_task_id and user_id = p_user_id) then
    return jsonb_build_object('ok', false, 'points_earned', 0);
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

  return jsonb_build_object('ok', true, 'points_earned', v_total_earned, 'rank_bonus', v_rank_bonus);
end;
$$;

-- J. Admin Redemption Review (mark paid or refund atomically)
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
begin
  if auth.role() <> 'service_role' and not exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  ) then
    raise exception 'ADMIN_ONLY';
  end if;

  select * into v_red from public.redemptions where id = p_redemption_id for update;
  if not found or v_red.status <> 'pending' then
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
  end if;

  return true;
end;
$$;

-- K. Public Privacy-Safe Leaderboard & Recent Payout Proof RPCs
create or replace function public.get_leaderboard()
returns table (
  id uuid,
  display_name text,
  points_balance integer,
  surveys_count integer,
  hidden_rank_score integer
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    p.id,
    case when p.hide_name then 'Нууц гишүүн' else p.display_name end as display_name,
    p.points_balance,
    p.completed_surveys_count as surveys_count,
    p.hidden_rank_score
  from public.profiles p
  where p.is_banned = false
  order by p.points_balance desc, p.completed_surveys_count desc
  limit 50;
$$;

create or replace function public.get_recent_payout_proofs()
returns table (
  id uuid,
  masked_user text,
  reward_title text,
  points_cost integer,
  created_at timestamptz
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    r.id,
    case
      when p.hide_name then 'Н***'
      else left(coalesce(p.display_name, 'Г'), 1) || '***'
    end as masked_user,
    r.reward_title,
    r.points_cost,
    r.created_at
  from public.redemptions r
  left join public.profiles p on p.id = r.user_id
  where r.status = 'paid'
  order by r.created_at desc
  limit 10;
$$;

-- Lock down RPC execution grants
revoke all on function public.request_redemption(uuid, text, text, integer, text, text) from public, anon;
grant execute on function public.request_redemption(uuid, text, text, integer, text, text) to authenticated, service_role;

revoke all on function public.credit_offerwall_postback(uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.credit_offerwall_postback(uuid, text, text, integer, text) to service_role;

revoke all on function public.review_submission(uuid, boolean) from public, anon;
grant execute on function public.review_submission(uuid, boolean) to authenticated, service_role;

revoke all on function public.claim_referral(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_referral(uuid, text) to service_role;

revoke all on function public.redeem_promo_code(uuid, text) from public, anon;
grant execute on function public.redeem_promo_code(uuid, text) to authenticated, service_role;

revoke all on function public.claim_daily_checkin(uuid) from public, anon;
grant execute on function public.claim_daily_checkin(uuid) to authenticated, service_role;

revoke all on function public.update_my_profile_settings(text, boolean, boolean, text, text, text) from public, anon;
grant execute on function public.update_my_profile_settings(text, boolean, boolean, text, text, text) to authenticated, service_role;

revoke all on function public.complete_verified_survey(uuid, uuid, boolean, integer, integer, jsonb, integer, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.complete_verified_survey(uuid, uuid, boolean, integer, integer, jsonb, integer, text, text, jsonb) to service_role;

revoke all on function public.complete_auto_task(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.complete_auto_task(uuid, uuid, text, text) to service_role;

revoke all on function public.review_redemption(uuid, boolean, text) from public, anon;
grant execute on function public.review_redemption(uuid, boolean, text) to authenticated, service_role;

revoke all on function public.get_leaderboard() from public;
grant execute on function public.get_leaderboard() to anon, authenticated, service_role;

revoke all on function public.get_recent_payout_proofs() from public;
grant execute on function public.get_recent_payout_proofs() to anon, authenticated, service_role;

-- L. Update Username / Email Identity Safely
create or replace function public.update_my_account_identity(
  p_username text,
  p_email text
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_username text := lower(trim(coalesce(p_username, '')));
  v_clean_email text := lower(trim(coalesce(p_email, '')));
begin
  if auth.role() <> 'service_role' then
    raise exception 'UNAUTHORIZED';
  end if;

  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if length(v_clean_username) > 0 then
    if v_clean_username !~ '^[a-z0-9_.-]{3,24}$' then
      raise exception 'INVALID_USERNAME';
    end if;

    if exists (
      select 1 from public.profiles
      where lower(username) = v_clean_username
        and id <> v_uid
    ) then
      raise exception 'USERNAME_TAKEN';
    end if;

    update public.profiles
      set username = v_clean_username
      where id = v_uid;
  end if;

  if length(v_clean_email) > 0 then
    if exists (
      select 1 from public.profiles
      where (lower(email) = v_clean_email or public.canonicalize_email(email) = public.canonicalize_email(v_clean_email))
        and id <> v_uid
    ) then
      raise exception 'EMAIL_TAKEN';
    end if;

    update public.profiles
      set email = v_clean_email
      where id = v_uid;
  end if;

  return true;
end;
$$;

revoke all on function public.update_my_account_identity(text, text) from public, anon, authenticated;
grant execute on function public.update_my_account_identity(text, text) to service_role;

-- M. Automated Self-Service Campaign Creation (Points Instant Publish or Invoice Order)
create or replace function public.create_automated_campaign(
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
  p_notes text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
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
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_package_type not in ('survey', 'social', 'banner') then
    raise exception 'INVALID_PACKAGE';
  end if;
  if p_payment_method not in ('points_instant', 'invoice_auto') then
    raise exception 'INVALID_PAYMENT_METHOD';
  end if;

  -- Exclude auto-injected attention-trap questions from billable question count
  if jsonb_typeof(p_questions) = 'array' then
    select count(*)::integer into v_q_count
      from jsonb_array_elements(p_questions) elem
      where nullif(trim(coalesce(elem->>'trapExpectedValue', '')), '') is null;
  end if;

  if p_package_type = 'survey' and v_q_count < 2 then
    raise exception 'INVALID_SURVEY_QUESTIONS';
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or v_profile.is_banned then
    raise exception 'USER_RESTRICTED';
  end if;

  if not coalesce(v_profile.can_create_campaigns, false) then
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
    v_per_person_mnt := 350 + greatest(0, v_q_count - 5) * 25;
    v_price_mnt := v_participants * v_per_person_mnt;
    v_reward_points := round(v_per_person_mnt * 10 * 0.63)::integer;
  end if;

  v_points_cost := v_price_mnt * 10;

  if p_payment_method = 'points_instant' then
    if v_profile.points_balance < v_points_cost then
      raise exception 'INSUFFICIENT_POINTS';
    end if;

    update public.profiles
      set points_balance = points_balance - v_points_cost
      where id = v_uid;

    if p_package_type = 'banner' then
      insert into public.site_settings (key, value)
      values ('sponsor_banner', coalesce(p_banner_config, '{}'::jsonb))
      on conflict (key) do update set value = excluded.value, updated_at = now();
    else
      insert into public.tasks (
        creator_id, title, description, category, reward_points, estimated_minutes,
        quota_total, external_url, instructions, require_screenshot, verification_mode,
        target_handle, telegram_channel, target_age_group, target_occupation, questions, is_active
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
        true
      )
      returning id into v_task_id;
    end if;

    insert into public.advertiser_orders (
      creator_id, package_type, org_name, contact, participants_count, questions_count,
      estimated_price_mnt, points_cost, payment_method, published_task_id, notes, status
    ) values (
      v_uid, p_package_type, left(trim(p_org_name), 120), left(trim(p_contact), 120),
      v_participants, v_q_count, v_price_mnt, v_points_cost, 'points_instant', v_task_id,
      left(coalesce(p_notes, ''), 1000), 'live'
    )
    returning id into v_order_id;

    insert into public.point_ledger (user_id, amount, entry_type, source, reference_id, description)
    values (
      v_uid, -v_points_cost, 'campaign', 'campaign', v_order_id::text,
      'Автомат захиалга: ' || left(trim(coalesce(p_title, p_org_name)), 80)
    );

    return jsonb_build_object(
      'ok', true,
      'status', 'live',
      'order_id', v_order_id,
      'task_id', v_task_id,
      'points_cost', v_points_cost
    );
  end if;

  -- Automated Invoice mode: pre-store campaign payload with DAAL-XXXXXX reference
  v_payment_ref := 'DAAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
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
    'banner_config', p_banner_config
  );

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

revoke all on function public.create_automated_campaign(text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text) from public, anon;
grant execute on function public.create_automated_campaign(text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text) to authenticated, service_role;

-- N. Strict k-Anonymized Zero-Identifier Advertiser Report RPC (k >= 5, no user/device/timestamp leak)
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
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select id, creator_id, questions
    into v_task
    from public.tasks
    where id = p_task_id;

  if not found or v_task.creator_id is distinct from v_uid then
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

  -- Deterministically shuffled rows containing ONLY answers & coarsened date (YYYY-MM-DD)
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

revoke all on function public.get_advertiser_survey_report(uuid) from public, anon;
grant execute on function public.get_advertiser_survey_report(uuid) to authenticated, service_role;

-- O. Toggle Own Campaign Active Status Safely (prevents tampering with reward_points/quota)
create or replace function public.toggle_my_task_active(
  p_task_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_next boolean;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  update public.tasks
    set is_active = not is_active
    where id = p_task_id
      and creator_id = v_uid
    returning is_active into v_next;

  if not found then
    raise exception 'FORBIDDEN';
  end if;

  return v_next;
end;
$$;

revoke all on function public.toggle_my_task_active(uuid) from public, anon;
grant execute on function public.toggle_my_task_active(uuid) to authenticated, service_role;

-- P. Request Creator Access (user asks owner to unlock /advertise campaign builder)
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

  select is_banned, can_create_campaigns
    into v_profile
    from public.profiles
    where id = v_uid;

  if not found or v_profile.is_banned then
    raise exception 'USER_RESTRICTED';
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

-- Q. Cancel Own Pending Redemption (atomic FOR UPDATE lock + idempotent point refund)
create or replace function public.cancel_my_redemption(
  p_redemption_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_red record;
  v_reward record;
  v_clean_dest text;
  v_lock_dest text;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_red
    from public.redemptions
    where id = p_redemption_id
      and user_id = v_uid
    for update;

  if not found or v_red.status <> 'pending' then
    raise exception 'CANNOT_CANCEL';
  end if;

  perform 1 from public.profiles where id = v_uid for update;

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
    v_clean_dest := lower(trim(v_red.destination));
    v_lock_dest := case
      when v_reward.account_type = 'mlbb' then
        coalesce(
          regexp_replace(
            coalesce(substring(v_clean_dest from '^\d{5,12}\s*\(\d{2,6}\)'), v_clean_dest),
            '\s+', '', 'g'
          ),
          v_clean_dest
        )
      else v_clean_dest
    end;

    if not exists (
      select 1
      from public.redemptions r
      join public.reward_catalog rc on rc.key = r.reward_key
      where r.user_id = v_uid
        and r.id <> p_redemption_id
        and r.status in ('pending', 'paid')
        and rc.account_type = v_reward.account_type
        and (
          case
            when rc.account_type = 'mlbb' then
              coalesce(
                regexp_replace(
                  coalesce(substring(lower(trim(r.destination)) from '^\d{5,12}\s*\(\d{2,6}\)'), lower(trim(r.destination))),
                  '\s+', '', 'g'
                ),
                lower(trim(r.destination))
              )
            else lower(trim(r.destination))
          end
        ) = v_lock_dest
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

-- R. Get Own Invited Friends Count (zero PII exposed)
create or replace function public.get_my_referral_count()
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
  from public.profiles
  where referred_by = auth.uid();
$$;

revoke all on function public.get_my_referral_count() from public, anon;
grant execute on function public.get_my_referral_count() to authenticated, service_role;

-- S. Claim One-Time Milestone Quest Bonus (atomic + idempotent)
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
  if not found or v_profile.is_banned then
    raise exception 'USER_RESTRICTED';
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
      select (
        (select count(*) from public.task_submissions ts join public.tasks t on t.id = ts.task_id where ts.user_id = v_uid and ts.status = 'approved' and t.category = 'social') +
        (select count(*) from public.point_ledger pl where pl.user_id = v_uid and pl.entry_type = 'offerwall' and pl.amount > 0)
      )::integer into v_progress;
    when 'ms_invite_1' then
      v_reward := 300;
      v_target := 1;
      v_label := 'Анхны урилга';
      select count(*)::integer into v_progress from public.profiles where referred_by = v_uid;
    when 'ms_invite_5' then
      v_reward := 1000;
      v_target := 5;
      v_label := '7% Урилгын шат';
      select count(*)::integer into v_progress from public.profiles where referred_by = v_uid;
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

-- T. Create Support Ticket (max 3 open tickets per user)
create or replace function public.create_support_ticket(
  p_category text,
  p_subject text,
  p_message text
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_banned boolean;
  v_open_count integer;
  v_cat text := trim(coalesce(p_category, ''));
  v_subj text := left(trim(coalesce(p_subject, '')), 120);
  v_msg text := left(trim(coalesce(p_message, '')), 1000);
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select is_banned into v_banned from public.profiles where id = v_uid;
  if not found or v_banned then
    raise exception 'USER_RESTRICTED';
  end if;

  if v_cat not in ('missing_points', 'payout', 'other') then
    raise exception 'INVALID_CATEGORY';
  end if;

  if char_length(v_subj) < 4 or char_length(v_msg) < 8 then
    raise exception 'INVALID_INPUT';
  end if;

  select count(*)::integer into v_open_count
    from public.support_tickets
    where user_id = v_uid and status = 'open';

  if v_open_count >= 3 then
    raise exception 'TOO_MANY_OPEN_TICKETS';
  end if;

  insert into public.support_tickets (user_id, category, subject, message)
  values (v_uid, v_cat, v_subj, v_msg)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_support_ticket(text, text, text) from public, anon;
grant execute on function public.create_support_ticket(text, text, text) to authenticated, service_role;

-- Explicit least-privilege table grants for Supabase PostgREST roles (RLS enforces row scoping)
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant select on public.reward_catalog, public.site_settings, public.tasks to anon;
grant select on public.profiles, public.tasks, public.task_submissions, public.point_ledger, public.payout_accounts, public.redemptions, public.promo_redemptions, public.advertiser_orders, public.creator_access_requests, public.support_tickets, public.reward_catalog, public.site_settings to authenticated;
grant insert on public.task_submissions, public.advertiser_orders to authenticated;
grant usage, select on all sequences in schema public to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- Auto-create profile when a new user signs up (enforces 1 email + unique username strictly)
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Seed initial sponsor banner & welcome promo code
insert into public.site_settings (key, value)
values (
  'sponsor_banner',
  '{"enabled": true, "badge": "Спонсор", "title": "Та судалгаа болон брэндээ бодит Монгол хэрэглэгчдэд хүргэхийг хүсэж байна уу?", "ctaLabel": "Захиалга өгөх", "targetUrl": "/advertise"}'::jsonb
)
on conflict (key) do nothing;

insert into public.promo_codes (code, points, max_uses, is_active)
values ('WELCOME500', 500, 100, true)
on conflict (code) do nothing;

-- Automated SMS/Email OTP verification codes (server-only via service_role)
create table if not exists public.otp_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('sms', 'email')),
  destination text not null,
  purpose text not null check (purpose in ('password_reset', 'phone_verify')),
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_otp_codes_lookup
  on public.otp_codes (channel, purpose, destination, created_at desc)
  where used_at is null;

alter table public.otp_codes enable row level security;
revoke all on public.otp_codes from public, anon, authenticated;
grant all privileges on public.otp_codes to service_role;

-- =====================================================================
-- Production Security Hardening Migration (Serverless Persistence)
-- =====================================================================

-- 1. Allow 'processing' atomic lock state for G2Bulk redemptions
alter table public.redemptions drop constraint if exists redemptions_status_check;
alter table public.redemptions add constraint redemptions_status_check
  check (status in ('pending', 'processing', 'paid', 'refunded', 'cancelled'));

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
  end if;

  return true;
end;
$$;

-- 2. Persist QPay invoice/payment metadata on advertiser_orders
alter table public.advertiser_orders add column if not exists qpay_invoice_id text;
alter table public.advertiser_orders add column if not exists qpay_payment_id text;
alter table public.advertiser_orders add column if not exists qpay_receipt jsonb;

-- 3. Persistent revoked admin sessions (survives serverless cold starts)
create table if not exists public.admin_revoked_sessions (
  jti text primary key,
  expires_at timestamptz not null,
  revoked_at timestamptz not null default now()
);
alter table public.admin_revoked_sessions enable row level security;
revoke all on public.admin_revoked_sessions from public, anon, authenticated;
grant all privileges on public.admin_revoked_sessions to service_role;

-- 4. Persistent admin security audit logs
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  event text not null,
  ip text not null,
  masked_email text not null default '-',
  user_agent text not null default 'unknown',
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists idx_admin_audit_logs_created_at
  on public.admin_audit_logs (created_at desc);
alter table public.admin_audit_logs enable row level security;
revoke all on public.admin_audit_logs from public, anon, authenticated;
grant all privileges on public.admin_audit_logs to service_role;

-- 5. Persistent webhook deduplication table
create table if not exists public.handled_webhooks (
  provider text not null,
  event_key text not null,
  created_at timestamptz not null default now(),
  primary key (provider, event_key)
);
alter table public.handled_webhooks enable row level security;
revoke all on public.handled_webhooks from public, anon, authenticated;
grant all privileges on public.handled_webhooks to service_role;

-- 6. Persistent G2Bulk spend tracking & daily spending cap ledger
create table if not exists public.g2bulk_spend_log (
  id uuid primary key default gen_random_uuid(),
  redemption_id uuid unique,
  reward_key text not null,
  order_uid text,
  estimated_usd numeric(10,4) not null default 0,
  actual_usd numeric(10,4),
  status text not null default 'processing' check (status in ('processing', 'completed', 'failed')),
  created_at timestamptz not null default now()
);
create index if not exists idx_g2bulk_spend_log_created_at
  on public.g2bulk_spend_log (created_at desc);
alter table public.g2bulk_spend_log enable row level security;
revoke all on public.g2bulk_spend_log from public, anon, authenticated;
grant all privileges on public.g2bulk_spend_log to service_role;

-- 7. Distributed rate-limit buckets + atomic RPC (used when Upstash Redis is absent)
create table if not exists public.rate_limit_buckets (
  bucket_key text primary key,
  count integer not null default 1,
  reset_at timestamptz not null
);
alter table public.rate_limit_buckets enable row level security;
revoke all on public.rate_limit_buckets from public, anon, authenticated;
grant all privileges on public.rate_limit_buckets to service_role;

create or replace function public.check_rate_limit_db(
  p_key text,
  p_limit integer,
  p_window_ms integer,
  p_increment boolean default true
) returns table (
  allowed boolean,
  remaining integer,
  retry_after_sec integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_window interval := (greatest(1000, p_window_ms)::text || ' milliseconds')::interval;
  v_row public.rate_limit_buckets%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'SERVICE_ROLE_ONLY';
  end if;

  if not p_increment then
    select * into v_row from public.rate_limit_buckets where bucket_key = p_key;
    if not found or v_row.reset_at <= v_now then
      return query select true, greatest(0, p_limit), 0;
      return;
    end if;
    if v_row.count >= p_limit then
      return query select false, 0, greatest(1, ceil(extract(epoch from (v_row.reset_at - v_now)))::integer);
      return;
    end if;
    return query select true, greatest(0, p_limit - v_row.count), greatest(1, ceil(extract(epoch from (v_row.reset_at - v_now)))::integer);
    return;
  end if;

  insert into public.rate_limit_buckets as b (bucket_key, count, reset_at)
  values (p_key, 1, v_now + v_window)
  on conflict (bucket_key) do update
    set count = case when b.reset_at <= v_now then 1 else b.count + 1 end,
        reset_at = case when b.reset_at <= v_now then v_now + v_window else b.reset_at end
  returning * into v_row;

  if v_row.count > p_limit then
    return query select false, 0, greatest(1, ceil(extract(epoch from (v_row.reset_at - v_now)))::integer);
  else
    return query select true, greatest(0, p_limit - v_row.count), greatest(1, ceil(extract(epoch from (v_row.reset_at - v_now)))::integer);
  end if;
end;
$$;

revoke all on function public.check_rate_limit_db(text, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.check_rate_limit_db(text, integer, integer, boolean) to service_role;

notify pgrst, 'reload schema';

-- =====================================================================
-- Wave 1 Deep Security, Zero-Leak & Catalog Parity Migration
-- =====================================================================

-- 1. Sync reward_catalog CHECK constraint & ALL 17 rewards with src/lib/config.ts
alter table public.reward_catalog drop constraint if exists reward_catalog_account_type_check;
alter table public.reward_catalog add constraint reward_catalog_account_type_check
  check (account_type in ('cash', 'mlbb', 'pubg', 'roblox', 'freefire', 'genshin', 'valorant'));

insert into public.reward_catalog (key, title, account_type, points_cost, is_active) values
  ('cash_5000', 'Бэлэн мөнгө · 5,000 ₮', 'cash', 50000, true),
  ('cash_10000', 'Бэлэн мөнгө · 10,000 ₮', 'cash', 100000, true),
  ('cash_20000', 'Бэлэн мөнгө · 20,000 ₮', 'cash', 200000, true),
  ('cash_50000', 'Бэлэн мөнгө · 50,000 ₮', 'cash', 500000, true),
  ('mlbb_55', 'MLBB · 55 DIAMOND', 'mlbb', 32000, true),
  ('mlbb_86', 'MLBB · 86 DIAMOND', 'mlbb', 45000, true),
  ('mlbb_wdp', 'MLBB · Weekly Diamond Pass', 'mlbb', 57000, true),
  ('mlbb_172', 'MLBB · 172 DIAMOND', 'mlbb', 90000, true),
  ('pubg_60', 'PUBG Mobile · 60 UC', 'pubg', 42000, true),
  ('pubg_325', 'PUBG Mobile · 325 UC', 'pubg', 210000, true),
  ('robux_70_gp', 'Roblox · 70 Robux', 'roblox', 28000, true),
  ('robux_100_pin', 'Roblox · 100 Robux', 'roblox', 40000, true),
  ('ff_110', 'Free Fire · 110 DIAMOND', 'freefire', 38000, true),
  ('ff_310', 'Free Fire · 310 DIAMOND', 'freefire', 110000, true),
  ('genshin_60', 'Genshin Impact · 60 Crystals', 'genshin', 46000, true),
  ('genshin_welkin', 'Genshin Impact · Welkin Moon', 'genshin', 247000, true),
  ('valorant_5eur', 'Valorant · 5 EUR Код (~475 VP)', 'valorant', 238000, true)
on conflict (key) do update set
  title = excluded.title,
  account_type = excluded.account_type,
  points_cost = excluded.points_cost,
  is_active = excluded.is_active;

update public.reward_catalog
  set is_active = false
  where key in ('mlbb_20', 'mlbb_60');

-- 2. Unique payment & invoice indexes to kill QPay replay attacks
create unique index if not exists idx_adv_orders_qpay_payment_id
  on public.advertiser_orders (qpay_payment_id)
  where qpay_payment_id is not null;

create unique index if not exists idx_adv_orders_qpay_invoice_id
  on public.advertiser_orders (qpay_invoice_id)
  where qpay_invoice_id is not null;

-- 3. Authoritative unique profiles.phone + demographics cooldown + task/support columns
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists demographics_updated_at timestamptz;
alter table public.tasks add column if not exists closes_at timestamptz;
alter table public.tasks add column if not exists updated_at timestamptz default now();
alter table public.support_tickets add column if not exists image_url text;

-- Safe non-colliding phone backfill from auth.users metadata
with cleaned as (
  select
    u.id,
    regexp_replace(coalesce(u.raw_user_meta_data->>'phone', ''), '\D', '', 'g') as dig,
    row_number() over (
      partition by regexp_replace(coalesce(u.raw_user_meta_data->>'phone', ''), '\D', '', 'g')
      order by u.created_at asc
    ) as rn
  from auth.users u
  where regexp_replace(coalesce(u.raw_user_meta_data->>'phone', ''), '\D', '', 'g') ~ '^[6-9][0-9]{7}$'
)
update public.profiles p
  set phone = c.dig
  from cleaned c
  where p.id = c.id
    and c.rn = 1
    and p.phone is null;

create unique index if not exists idx_profiles_phone_unique
  on public.profiles (phone)
  where phone is not null and length(phone) = 8;

-- Replace false-positive-prone unique device_hash with non-unique index
drop index if exists public.idx_unique_task_device;
create index if not exists idx_task_submissions_device_hash
  on public.task_submissions (task_id, device_hash)
  where device_hash is not null;

-- 4. Server-side survey_sessions table (prevents speeding bypass & hides answers)
create table if not exists public.survey_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, task_id)
);
alter table public.survey_sessions enable row level security;
revoke all on public.survey_sessions from public, anon, authenticated;
grant all privileges on public.survey_sessions to service_role;

-- 5. Privacy-hardened leaderboard (never leaks raw UUID, hidden points, or hidden_rank_score)
create or replace function public.get_leaderboard()
returns table (
  id uuid,
  display_name text,
  points_balance integer,
  surveys_count integer,
  hidden_rank_score integer
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    md5(p.id::text || 'cx_lb_v2')::uuid as id,
    case
      when p.hide_name then left(coalesce(nullif(trim(p.display_name), ''), 'Х'), 1) || '***'
      else p.display_name
    end as display_name,
    case when p.hide_points then null::integer else p.points_balance end as points_balance,
    p.completed_surveys_count as surveys_count,
    0 as hidden_rank_score
  from public.profiles p
  where p.is_banned = false
  order by p.points_balance desc, p.completed_surveys_count desc
  limit 50;
$$;

-- 6. Referral commission parity (3% / 4% / 5% on active referrals only) + revoke public access
create or replace function public.get_referral_commission_rate(p_referrer_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when (
      select count(*) from public.profiles
      where referred_by = p_referrer_id and is_banned = false and completed_surveys_count >= 1
    ) >= 15 then 0.05
    when (
      select count(*) from public.profiles
      where referred_by = p_referrer_id and is_banned = false and completed_surveys_count >= 1
    ) >= 5 then 0.04
    else 0.03
  end;
$$;
revoke all on function public.get_referral_commission_rate(uuid) from public, anon, authenticated;
grant execute on function public.get_referral_commission_rate(uuid) to service_role;

-- 7. Canonicalized payout_accounts lock inside request_redemption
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
  v_balance integer;
  v_banned boolean;
  v_completed_surveys integer;
  v_existing_owner uuid;
  v_redemption_id uuid;
  v_clean_dest text := lower(trim(p_destination));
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

  select points_balance, is_banned, completed_surveys_count
    into v_balance, v_banned, v_completed_surveys
    from public.profiles
    where id = p_user_id
    for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  if v_banned then
    raise exception 'USER_BANNED';
  end if;

  if v_balance < v_reward.points_cost then
    raise exception 'INSUFFICIENT_POINTS';
  end if;

  if coalesce(v_completed_surveys, 0) < 1 and not exists (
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

  -- Canonicalize lock key so formatting/name tweaks cannot bypass 1-destination-per-user
  v_lock_dest := case
    when v_reward.account_type = 'cash' then
      coalesce(
        substring(upper(regexp_replace(v_clean_dest, '\s+', '', 'g')) from 'MN[0-9]{14,18}'),
        regexp_replace(v_clean_dest, '[^a-z0-9]', '', 'g')
      )
    when v_reward.account_type = 'mlbb' then
      regexp_replace(
        coalesce(substring(v_clean_dest from '^\d{5,12}\s*\(\d{2,6}\)'), v_clean_dest),
        '[^0-9()]', '', 'g'
      )
    when v_reward.account_type in ('pubg', 'freefire') then
      regexp_replace(v_clean_dest, '\D', '', 'g')
    when v_reward.account_type = 'roblox' then
      regexp_replace(v_clean_dest, '^@|\s+', '', 'g')
    else
      regexp_replace(v_clean_dest, '\s+', '', 'g')
  end;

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

-- 8. Block banned users in promo, daily checkin & active-only referral milestones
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
  v_banned boolean;
  v_clean_code text := upper(trim(p_code));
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

  select is_banned into v_banned
    from public.profiles
    where id = p_user_id
    for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  if v_banned then
    raise exception 'USER_BANNED';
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

  if v_profile.is_banned then
    raise exception 'USER_BANNED';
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

  update public.profiles
    set points_balance = points_balance + v_earned,
        hidden_rank_score = hidden_rank_score + 15,
        last_checkin_date = v_today,
        checkin_streak = v_next_streak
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
  if not found or v_profile.is_banned then
    raise exception 'USER_RESTRICTED';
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
      select (
        (select count(*) from public.task_submissions ts join public.tasks t on t.id = ts.task_id where ts.user_id = v_uid and ts.status = 'approved' and t.category = 'social') +
        (select count(*) from public.point_ledger pl where pl.user_id = v_uid and pl.entry_type = 'offerwall' and pl.amount > 0)
      )::integer into v_progress;
    when 'ms_invite_1' then
      v_reward := 300;
      v_target := 1;
      v_label := 'Анхны урилга';
      select count(*)::integer into v_progress from public.profiles where referred_by = v_uid and is_banned = false and completed_surveys_count >= 1;
    when 'ms_invite_5' then
      v_reward := 1000;
      v_target := 5;
      v_label := '4% Урилгын шат';
      select count(*)::integer into v_progress from public.profiles where referred_by = v_uid and is_banned = false and completed_surveys_count >= 1;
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

-- 9. Campaign pricing parity (350 + q*50, 50% reward) + block direct sponsor_banner overwrite
create or replace function public.create_automated_campaign(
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
  p_notes text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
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
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_package_type not in ('survey', 'social', 'banner') then
    raise exception 'INVALID_PACKAGE';
  end if;
  if p_payment_method not in ('points_instant', 'invoice_auto') then
    raise exception 'INVALID_PAYMENT_METHOD';
  end if;

  if p_package_type = 'banner' and v_banner_url <> '' and v_banner_url !~ '^(/|https://)' then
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
  if not found or v_profile.is_banned then
    raise exception 'USER_RESTRICTED';
  end if;

  if not coalesce(v_profile.can_create_campaigns, false) and auth.role() <> 'service_role' then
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
    -- UI parity: 350 + q * 50 MNT, 50% participant share
    v_per_person_mnt := 350 + v_q_count * 50;
    v_price_mnt := v_participants * v_per_person_mnt;
    v_reward_points := round(v_per_person_mnt * 10 * 0.50)::integer;
  end if;

  v_points_cost := v_price_mnt * 10;

  if p_payment_method = 'points_instant' then
    if v_profile.points_balance < v_points_cost then
      raise exception 'INSUFFICIENT_POINTS';
    end if;

    update public.profiles
      set points_balance = points_balance - v_points_cost
      where id = v_uid;

    if p_package_type = 'banner' then
      -- Banner orders are staged as awaiting_review instead of letting callers overwrite global sponsor_banner directly
      insert into public.advertiser_orders (
        creator_id, package_type, org_name, contact, participants_count, questions_count,
        estimated_price_mnt, points_cost, payment_method, campaign_payload, notes, status
      ) values (
        v_uid, 'banner', left(trim(p_org_name), 120), left(trim(p_contact), 120),
        0, 0, v_price_mnt, v_points_cost, 'points_instant',
        jsonb_build_object('banner_config', p_banner_config),
        left(coalesce(p_notes, ''), 1000), 'new'
      )
      returning id into v_order_id;
    else
      insert into public.tasks (
        creator_id, title, description, category, reward_points, estimated_minutes,
        quota_total, external_url, instructions, require_screenshot, verification_mode,
        target_handle, telegram_channel, target_age_group, target_occupation, questions, is_active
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
        true
      )
      returning id into v_task_id;

      insert into public.advertiser_orders (
        creator_id, package_type, org_name, contact, participants_count, questions_count,
        estimated_price_mnt, points_cost, payment_method, published_task_id, notes, status
      ) values (
        v_uid, p_package_type, left(trim(p_org_name), 120), left(trim(p_contact), 120),
        v_participants, v_q_count, v_price_mnt, v_points_cost, 'points_instant', v_task_id,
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
      'status', case when p_package_type = 'banner' then 'new' else 'live' end,
      'order_id', v_order_id,
      'task_id', v_task_id,
      'points_cost', v_points_cost
    );
  end if;

  v_payment_ref := 'DAAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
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
    'banner_config', p_banner_config
  );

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

-- 10. Owner-scoped campaign update/close RPCs & atomic OTP attempt increment
create or replace function public.update_my_campaign(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_closes_at timestamptz default null
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHORIZED';
  end if;
  update public.tasks
    set title = left(trim(coalesce(p_title, title)), 140),
        description = left(trim(coalesce(p_description, description)), 400),
        closes_at = coalesce(p_closes_at, closes_at),
        updated_at = now()
    where id = p_task_id
      and creator_id = auth.uid();
  return found;
end;
$$;

revoke all on function public.update_my_campaign(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.update_my_campaign(uuid, text, text, timestamptz) to authenticated, service_role;

create or replace function public.close_my_campaign(p_task_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHORIZED';
  end if;
  update public.tasks
    set is_active = false,
        closes_at = now(),
        updated_at = now()
    where id = p_task_id
      and creator_id = auth.uid();
  return found;
end;
$$;

revoke all on function public.close_my_campaign(uuid) from public, anon;
grant execute on function public.close_my_campaign(uuid) to authenticated, service_role;

create or replace function public.increment_otp_attempts(p_otp_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_attempts integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'SERVICE_ROLE_ONLY';
  end if;
  update public.otp_codes
    set attempts = attempts + 1
    where id = p_otp_id
      and used_at is null
      and attempts < 5
    returning attempts into v_attempts;
  return coalesce(v_attempts, 999);
end;
$$;

revoke all on function public.increment_otp_attempts(uuid) from public, anon, authenticated;
grant execute on function public.increment_otp_attempts(uuid) to service_role;

notify pgrst, 'reload schema';

-- =====================================================================
-- Wave 2 Security, Anti-Abuse, Multi-Invoice QPay & UX RPC Migration
-- =====================================================================

-- 1. Persistent tombstone hashes (prevents delete -> re-register payout/promo farming)
create table if not exists public.deleted_identity_hashes (
  kind text not null check (kind in ('email', 'phone')),
  value_hash text not null,
  reason text not null default 'account_deleted',
  created_at timestamptz not null default now(),
  primary key (kind, value_hash)
);
alter table public.deleted_identity_hashes enable row level security;
revoke all on public.deleted_identity_hashes from public, anon, authenticated;
grant all privileges on public.deleted_identity_hashes to service_role;

-- 2. Profile tombstone & indexed canonical email (eliminates .limit(500) cap)
alter table public.profiles add column if not exists deleted_at timestamptz;
alter table public.profiles add column if not exists email_canonical text;
alter table public.tasks add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_profile_email_canonical()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email is null or trim(new.email) = '' then
    new.email_canonical := null;
  else
    new.email_canonical := public.canonicalize_email(new.email);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_email_canonical on public.profiles;
create trigger trg_profiles_email_canonical
  before insert or update of email on public.profiles
  for each row execute function public.set_profile_email_canonical();

update public.profiles
  set email_canonical = public.canonicalize_email(email)
  where email is not null and (email_canonical is null or email_canonical = '');

do $$
begin
  create unique index if not exists idx_profiles_email_canonical
    on public.profiles (email_canonical)
    where email_canonical is not null and deleted_at is null;
exception when unique_violation then
  create index if not exists idx_profiles_email_canonical_nonuniq
    on public.profiles (email_canonical)
    where email_canonical is not null;
end;
$$;

-- 3. QPay multi-invoice history & e-Barimt persistence
alter table public.advertiser_orders
  add column if not exists qpay_invoice_ids text[] not null default '{}';
alter table public.advertiser_orders
  add column if not exists qpay_ebarimt_id text;

update public.advertiser_orders
  set qpay_invoice_ids = array[qpay_invoice_id]
  where qpay_invoice_id is not null
    and cardinality(qpay_invoice_ids) = 0;

-- 4. Revoke direct client PostgREST access to moderated/admin RPCs
revoke all on function public.create_automated_campaign(
  text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text
) from public, anon, authenticated;
grant execute on function public.create_automated_campaign(
  text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text
) to service_role;

revoke all on function public.update_my_campaign(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.update_my_campaign(uuid, text, text, timestamptz) to service_role;

revoke all on function public.close_my_campaign(uuid) from public, anon, authenticated;
grant execute on function public.close_my_campaign(uuid) to service_role;

revoke all on function public.review_submission(uuid, boolean) from public, anon, authenticated;
grant execute on function public.review_submission(uuid, boolean) to service_role;

revoke all on function public.review_redemption(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.review_redemption(uuid, boolean, text) to service_role;

-- 5. Service-role campaign creation RPC (invoked ONLY by moderated /api/campaigns/create)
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
  p_notes text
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

  if p_package_type = 'banner' and v_banner_url <> '' and v_banner_url !~ '^(/|https://)' then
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

  if not coalesce(v_profile.can_create_campaigns, false) then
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
        jsonb_build_object('banner_config', p_banner_config),
        left(coalesce(p_notes, ''), 1000), 'new'
      )
      returning id into v_order_id;
    else
      insert into public.tasks (
        creator_id, title, description, category, reward_points, estimated_minutes,
        quota_total, external_url, instructions, require_screenshot, verification_mode,
        target_handle, telegram_channel, target_age_group, target_occupation, questions, is_active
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
        true
      )
      returning id into v_task_id;

      insert into public.advertiser_orders (
        creator_id, package_type, org_name, contact, participants_count, questions_count,
        estimated_price_mnt, points_cost, payment_method, published_task_id, notes, status
      ) values (
        v_uid, p_package_type, left(trim(p_org_name), 120), left(trim(p_contact), 120),
        v_participants, v_q_count, v_price_mnt, v_points_cost, 'points_instant', v_task_id,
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
      'status', case when p_package_type = 'banner' then 'new' else 'live' end,
      'order_id', v_order_id,
      'task_id', v_task_id,
      'points_cost', v_points_cost
    );
  end if;

  v_payment_ref := 'DAAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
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
    'banner_config', p_banner_config
  );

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
  uuid, text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text
) from public, anon, authenticated;
grant execute on function public.create_automated_campaign_for_user(
  uuid, text, text, text, text, text, text, integer, jsonb, text, text, text, text, text, text, integer, jsonb, text
) to service_role;

-- 6. Fix cancel_my_redemption canonical lock key parity with request_redemption
create or replace function public.cancel_my_redemption(
  p_redemption_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_red record;
  v_reward record;
  v_clean_dest text;
  v_lock_dest text;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_red
    from public.redemptions
    where id = p_redemption_id
      and user_id = v_uid
    for update;

  if not found or v_red.status <> 'pending' then
    raise exception 'CANNOT_CANCEL';
  end if;

  perform 1 from public.profiles where id = v_uid for update;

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
    v_clean_dest := lower(trim(v_red.destination));
    v_lock_dest := case
      when v_reward.account_type = 'cash' then
        coalesce(
          substring(upper(regexp_replace(v_clean_dest, '\s+', '', 'g')) from 'MN[0-9]{14,18}'),
          regexp_replace(v_clean_dest, '[^a-z0-9]', '', 'g')
        )
      when v_reward.account_type = 'mlbb' then
        regexp_replace(
          coalesce(substring(v_clean_dest from '^\d{5,12}\s*\(\d{2,6}\)'), v_clean_dest),
          '[^0-9()]', '', 'g'
        )
      when v_reward.account_type in ('pubg', 'freefire') then
        regexp_replace(v_clean_dest, '\D', '', 'g')
      when v_reward.account_type = 'roblox' then
        regexp_replace(v_clean_dest, '^@|\s+', '', 'g')
      else
        regexp_replace(v_clean_dest, '\s+', '', 'g')
    end;

    if not exists (
      select 1
      from public.redemptions r
      join public.reward_catalog rc on rc.key = r.reward_key
      where r.user_id = v_uid
        and r.id <> p_redemption_id
        and r.status in ('pending', 'processing', 'paid')
        and rc.account_type = v_reward.account_type
        and (
          case
            when rc.account_type = 'cash' then
              coalesce(
                substring(upper(regexp_replace(lower(trim(r.destination)), '\s+', '', 'g')) from 'MN[0-9]{14,18}'),
                regexp_replace(lower(trim(r.destination)), '[^a-z0-9]', '', 'g')
              )
            when rc.account_type = 'mlbb' then
              regexp_replace(
                coalesce(substring(lower(trim(r.destination)) from '^\d{5,12}\s*\(\d{2,6}\)'), lower(trim(r.destination))),
                '[^0-9()]', '', 'g'
              )
            when rc.account_type in ('pubg', 'freefire') then
              regexp_replace(lower(trim(r.destination)), '\D', '', 'g')
            when rc.account_type = 'roblox' then
              regexp_replace(lower(trim(r.destination)), '^@|\s+', '', 'g')
            else
              regexp_replace(lower(trim(r.destination)), '\s+', '', 'g')
          end
        ) = v_lock_dest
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

-- 7. Fix get_leaderboard() regression: include is_me and true SQL rank_position
drop function if exists public.get_leaderboard();
create or replace function public.get_leaderboard()
returns table (
  id uuid,
  display_name text,
  points_balance integer,
  surveys_count integer,
  hidden_rank_score integer,
  is_me boolean,
  rank_position integer
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    md5(p.id::text || 'cx_lb_v2')::uuid as id,
    case
      when p.hide_name then left(coalesce(nullif(trim(p.display_name), ''), 'Х'), 1) || '***'
      else p.display_name
    end as display_name,
    case when p.hide_points then null::integer else p.points_balance end as points_balance,
    p.completed_surveys_count as surveys_count,
    0 as hidden_rank_score,
    (p.id = auth.uid()) as is_me,
    row_number() over (order by p.points_balance desc, p.completed_surveys_count desc)::integer as rank_position
  from public.profiles p
  where p.is_banned = false
    and p.deleted_at is null
  order by p.points_balance desc, p.completed_surveys_count desc
  limit 50;
$$;
revoke all on function public.get_leaderboard() from public;
grant execute on function public.get_leaderboard() to anon, authenticated, service_role;

-- 8. Public trap-stripped tasks RPC (hides trapExpectedValue / correctAnswer / correctAnswers)
create or replace function public.get_public_tasks()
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
  created_at timestamptz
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
      )
      else null
    end as questions,
    t.is_active,
    t.closes_at,
    t.created_at
  from public.tasks t
  where t.is_active = true
    and (t.closes_at is null or t.closes_at > now())
  order by t.is_featured desc, t.created_at desc;
$$;
revoke all on function public.get_public_tasks() from public;
grant execute on function public.get_public_tasks() to anon, authenticated, service_role;

-- 9. Public real platform stats RPC (prevents demo 15,000 -> 0 jump on home)
create or replace function public.get_public_platform_stats()
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'active_tasks', (
      select count(*)::integer
      from public.tasks
      where is_active = true
        and (closes_at is null or closes_at > now())
        and quota_used < quota_total
    ),
    'total_users', (
      select count(*)::integer
      from public.profiles
      where is_banned = false and deleted_at is null
    ),
    'paid_redemptions_points', (
      select coalesce(sum(points_cost), 0)::bigint
      from public.redemptions
      where status = 'paid'
    ),
    'paid_redemptions_mnt', (
      select round(coalesce(sum(points_cost), 0) / 10.0)::bigint
      from public.redemptions
      where status = 'paid'
    )
  );
$$;
revoke all on function public.get_public_platform_stats() from public;
grant execute on function public.get_public_platform_stats() to anon, authenticated, service_role;

notify pgrst, 'reload schema';


-- =====================================================================
-- Wave 3: Automatic Trust Score Recovery Migration
-- =====================================================================

alter table public.profiles
  add column if not exists last_trust_penalty_at timestamptz;

-- 1. Update complete_verified_survey: track last penalty & recover +5 on pass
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
  v_task record;
  v_bonus_rate numeric := 0;
  v_rank_bonus integer := 0;
  v_total_earned integer := 0;
  v_rank_xp integer := 0;
  v_ref_rate numeric;
  v_ref_bonus integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found or v_profile.is_banned then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'USER_NOT_FOUND');
  end if;

  if v_profile.trust_score < 60 then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'TRUST_RESTRICTED');
  end if;

  select * into v_task from public.tasks where id = p_task_id and is_active = true for update;
  if not found or v_task.quota_used >= v_task.quota_total then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'TASK_UNAVAILABLE');
  end if;

  if v_task.creator_id is not null and v_task.creator_id = p_user_id then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'OWN_CAMPAIGN');
  end if;

  if exists (select 1 from public.task_submissions where task_id = p_task_id and user_id = p_user_id) then
    return jsonb_build_object('ok', false, 'points_earned', 0, 'reason', 'ALREADY_SUBMITTED');
  end if;

  if not p_passed then
    insert into public.task_submissions (
      task_id, user_id, proof_text, duration_sec, device_hash, quality_score, fraud_flags, passed_trap, status
    ) values (
      p_task_id, p_user_id, left(coalesce(p_reason, 'Rejected'), 500), p_duration_sec, nullif(trim(p_device_hash), ''),
      p_quality_score, coalesce(p_fraud_flags, '[]'::jsonb), false, 'rejected'
    );

    update public.profiles
      set trust_score = greatest(0, trust_score - greatest(0, coalesce(p_trust_penalty, 15))),
          last_trust_penalty_at = now()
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

  return jsonb_build_object('ok', true, 'points_earned', v_total_earned, 'rank_bonus', v_rank_bonus);
end;
$$;

revoke all on function public.complete_verified_survey(uuid, uuid, boolean, integer, integer, jsonb, integer, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.complete_verified_survey(uuid, uuid, boolean, integer, integer, jsonb, integer, text, text, jsonb) to service_role;

-- 2. Update review_submission: recover +5 trust_score on admin approval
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
    update public.task_submissions set status = 'approved' where id = p_submission_id;
    update public.tasks set quota_used = least(quota_total, quota_used + 1) where id = v_sub.task_id;

    select referred_by, hidden_rank_score into v_profile
      from public.profiles
      where id = v_sub.user_id
      for update;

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
      v_ref_rate := public.get_referral_commission_rate(v_profile.referred_by);
      v_ref_bonus := floor(v_total_earned * v_ref_rate)::integer;
      if v_ref_bonus > 0 then
        perform 1 from public.profiles where id = v_profile.referred_by for update;
        if found then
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

-- 3. Update claim_daily_checkin: auto-recover +15 trust_score after 7 penalty-free days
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

  if v_profile.is_banned then
    raise exception 'USER_BANNED';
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
            and (ao.status = 'refunded' or ao.refund_status in ('requested', 'processing', 'completed'))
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

-- 13. Advertiser orders refund & ebarimt backfill + extended status CHECK + direct INSERT lockdown + inquiry/campaign/refund RPCs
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

update public.advertiser_orders
  set ebarimt_status = 'issued'
  where qpay_ebarimt_id is not null
    and qpay_ebarimt_id <> 'ISSUING'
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
  check (refund_status is null or refund_status in ('none', 'requested', 'processing', 'completed'));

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
    'title', left(trim(coalesce(p_title, 'Ð¡ÑƒÐ´Ð°Ð»Ð³Ð°Ð°')), 140),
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
        left(trim(coalesce(p_title, 'Ð¡ÑƒÐ´Ð°Ð»Ð³Ð°Ð°')), 140),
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
      'ÐÐ²Ñ‚Ð¾Ð¼Ð°Ñ‚ Ð·Ð°Ñ…Ð¸Ð°Ð»Ð³Ð°: ' || left(trim(coalesce(p_title, p_org_name)), 80)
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
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), v_final_username, 'Ð¥ÑÑ€ÑÐ³Ð»ÑÐ³Ñ‡'), 48),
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

-- =============================================================================
-- 2026-12-20 eBarimt 3.0 + QPay Hardening Migration (Idempotent)
-- Run this script once in the Supabase SQL Editor after 20261220_final_hardening_fixes.sql.
-- Safe to re-run multiple times without breaking existing tables or data.
-- =============================================================================

-- 1. Persist full eBarimt 3.0 receipt data, 33-digit DDTD, lock TTL, timestamps, and dedicated note column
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
  add column if not exists ebarimt_note text,
  add column if not exists refund_lock_at timestamptz;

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
