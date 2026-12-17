-- =====================================================================
-- TillTalk core database (Supabase / Postgres)
-- Every store's data lives here. Row-level security (RLS) makes sure
-- each signed-in person only sees the stores they belong to, and only
-- does what their role allows (owner / manager / cashier).
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.
-- =====================================================================

-- gen_random_uuid() is built into Postgres 13+, no extension needed.

-- ---------------------------------------------------------------------
-- Plans (Free / Starter / Growth / Pro). Edited only by platform admins.
-- Customers, bills: 0 = unlimited. Staff: 0 = owner only.
-- Message allowances are what's included each month; after that the
-- extra price applies, or sending stops if the extra price is 0.
-- ---------------------------------------------------------------------
create table public.plans (
  id             text primary key,
  name           text not null,
  sort           int  not null default 0,
  price          numeric(10,2) not null default 0 check (price >= 0),
  mkt_msgs       int  not null default 0 check (mkt_msgs >= 0),
  util_msgs      int  not null default 0 check (util_msgs >= 0),
  extra_mkt      numeric(8,2) not null default 0 check (extra_mkt >= 0),
  extra_util     numeric(8,2) not null default 0 check (extra_util >= 0),
  max_customers  int  not null default 0 check (max_customers >= 0),
  max_bills      int  not null default 0 check (max_bills >= 0),
  max_staff      int  not null default 0 check (max_staff >= 0),
  auto_reminders boolean not null default false,
  offers         boolean not null default false,
  active         boolean not null default true
);

insert into public.plans (id,name,sort,price,mkt_msgs,util_msgs,extra_mkt,extra_util,max_customers,max_bills,max_staff,auto_reminders,offers) values
 ('free',   'Free',   0,    0,    0,   100, 0,   0,    200,  300, 0,  false, false),
 ('starter','Starter',1,  799,  300,  1000, 1.5, 0.25, 1000,   0, 1,  true,  false),
 ('growth', 'Growth', 2, 1999, 1000,  2000, 1.5, 0.25, 5000,   0, 3,  true,  true),
 ('pro',    'Pro',    3, 4999, 3000,  5000, 1.4, 0.22,    0,   0, 10, true,  true);

-- People who run the TillTalk platform (you).
create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- ---------------------------------------------------------------------
-- Stores
-- ---------------------------------------------------------------------
create table public.stores (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(btrim(name)) between 1 and 80),
  owner_name        text not null default '',
  type              text not null default 'Other',
  city              text not null default '',
  phone             text not null check (phone ~ '^[0-9]{10}$'),       -- owner's login mobile
  whatsapp          text not null default '',
  gstin             text not null default '' check (gstin = '' or gstin ~ '^[0-9A-Z]{15}$'),
  upi_id            text not null default '' check (upi_id = '' or (length(upi_id) <= 100 and upi_id ~ '^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$')),
  logo_path         text,
  timezone          text not null default 'Asia/Kolkata',
  plan_id           text not null default 'starter' references public.plans(id),
  status            text not null default 'trial' check (status in ('trial','active','suspended')),
  requested_plan_id text references public.plans(id),
  requested_at      timestamptz,
  packs             text[] not null default '{}',
  settings          jsonb not null default '{}'::jsonb,   -- alert thresholds, welcome offer, gold rate, making %
  bill_seq          int not null default 0,
  job_seq           int not null default 0,
  quote_seq         int not null default 0,
  wa_phone_number_id text,       -- WhatsApp Cloud API ids, set by the server only
  wa_waba_id         text,
  created_at        timestamptz not null default now()
);
create unique index stores_phone_key on public.stores(phone);

-- Owner + staff of each store. Staff logins are created by a server
-- function (it needs to create the sign-in account), so there is no
-- insert policy for ordinary users.
create table public.members (
  store_id   uuid not null references public.stores(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('owner','manager','cashier')),
  name       text not null default '',
  phone      text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);
create index members_user_idx on public.members(user_id);

-- ---------------------------------------------------------------------
-- Helper functions used by the security rules.
-- security definer = they can look at members without tripping RLS.
-- ---------------------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;

-- The caller's role in a store, or null. Suspended stores lock everyone out.
create or replace function public.my_role(p_store uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.role
  from members m join stores s on s.id = m.store_id
  where m.store_id = p_store and m.user_id = auth.uid()
    and m.active and s.status <> 'suspended'
$$;

create or replace function public.is_member(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role(p_store) is not null
$$;

create or replace function public.can_manage(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(p_store) in ('owner','manager'), false)
$$;

create or replace function public.is_owner(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(p_store) = 'owner', false)
$$;

-- Internal flag: set by our own functions so guard triggers let them
-- change protected columns (bill numbers etc.).
create or replace function public._internal_on() returns void
language sql as $$ select set_config('tilltalk.internal','1',true) $$;

create or replace function public._is_internal() returns boolean
language sql stable as $$
  select coalesce(current_setting('tilltalk.internal', true),'') = '1'
      or auth.uid() is null      -- server (service role) calls
$$;

-- Today's date in the store's time zone.
create or replace function public.store_today(p_store uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from stores where id = p_store),'Asia/Kolkata'))::date
$$;

create or replace function public.store_date(p_store uuid, p_ts timestamptz) returns date
language sql stable security definer set search_path = public as $$
  select (p_ts at time zone coalesce((select timezone from stores where id = p_store),'Asia/Kolkata'))::date
$$;

-- ---------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------
create table public.customers (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null references public.stores(id) on delete cascade,
  name            text not null default '' check (length(name) <= 80),
  phone           text not null check (phone ~ '^[0-9]{10,13}$'),
  birth_month     smallint check (birth_month between 1 and 12),
  birth_day       smallint check (birth_day between 1 and 31),
  opted_out       boolean not null default false,
  sms_only        boolean not null default false,
  consent_at      timestamptz,
  consent_via     text,                       -- 'QR', 'counter', 'import'
  source          text not null default 'manual',
  prev_spend      numeric(12,2) not null default 0,  -- history imported from before TillTalk
  prev_visits     int not null default 0,
  prev_last_visit date,
  measurements    jsonb,
  measured_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (store_id, phone)
);

create table public.prescriptions (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  tested_on   date not null,
  right_eye   jsonb not null default '{}'::jsonb,   -- {SPH,CYL,AXIS,ADD}
  left_eye    jsonb not null default '{}'::jsonb,
  pd          text not null default '',
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index prescriptions_cust_idx on public.prescriptions(customer_id);

-- ---------------------------------------------------------------------
-- Products
-- GST rates allowed after the September 2025 reform: 0, 5, 18, 40,
-- plus the special rates for gold/silver (3), cut stones (1.5),
-- rough diamonds (0.25).
-- ---------------------------------------------------------------------
create table public.products (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 80),
  price      numeric(12,2) not null check (price >= 0),        -- includes GST
  cost       numeric(12,2) check (cost >= 0),                  -- optional, for profit
  gst_rate   numeric(5,2) not null default 5 check (gst_rate in (0,0.25,1.5,3,5,18,40)),
  barcode    text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index products_store_idx on public.products(store_id);

-- ---------------------------------------------------------------------
-- Offers (campaigns) - defined before bills because bills point at them
-- ---------------------------------------------------------------------
create table public.campaigns (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 60),
  audience   text not null check (audience in ('all','inactive','regular','big','bmonth')),
  code       text not null check (code ~ '^[A-Z0-9]{3,12}$'),
  message    text not null check (length(message) between 1 and 1000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (store_id, code)
);

create table public.campaign_recipients (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  store_id    uuid not null references public.stores(id) on delete cascade,
  sent_at     timestamptz,
  primary key (campaign_id, customer_id)
);

-- ---------------------------------------------------------------------
-- Orders / jobs (tailor, laundry, repair, bakery)
-- ---------------------------------------------------------------------
create table public.jobs (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  job_no      int,
  customer_id uuid references public.customers(id) on delete set null,
  title       text not null check (length(btrim(title)) between 1 and 120),
  details     text not null default '',
  due_on      date not null,
  total       numeric(12,2) not null default 0 check (total >= 0),
  advance     numeric(12,2) not null default 0 check (advance >= 0),
  advance_via text not null default 'Cash' check (advance_via in ('Cash','UPI','Card')),
  status      text not null default 'Received' check (status in ('Received','In progress','Ready','Delivered')),
  ready_at    timestamptz,
  done_at     timestamptz,
  bill_id     uuid,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  check (advance <= total),
  unique (store_id, job_no)
);

-- Quotes (hardware, electronics, repair)
create table public.quotes (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  quote_no    int,
  customer_id uuid references public.customers(id) on delete set null,
  items       jsonb not null,                -- [{name,price,qty,gst_rate}]
  discount    numeric(12,2) not null default 0,
  gst_total   numeric(12,2) not null default 0,
  total       numeric(12,2) not null default 0,
  valid_until date not null,
  status      text not null default 'Open' check (status in ('Open','Billed','Cancelled')),
  bill_id     uuid,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (store_id, quote_no)
);

-- ---------------------------------------------------------------------
-- Bills. Created, edited and cancelled ONLY through the functions
-- further down, so totals and bill numbers can't be tampered with.
-- ---------------------------------------------------------------------
create table public.bills (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  bill_no      int not null,
  customer_id  uuid references public.customers(id) on delete set null,
  subtotal     numeric(12,2) not null,
  discount     numeric(12,2) not null default 0,
  gst_total    numeric(12,2) not null default 0,
  total        numeric(12,2) not null,
  advance      numeric(12,2) not null default 0,   -- paid earlier on an order
  payment_mode text not null check (payment_mode in ('Cash','UPI','Card','Credit')),
  paid_at      timestamptz,                        -- for Credit bills
  paid_via     text check (paid_via in ('Cash','UPI','Card')),
  offer_id     uuid references public.campaigns(id) on delete set null,
  job_id       uuid references public.jobs(id) on delete set null,
  quote_id     uuid references public.quotes(id) on delete set null,
  created_by   uuid default auth.uid(),
  created_by_name text not null default '',
  created_at   timestamptz not null default now(),
  edited_at    timestamptz,
  edited_by_name text,
  cancelled_at timestamptz,
  cancelled_by_name text,
  unique (store_id, bill_no)
);
create index bills_store_date_idx on public.bills(store_id, created_at);
create index bills_customer_idx on public.bills(customer_id);

create table public.bill_items (
  id       bigint generated always as identity primary key,
  bill_id  uuid not null references public.bills(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  name     text not null,
  price    numeric(12,2) not null,      -- per unit, incl. GST; negative for old-gold exchange
  qty      numeric(10,3) not null check (qty > 0),
  gst_rate numeric(5,2) not null check (gst_rate in (0,0.25,1.5,3,5,18,40)),
  cost     numeric(12,2)
);
create index bill_items_bill_idx on public.bill_items(bill_id);

alter table public.jobs   add constraint jobs_bill_fk   foreign key (bill_id) references public.bills(id) on delete set null;
alter table public.quotes add constraint quotes_bill_fk foreign key (bill_id) references public.bills(id) on delete set null;

-- ---------------------------------------------------------------------
-- WhatsApp / SMS messages. category drives plan usage:
--   mkt  = Meta "marketing" (offers, win-back, birthdays...)
--   util = Meta "utility"  (bills, payment reminders, order updates...)
-- channel 'api' = sent automatically through WhatsApp (counts to plan)
--         'manual' = opened in WhatsApp on the phone, 'sms' = copied SMS
-- ---------------------------------------------------------------------
create table public.messages (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  customer_id  uuid references public.customers(id) on delete set null,
  kind         text not null,
  category     text not null check (category in ('mkt','util')),
  ref          text,
  channel      text not null default 'api' check (channel in ('api','manual','sms')),
  status       text not null default 'queued' check (status in ('queued','sent','delivered','read','failed')),
  body         text,
  wa_message_id text,
  error        text,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  sent_at      timestamptz
);
create index messages_store_month_idx on public.messages(store_id, created_at);
create unique index messages_dedupe_idx on public.messages(store_id, kind, ref) where ref is not null and channel = 'api';

create table public.reminder_rules (
  store_id uuid not null references public.stores(id) on delete cascade,
  kind     text not null check (kind in ('thanks','winback','bday','due','repeat','eyetest','welcome')),
  enabled  boolean not null default true,
  days     int not null default 0 check (days between 0 and 730),
  message  text not null check (length(message) between 1 and 1000),
  primary key (store_id, kind)
);

-- ---------------------------------------------------------------------
-- Cash book
-- ---------------------------------------------------------------------
create table public.expenses (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  spent_on   date not null,
  amount     numeric(12,2) not null check (amount > 0),
  category   text not null check (category in ('Stock purchase','Salary','Rent','Electricity','Tea and snacks','Transport','Owner took cash','Other')),
  note       text not null default '',
  paid_via   text not null default 'Cash' check (paid_via in ('Cash','UPI')),
  created_by uuid default auth.uid(),
  created_by_name text not null default '',
  created_at timestamptz not null default now()
);
create index expenses_store_day_idx on public.expenses(store_id, spent_on);

create table public.cash_days (
  store_id   uuid not null references public.stores(id) on delete cascade,
  day        date not null,
  opening    numeric(12,2) not null default 0 check (opening >= 0),
  counted    numeric(12,2),
  expected   numeric(12,2),
  closed_at  timestamptz,
  closed_by_name text,
  primary key (store_id, day)
);

-- Alerts for the owner (staff cancelled a bill, big discount, cash short...)
create table public.alerts (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  text       text not null,
  bill_id    uuid references public.bills(id) on delete set null,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index alerts_store_idx on public.alerts(store_id, created_at desc);

-- =====================================================================
-- Guard triggers
-- =====================================================================

-- Only admins / the server can change a store's plan, status, numbering
-- or WhatsApp ids. Owners request plan changes with request_plan().
create or replace function public._guard_store() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._is_internal() or public.is_admin() then return new; end if;
  if new.plan_id is distinct from old.plan_id
     or new.status is distinct from old.status
     or new.phone is distinct from old.phone
     or new.bill_seq is distinct from old.bill_seq
     or new.job_seq is distinct from old.job_seq
     or new.quote_seq is distinct from old.quote_seq
     or new.wa_phone_number_id is distinct from old.wa_phone_number_id
     or new.wa_waba_id is distinct from old.wa_waba_id
     or new.requested_plan_id is distinct from old.requested_plan_id then
    raise exception 'Only TillTalk can change this' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger stores_guard before update on public.stores
  for each row execute function public._guard_store();

-- Members: nobody can change their own role or switch themselves off,
-- and the owner row can only be changed by the server.
create or replace function public._guard_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._is_internal() or public.is_admin() then return new; end if;
  if old.role = 'owner' or new.role = 'owner' then
    raise exception 'The owner login can''t be changed here' using errcode = '42501';
  end if;
  if old.user_id = auth.uid() then
    raise exception 'You can''t change your own access' using errcode = '42501';
  end if;
  if new.store_id <> old.store_id or new.user_id <> old.user_id then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger members_guard before update on public.members
  for each row execute function public._guard_member();

-- Customer limit from the plan (covers single adds and imports).
create or replace function public._customer_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int; v_count int;
begin
  new.phone := regexp_replace(new.phone, '\D', '', 'g');
  if exists (select 1 from customers where store_id = new.store_id and phone = new.phone) then return new; end if; -- upsert of an existing customer
  select p.max_customers into v_max from stores s join plans p on p.id = s.plan_id where s.id = new.store_id;
  if coalesce(v_max,0) > 0 then
    select count(*) into v_count from customers where store_id = new.store_id;
    if v_count >= v_max then
      raise exception 'Customer limit of % reached on this plan. Upgrade to add more.', v_max using errcode = 'P0001';
    end if;
  end if;
  new.phone := regexp_replace(new.phone, '\D', '', 'g');
  return new;
end $$;
create trigger customers_limit before insert on public.customers
  for each row execute function public._customer_limit();

-- Order and quote numbers, per store.
create or replace function public._number_job() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._internal_on();
  update stores set job_seq = job_seq + 1 where id = new.store_id returning job_seq into new.job_no;
  return new;
end $$;
create trigger jobs_number before insert on public.jobs
  for each row execute function public._number_job();

create or replace function public._number_quote() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._internal_on();
  update stores set quote_seq = quote_seq + 1 where id = new.store_id returning quote_seq into new.quote_no;
  return new;
end $$;
create trigger quotes_number before insert on public.quotes
  for each row execute function public._number_quote();

-- Jobs: once billed, an order can't be edited except by the server.
create or replace function public._guard_job() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._is_internal() then return new; end if;
  if old.bill_id is not null then
    raise exception 'This order is already billed' using errcode = '42501';
  end if;
  if new.bill_id is distinct from old.bill_id or new.job_no is distinct from old.job_no or new.store_id <> old.store_id then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if new.status = 'Ready' and old.status <> 'Ready' then new.ready_at := now(); end if;
  if new.status = 'Delivered' and old.status <> 'Delivered' then new.done_at := now(); end if;
  return new;
end $$;
create trigger jobs_guard before update on public.jobs
  for each row execute function public._guard_job();

-- Quotes: totals are fixed once made; staff may only cancel.
create or replace function public._guard_quote() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._is_internal() then return new; end if;
  if new.status <> 'Cancelled' or old.status <> 'Open'
     or new.items is distinct from old.items or new.total is distinct from old.total then
    raise exception 'Quotes can only be cancelled here' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger quotes_guard before update on public.quotes
  for each row execute function public._guard_quote();

-- A record that points at a customer must belong to the same store.
create or replace function public._same_store_customer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.customer_id is not null and not exists (
       select 1 from customers where id = new.customer_id and store_id = new.store_id) then
    raise exception 'Customer not found in this store' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger jobs_same_store before insert or update of customer_id on public.jobs
  for each row execute function public._same_store_customer();
create trigger prescriptions_same_store before insert or update of customer_id on public.prescriptions
  for each row execute function public._same_store_customer();
create trigger recipients_same_store before insert or update of customer_id on public.campaign_recipients
  for each row execute function public._same_store_customer();
create trigger messages_same_store before insert or update of customer_id on public.messages
  for each row execute function public._same_store_customer();

-- =====================================================================
-- Row-level security
-- =====================================================================
alter table public.plans               enable row level security;
alter table public.platform_admins     enable row level security;
alter table public.stores              enable row level security;
alter table public.members             enable row level security;
alter table public.customers           enable row level security;
alter table public.prescriptions       enable row level security;
alter table public.products            enable row level security;
alter table public.campaigns           enable row level security;
alter table public.campaign_recipients enable row level security;
alter table public.jobs                enable row level security;
alter table public.quotes              enable row level security;
alter table public.bills               enable row level security;
alter table public.bill_items          enable row level security;
alter table public.messages            enable row level security;
alter table public.reminder_rules      enable row level security;
alter table public.expenses            enable row level security;
alter table public.cash_days           enable row level security;
alter table public.alerts              enable row level security;

-- Plans: anyone signed in can read (for the plans page); admins edit.
create policy plans_read  on public.plans for select to authenticated using (true);
create policy plans_admin on public.plans for all    to authenticated using (public.is_admin()) with check (public.is_admin());

create policy admins_self on public.platform_admins for select to authenticated using (user_id = auth.uid());

-- Stores: members read; owner/manager edit settings (guard trigger blocks plan/status).
-- New stores are made with create_store().
create policy stores_read   on public.stores for select to authenticated using (public.is_member(id) or public.is_admin());
create policy stores_update on public.stores for update to authenticated using (public.can_manage(id) or public.is_admin()) with check (public.can_manage(id) or public.is_admin());

-- Members: everyone in the store can see the team; only the owner manages staff.
create policy members_read   on public.members for select to authenticated using (public.is_member(store_id) or user_id = auth.uid() or public.is_admin());
create policy members_update on public.members for update to authenticated using (public.is_owner(store_id)) with check (public.is_owner(store_id));
create policy members_delete on public.members for delete to authenticated using (public.is_owner(store_id) and role <> 'owner');

-- Customers: everyone in the store reads/adds/edits. Delete only via delete_customer().
create policy customers_read   on public.customers for select to authenticated using (public.is_member(store_id));
create policy customers_insert on public.customers for insert to authenticated with check (public.is_member(store_id));
create policy customers_update on public.customers for update to authenticated using (public.is_member(store_id)) with check (public.is_member(store_id));

create policy rx_read   on public.prescriptions for select to authenticated using (public.is_member(store_id));
create policy rx_insert on public.prescriptions for insert to authenticated with check (public.is_member(store_id));
create policy rx_delete on public.prescriptions for delete to authenticated using (public.can_manage(store_id));

-- Products: everyone reads; owner/manager change prices.
create policy products_read  on public.products for select to authenticated using (public.is_member(store_id));
create policy products_write on public.products for all    to authenticated using (public.can_manage(store_id)) with check (public.can_manage(store_id));

-- Offers: everyone reads and can mark sends; owner/manager create.
create policy camp_read   on public.campaigns for select to authenticated using (public.is_member(store_id));
create policy camp_insert on public.campaigns for insert to authenticated with check (public.can_manage(store_id) and created_by = auth.uid());
create policy camp_delete on public.campaigns for delete to authenticated using (public.can_manage(store_id));
create policy rcpt_read   on public.campaign_recipients for select to authenticated using (public.is_member(store_id));
create policy rcpt_insert on public.campaign_recipients for insert to authenticated with check (public.can_manage(store_id) and exists (select 1 from campaigns c where c.id = campaign_id and c.store_id = campaign_recipients.store_id));
create policy rcpt_update on public.campaign_recipients for update to authenticated using (public.is_member(store_id)) with check (public.is_member(store_id));

-- Orders: everyone works on them; owner/manager delete.
create policy jobs_read   on public.jobs for select to authenticated using (public.is_member(store_id));
create policy jobs_insert on public.jobs for insert to authenticated with check (public.is_member(store_id) and bill_id is null and created_by = auth.uid());
create policy jobs_update on public.jobs for update to authenticated using (public.is_member(store_id)) with check (public.is_member(store_id));
create policy jobs_delete on public.jobs for delete to authenticated using (public.can_manage(store_id) and bill_id is null);

-- Quotes: made with create_quote(); staff may cancel.
create policy quotes_read   on public.quotes for select to authenticated using (public.is_member(store_id));
create policy quotes_update on public.quotes for update to authenticated using (public.is_member(store_id)) with check (public.is_member(store_id));

-- Bills: read only. All changes go through the functions below.
create policy bills_read on public.bills      for select to authenticated using (public.is_member(store_id));
create policy items_read on public.bill_items for select to authenticated using (public.is_member(store_id));

-- Messages: everyone reads. Phones may log manual WhatsApp/SMS sends;
-- automatic ('api') messages are written only by the server.
create policy msg_read   on public.messages for select to authenticated using (public.is_member(store_id));
create policy msg_manual on public.messages for insert to authenticated
  with check (public.is_member(store_id) and channel in ('manual','sms') and created_by = auth.uid());

create policy rules_read  on public.reminder_rules for select to authenticated using (public.is_member(store_id));
create policy rules_write on public.reminder_rules for all    to authenticated using (public.can_manage(store_id)) with check (public.can_manage(store_id));

-- Expenses: everyone adds; you can remove your own, managers any - but not once the day is closed.
create policy exp_read   on public.expenses for select to authenticated using (public.is_member(store_id));
create policy exp_insert on public.expenses for insert to authenticated
  with check (public.is_member(store_id) and created_by = auth.uid()
              and (spent_on = public.store_today(store_id) or public.can_manage(store_id))
              and not exists (select 1 from cash_days d where d.store_id = expenses.store_id and d.day = expenses.spent_on and d.closed_at is not null));
create policy exp_delete on public.expenses for delete to authenticated
  using ((public.can_manage(store_id) or created_by = auth.uid())
         and not exists (select 1 from cash_days d where d.store_id = expenses.store_id and d.day = expenses.spent_on and d.closed_at is not null));

-- Cash days: read by all; changed via set_opening_cash / close_day / reopen_day.
create policy days_read on public.cash_days for select to authenticated using (public.is_member(store_id));

-- Alerts: owner only.
create policy alerts_read on public.alerts for select to authenticated using (public.is_owner(store_id));
create policy alerts_mark on public.alerts for update to authenticated using (public.is_owner(store_id)) with check (public.is_owner(store_id));

-- =====================================================================
-- Functions the app calls (RPC)
-- =====================================================================

create or replace function public._my_name(p_store uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(m.name,''), 'Staff') || ' (' || initcap(m.role) || ')'
  from members m where m.store_id = p_store and m.user_id = auth.uid()
$$;

create or replace function public._alert(p_store uuid, p_text text, p_bill uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role(p_store) is distinct from 'owner' then
    insert into alerts(store_id, text, bill_id) values (p_store, p_text, p_bill);
  end if;
end $$;

create or replace function public._require(p_ok boolean, p_msg text) returns void
language plpgsql as $$
begin
  if not coalesce(p_ok,false) then raise exception '%', p_msg using errcode = '42501'; end if;
end $$;

create or replace function public._rupees(n numeric) returns text
language sql immutable as $$ select '₹' || to_char(round(n,2), 'FM99,99,99,990.00') $$;

-- Make a new store with the caller as owner.
create or replace function public.create_store(
  p_name text, p_owner_name text, p_type text, p_city text, p_phone text,
  p_whatsapp text default '', p_gstin text default '', p_upi text default '', p_plan text default 'starter'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
begin
  perform public._require(auth.uid() is not null, 'Please sign in first');
  if length(v_phone) = 12 and left(v_phone,2) = '91' then v_phone := right(v_phone,10); end if;
  perform public._require(exists (select 1 from plans where id = p_plan and active), 'Unknown plan');
  perform public._internal_on();
  insert into stores(name, owner_name, type, city, phone, whatsapp, gstin, upi_id, plan_id, packs)
  values (btrim(p_name), btrim(coalesce(p_owner_name,'')), coalesce(p_type,'Other'), btrim(coalesce(p_city,'')), v_phone,
          coalesce(nullif(regexp_replace(coalesce(p_whatsapp,''),'\D','','g'),''), v_phone),
          upper(btrim(coalesce(p_gstin,''))), btrim(coalesce(p_upi,'')), p_plan,
          case p_type when 'Tailor' then '{jobs,measure}' when 'Laundry' then '{jobs}' when 'Repair shop' then '{jobs,quotes}'
                      when 'Bakery' then '{jobs,cakes}' when 'Electronics' then '{jobs,quotes}' when 'Clothing' then '{measure}'
                      when 'Jeweller' then '{gold}' when 'Optician' then '{eyes}' when 'Hardware' then '{quotes}' else '{}' end::text[])
  returning id into v_id;
  insert into members(store_id, user_id, role, name, phone) values (v_id, auth.uid(), 'owner', btrim(coalesce(p_owner_name,'')), v_phone);
  insert into reminder_rules(store_id, kind, enabled, days, message) values
   (v_id,'thanks', true, 1,  'Hi {name}, thanks for shopping at {store}! How was everything? Reply with any feedback.'),
   (v_id,'winback',true, 30, 'Hi {name}, we miss you at {store}! Show this message for 10% off your next visit this week.'),
   (v_id,'bday',   true, 2,  'Happy birthday in advance, {name}! Enjoy a 15% birthday discount at {store} this week.'),
   (v_id,'due',    true, 7,  'Hi {name}, a gentle reminder that {amount} is pending at {store} from {date}. Pay by UPI to {upi}, or at the counter. Thank you!'),
   (v_id,'repeat', true, 2,  'Hi {name}, running low on {item}? You usually pick it up around now, and it''s in stock at {store}. Reply here and we''ll keep it ready for you.'),
   (v_id,'welcome',true, 0,  'Hi {name}, welcome to {store}! {offer}'),
   (v_id,'eyetest',p_type = 'Optician', 365, 'Hi {name}, it''s been a year since your eye test at {store}. Come in this week for a quick check-up.');
  return v_id;
end $$;

-- This month's usage against the plan.
create or replace function public.store_usage(p_store uuid)
returns table(mkt_used int, util_used int, bills_month int, customers int, staff int,
              mkt_included int, util_included int, extra_mkt numeric, extra_util numeric,
              max_bills int, max_customers int, max_staff int, plan_price numeric, amount_due numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_start timestamptz;
begin
  perform public._require(public.is_member(p_store) or public.is_admin(), 'Not allowed');
  v_start := (date_trunc('month', now() at time zone (select timezone from stores where id = p_store))) at time zone (select timezone from stores where id = p_store);
  return query
  with u as (
    select
      (select count(*)::int from messages m where m.store_id = p_store and m.channel = 'api' and m.status <> 'failed' and m.category = 'mkt'  and m.created_at >= v_start) as mk,
      (select count(*)::int from messages m where m.store_id = p_store and m.channel = 'api' and m.status <> 'failed' and m.category = 'util' and m.created_at >= v_start) as ut,
      (select count(*)::int from bills b where b.store_id = p_store and b.created_at >= v_start) as bl,
      (select count(*)::int from customers c where c.store_id = p_store) as cu,
      (select count(*)::int from members x where x.store_id = p_store and x.role <> 'owner') as sf
  )
  select u.mk, u.ut, u.bl, u.cu, u.sf, p.mkt_msgs, p.util_msgs, p.extra_mkt, p.extra_util, p.max_bills, p.max_customers, p.max_staff, p.price,
         p.price + greatest(u.mk - p.mkt_msgs, 0) * p.extra_mkt + greatest(u.ut - p.util_msgs, 0) * p.extra_util
  from u, stores s join plans p on p.id = s.plan_id where s.id = p_store;
end $$;

-- Can the server send one more message of this category right now?
create or replace function public.can_send(p_store uuid, p_category text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_category = 'mkt' then u.mkt_used < u.mkt_included or u.extra_mkt > 0
              else u.util_used < u.util_included or u.extra_util > 0 end
  from public.store_usage(p_store) u
$$;

-- Find or create a customer by mobile number.
create or replace function public._customer_for(p_store uuid, p_phone text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g'); v_id uuid; v_name text;
begin
  if v_phone = '' then return null; end if;
  if length(v_phone) = 12 and left(v_phone,2) = '91' then v_phone := right(v_phone,10); end if;
  if length(v_phone) < 10 then raise exception 'Enter a 10-digit mobile number' using errcode = '22023'; end if;
  select id, name into v_id, v_name from customers where store_id = p_store and phone = v_phone;
  if v_id is null then
    insert into customers(store_id, name, phone, source) values (p_store, coalesce(nullif(btrim(p_name),''), 'Customer ' || right(v_phone,4)), v_phone, 'bill')
    returning id into v_id;
  elsif nullif(btrim(p_name),'') is not null and btrim(p_name) <> v_name then
    update customers set name = btrim(p_name) where id = v_id;
  end if;
  return v_id;
end $$;

-- Work out totals from items, server-side.
-- p_items: [{"name":..,"price":..,"qty":..,"gst_rate":..,"cost":..}]
create or replace function public._totals(p_items jsonb, p_discount numeric,
  out subtotal numeric, out discount numeric, out gst_total numeric, out total numeric)
language plpgsql immutable as $$
declare it jsonb; v_f numeric;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item' using errcode = '22023';
  end if;
  subtotal := 0;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce(btrim(it->>'name'),'') = '' then raise exception 'Every item needs a name' using errcode = '22023'; end if;
    if (it->>'qty')::numeric <= 0 then raise exception 'Quantity must be more than 0' using errcode = '22023'; end if;
    if (it->>'gst_rate')::numeric not in (0,0.25,1.5,3,5,18,40) then raise exception 'GST rate % isn''t valid', it->>'gst_rate' using errcode = '22023'; end if;
    subtotal := subtotal + (it->>'price')::numeric * (it->>'qty')::numeric;
  end loop;
  discount := least(greatest(coalesce(p_discount,0),0), greatest(subtotal,0));
  total := round(subtotal - discount, 2);
  v_f := case when subtotal > 0 then total / subtotal else 1 end;
  select round(coalesce(sum((x->>'price')::numeric * (x->>'qty')::numeric * v_f * (x->>'gst_rate')::numeric / (100 + (x->>'gst_rate')::numeric)),0), 2)
    into gst_total from jsonb_array_elements(p_items) x;
  subtotal := round(subtotal, 2);
end $$;

-- Create a bill. Checks role, plan limits, links offer / order / quote,
-- and alerts the owner about big staff discounts.
create or replace function public.create_bill(
  p_store uuid, p_items jsonb, p_discount numeric default 0, p_mode text default 'Cash',
  p_customer_phone text default null, p_customer_name text default null,
  p_offer_code text default null, p_job uuid default null, p_quote uuid default null
) returns table(bill_id uuid, bill_no int)
language plpgsql security definer set search_path = public as $$
declare
  v_t record; v_cust uuid; v_no int; v_id uuid; v_offer uuid; v_adv numeric := 0;
  v_max int; v_count int; v_pct numeric; v_thr numeric; v_job jobs%rowtype; v_quote quotes%rowtype;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  perform public._require(p_mode in ('Cash','UPI','Card','Credit'), 'Unknown payment mode');
  select p.max_bills into v_max from stores s join plans p on p.id = s.plan_id where s.id = p_store;
  if coalesce(v_max,0) > 0 then
    select bills_month into v_count from public.store_usage(p_store);
    perform public._require(v_count < v_max, format('Monthly bill limit of %s reached on this plan. Upgrade to make more bills.', v_max));
  end if;
  select * into v_t from public._totals(p_items, p_discount);
  v_cust := public._customer_for(p_store, p_customer_phone, p_customer_name);
  perform public._require(p_mode <> 'Credit' or v_cust is not null, 'Credit bills need the customer''s mobile number');
  if nullif(btrim(coalesce(p_offer_code,'')),'') is not null then
    select id into v_offer from campaigns where store_id = p_store and code = upper(btrim(p_offer_code));
    perform public._require(v_offer is not null, 'No offer with this code');
  end if;
  if p_job is not null then
    select * into v_job from jobs where id = p_job and store_id = p_store for update;
    perform public._require(found and v_job.bill_id is null, 'This order is already billed');
    v_adv := v_job.advance;
    if v_cust is null then v_cust := v_job.customer_id; end if;
  end if;
  if p_quote is not null then
    select * into v_quote from quotes where id = p_quote and store_id = p_store for update;
    perform public._require(found and v_quote.status = 'Open', 'This quote is not open');
  end if;

  perform public._internal_on();
  update stores set bill_seq = bill_seq + 1 where id = p_store returning bill_seq into v_no;
  insert into bills(store_id, bill_no, customer_id, subtotal, discount, gst_total, total, advance, payment_mode,
                    offer_id, job_id, quote_id, created_by_name)
  values (p_store, v_no, v_cust, v_t.subtotal, v_t.discount, v_t.gst_total, v_t.total, least(v_adv, greatest(v_t.total,0)), p_mode,
          v_offer, p_job, p_quote, public._my_name(p_store))
  returning id into v_id;
  insert into bill_items(bill_id, store_id, name, price, qty, gst_rate, cost)
  select v_id, p_store, btrim(x->>'name'), (x->>'price')::numeric, (x->>'qty')::numeric, (x->>'gst_rate')::numeric, nullif(x->>'cost','')::numeric
  from jsonb_array_elements(p_items) x;

  if p_job is not null then
    update jobs set bill_id = v_id, status = 'Delivered', done_at = coalesce(done_at, now()) where id = p_job;
  end if;
  if p_quote is not null then
    update quotes set status = 'Billed', bill_id = v_id where id = p_quote;
  end if;

  v_thr := coalesce((select (settings->>'alert_discount_pct')::numeric from stores where id = p_store), 10);
  if v_t.discount > 0 and v_t.subtotal > 0 then
    v_pct := v_t.discount / v_t.subtotal * 100;
    if v_pct >= v_thr then
      perform public._alert(p_store, format('%s gave a %s discount (%s%%) on bill #%s.', public._my_name(p_store), public._rupees(v_t.discount), round(v_pct), v_no), v_id);
    end if;
  end if;
  return query select v_id, v_no;
end $$;

-- Edit a bill (owner/manager). Replaces its items and recalculates.
create or replace function public.edit_bill(
  p_bill uuid, p_items jsonb, p_discount numeric, p_mode text,
  p_customer_phone text default null, p_customer_name text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype; v_t record; v_cust uuid;
begin
  select * into v_b from bills where id = p_bill for update;
  perform public._require(found and public.can_manage(v_b.store_id), 'Only the owner or a manager can edit bills');
  perform public._require(v_b.cancelled_at is null, 'This bill is cancelled');
  perform public._require(p_mode in ('Cash','UPI','Card','Credit'), 'Unknown payment mode');
  select * into v_t from public._totals(p_items, p_discount);
  v_cust := coalesce(public._customer_for(v_b.store_id, p_customer_phone, p_customer_name), v_b.customer_id);
  perform public._require(p_mode <> 'Credit' or v_cust is not null, 'Credit bills need the customer''s mobile number');
  update bills set customer_id = v_cust, subtotal = v_t.subtotal, discount = v_t.discount, gst_total = v_t.gst_total, total = v_t.total,
                   payment_mode = p_mode, paid_at = case when p_mode = 'Credit' then paid_at end, paid_via = case when p_mode = 'Credit' then paid_via end,
                   edited_at = now(), edited_by_name = public._my_name(v_b.store_id)
  where id = p_bill;
  delete from bill_items where bill_id = p_bill;
  insert into bill_items(bill_id, store_id, name, price, qty, gst_rate, cost)
  select p_bill, v_b.store_id, btrim(x->>'name'), (x->>'price')::numeric, (x->>'qty')::numeric, (x->>'gst_rate')::numeric, nullif(x->>'cost','')::numeric
  from jsonb_array_elements(p_items) x;
  perform public._alert(v_b.store_id, format('%s edited bill #%s: total %s → %s.', public._my_name(v_b.store_id), v_b.bill_no, public._rupees(v_b.total), public._rupees(v_t.total)), p_bill);
end $$;

create or replace function public.cancel_bill(p_bill uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype;
begin
  select * into v_b from bills where id = p_bill for update;
  perform public._require(found and public.can_manage(v_b.store_id), 'Only the owner or a manager can cancel bills');
  perform public._require(v_b.cancelled_at is null, 'This bill is already cancelled');
  update bills set cancelled_at = now(), cancelled_by_name = public._my_name(v_b.store_id) where id = p_bill;
  perform public._internal_on();
  update jobs set bill_id = null, status = 'Ready', done_at = null where bill_id = p_bill;
  update quotes set bill_id = null, status = 'Open' where bill_id = p_bill;
  perform public._alert(v_b.store_id, format('%s cancelled bill #%s for %s.', public._my_name(v_b.store_id), v_b.bill_no, public._rupees(v_b.total)), p_bill);
end $$;

create or replace function public.mark_bill_paid(p_bill uuid, p_via text) returns void
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype;
begin
  select * into v_b from bills where id = p_bill for update;
  perform public._require(found and public.is_member(v_b.store_id), 'Not allowed');
  perform public._require(v_b.payment_mode = 'Credit' and v_b.paid_at is null and v_b.cancelled_at is null, 'This bill isn''t waiting for payment');
  perform public._require(p_via in ('Cash','UPI','Card'), 'Unknown payment mode');
  update bills set paid_at = now(), paid_via = p_via where id = p_bill;
end $$;

-- Quote with server-side totals.
create or replace function public.create_quote(
  p_store uuid, p_items jsonb, p_discount numeric, p_customer_phone text, p_customer_name text default null, p_valid_days int default 15
) returns table(quote_id uuid, quote_no int)
language plpgsql security definer set search_path = public as $$
declare v_t record; v_cust uuid; v_id uuid; v_no int;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  select * into v_t from public._totals(p_items, p_discount);
  v_cust := public._customer_for(p_store, p_customer_phone, p_customer_name);
  perform public._require(v_cust is not null, 'Add the customer''s mobile number to send a quote');
  insert into quotes(store_id, customer_id, items, discount, gst_total, total, valid_until)
  values (p_store, v_cust, p_items, v_t.discount, v_t.gst_total, v_t.total, public.store_today(p_store) + greatest(1, least(coalesce(p_valid_days,15), 90)))
  returning id, quotes.quote_no into v_id, v_no;
  return query select v_id, v_no;
end $$;

-- Delete a customer on request (owner/manager). Past bills stay for GST
-- records but lose the link; message texts are wiped.
create or replace function public.delete_customer(p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_c customers%rowtype;
begin
  select * into v_c from customers where id = p_customer;
  perform public._require(found and public.can_manage(v_c.store_id), 'Only the owner or a manager can delete customers');
  perform public._internal_on();
  update messages set body = null, customer_id = null where customer_id = p_customer;
  delete from customers where id = p_customer;
  perform public._alert(v_c.store_id, format('%s deleted customer %s.', public._my_name(v_c.store_id), v_c.name));
end $$;

-- Cash book
create or replace function public.cash_summary(p_store uuid, p_day date)
returns table(opening numeric, cash_sales numeric, credit_cash numeric, advances_cash numeric,
              expenses_cash numeric, owner_took numeric, expected numeric,
              total_sales numeric, upi numeric, card numeric, credit_given numeric,
              cost_of_goods numeric, items_without_cost numeric, running_expenses numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  return query
  with b as (select * from bills where store_id = p_store and cancelled_at is null and public.store_date(p_store, created_at) = p_day),
  s as (
    select
      coalesce((select d.opening from cash_days d where d.store_id = p_store and d.day = p_day),0) as op,
      coalesce((select sum(total - advance) from b where payment_mode = 'Cash'),0) as cs,
      coalesce((select sum(total - advance) from bills x where x.store_id = p_store and x.cancelled_at is null and x.payment_mode = 'Credit'
                 and x.paid_via = 'Cash' and public.store_date(p_store, x.paid_at) = p_day),0) as cc,
      coalesce((select sum(advance) from jobs j where j.store_id = p_store and j.advance_via = 'Cash' and public.store_date(p_store, j.created_at) = p_day),0) as ad,
      coalesce((select sum(amount) from expenses e where e.store_id = p_store and e.spent_on = p_day and e.paid_via = 'Cash' and e.category <> 'Owner took cash'),0) as ex,
      coalesce((select sum(amount) from expenses e where e.store_id = p_store and e.spent_on = p_day and e.paid_via = 'Cash' and e.category = 'Owner took cash'),0) as ot,
      coalesce((select sum(total) from b),0) as ts,
      coalesce((select sum(total) from b where payment_mode = 'UPI'),0) as up,
      coalesce((select sum(total) from b where payment_mode = 'Card'),0) as cd,
      coalesce((select sum(total) from b where payment_mode = 'Credit'),0) as cr,
      coalesce((select sum(i.cost * i.qty) from bill_items i join b on b.id = i.bill_id where i.cost is not null),0) as cg,
      coalesce((select sum(i.qty) from bill_items i join b on b.id = i.bill_id where i.cost is null),0) as nc,
      coalesce((select sum(amount) from expenses e where e.store_id = p_store and e.spent_on = p_day and e.category not in ('Owner took cash','Stock purchase')),0) as re
  )
  select op, cs, cc, ad, ex, ot, op + cs + cc + ad - ex - ot, ts, up, cd, cr, cg, nc, re from s;
end $$;

create or replace function public.set_opening_cash(p_store uuid, p_day date, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  perform public._require(p_day = public.store_today(p_store) or public.can_manage(p_store), 'Only today''s opening cash can be set');
  insert into cash_days(store_id, day, opening) values (p_store, p_day, greatest(p_amount,0))
  on conflict (store_id, day) do update set opening = excluded.opening where cash_days.closed_at is null;
end $$;

create or replace function public.close_day(p_store uuid, p_day date, p_counted numeric) returns numeric
language plpgsql security definer set search_path = public as $$
declare v_exp numeric; v_short numeric; v_thr numeric;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  perform public._require(p_day = public.store_today(p_store) or public.can_manage(p_store), 'Only today can be closed');
  perform public._require(not exists (select 1 from cash_days where store_id = p_store and day = p_day and closed_at is not null), 'This day is already closed');
  select expected into v_exp from public.cash_summary(p_store, p_day);
  insert into cash_days(store_id, day, opening, counted, expected, closed_at, closed_by_name)
  values (p_store, p_day, 0, p_counted, v_exp, now(), public._my_name(p_store))
  on conflict (store_id, day) do update set counted = excluded.counted, expected = excluded.expected, closed_at = now(), closed_by_name = excluded.closed_by_name;
  v_short := v_exp - p_counted;
  v_thr := coalesce((select (settings->>'alert_short')::numeric from stores where id = p_store), 100);
  if v_short >= v_thr then
    perform public._alert(p_store, format('%s closed %s with cash short by %s (expected %s, counted %s).',
      public._my_name(p_store), to_char(p_day,'DD Mon YYYY'), public._rupees(v_short), public._rupees(v_exp), public._rupees(p_counted)));
  end if;
  return v_exp;
end $$;

create or replace function public.reopen_day(p_store uuid, p_day date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can reopen a day');
  update cash_days set counted = null, expected = null, closed_at = null, closed_by_name = null where store_id = p_store and day = p_day;
end $$;

-- Plans
create or replace function public.request_plan(p_store uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(public.is_owner(p_store), 'Only the owner can change the plan');
  perform public._require(exists (select 1 from plans where id = p_plan and active), 'Unknown plan');
  perform public._internal_on();
  update stores set requested_plan_id = nullif(p_plan, plan_id), requested_at = now() where id = p_store;
end $$;

create or replace function public.admin_set_plan(p_store uuid, p_plan text, p_status text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(public.is_admin(), 'Admins only');
  perform public._internal_on();
  update stores set plan_id = coalesce(p_plan, plan_id), status = coalesce(p_status, status),
                    requested_plan_id = case when p_plan is not null then null else requested_plan_id end
  where id = p_store;
end $$;

-- =====================================================================
-- Permissions for the API roles
-- =====================================================================
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.create_store(text,text,text,text,text,text,text,text,text),
  public.store_usage(uuid), public.can_send(uuid,text),
  public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid),
  public.edit_bill(uuid,jsonb,numeric,text,text,text),
  public.cancel_bill(uuid), public.mark_bill_paid(uuid,text),
  public.create_quote(uuid,jsonb,numeric,text,text,int),
  public.delete_customer(uuid),
  public.cash_summary(uuid,date), public.set_opening_cash(uuid,date,numeric),
  public.close_day(uuid,date,numeric), public.reopen_day(uuid,date),
  public.request_plan(uuid,text), public.admin_set_plan(uuid,text,text),
  public.is_member(uuid), public.can_manage(uuid), public.is_owner(uuid), public.my_role(uuid), public.is_admin(),
  public.store_today(uuid), public.store_date(uuid,timestamptz)
to authenticated;
