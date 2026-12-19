-- =====================================================================
-- TillTalk batch 7: counter, owner and growth features
--   Counter : split payment, held bills and restaurant tables, sizes and
--             colours, loose items by weight, credit limits, returns and
--             credit notes, bill logo/address/terms
--   Owner   : wallet (advance) balance, gift vouchers, owner approval for
--             big discounts, customer feedback, sales insights
--   Growth  : expiry dates, memberships and packages, store referrals,
--             online catalogue, appointment booking, school fees,
--             plan fees paid by UPI
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. New columns
-- ---------------------------------------------------------------------
alter table public.products
  add column group_name text not null default '' check (length(group_name) <= 80),   -- "Cotton kurta"
  add column variant    text not null default '' check (length(variant) <= 40),      -- "M · Red"
  add column loose      boolean not null default false,                              -- sold by weight/length; price is per unit
  add column online     boolean not null default true;                               -- shown in the online catalogue

alter table public.bills drop constraint bills_payment_mode_check;
alter table public.bills add constraint bills_payment_mode_check check (payment_mode in ('Cash','UPI','Card','Credit','Split'));
alter table public.bills
  add column split        jsonb,                                    -- {"Cash":200,"UPI":300,"Card":0} when payment_mode = 'Split'
  add column wallet_used  numeric(12,2) not null default 0,         -- paid from the customer's wallet (part of advance)
  add column voucher_used numeric(12,2) not null default 0,         -- paid by gift voucher (part of advance)
  add column voucher_id   uuid,
  add column returned     numeric(12,2) not null default 0,         -- value of goods returned against this bill
  add column due_cut      numeric(12,2) not null default 0,         -- returns taken off an unpaid credit bill (part of advance)
  add column approval_id  uuid;

alter table public.customers
  add column credit_limit numeric(12,2) check (credit_limit is null or credit_limit >= 0),
  add column wallet       numeric(12,2) not null default 0,
  add column extra        jsonb not null default '{}'::jsonb;       -- school: {"student":"Asha","class":"5A","roll":"12"}

alter table public.stores
  add column return_seq  int not null default 0,
  add column slug        text,
  add column ref_code    text,
  add column referred_by uuid references public.stores(id) on delete set null,
  add column paid_until  date;
create unique index stores_slug_key on public.stores(slug) where slug is not null;
create unique index stores_ref_code_key on public.stores(ref_code) where ref_code is not null;

alter table public.purchase_items
  add column batch  text not null default '' check (length(batch) <= 30),
  add column expiry date;

alter table public.stock_moves drop constraint stock_moves_kind_check;
alter table public.stock_moves add constraint stock_moves_kind_check check (kind in ('sale','return','purchase','count','customer return'));

-- ---------------------------------------------------------------------
-- 2. New tables
-- ---------------------------------------------------------------------
create table public.wallet_moves (
  id          bigint generated always as identity primary key,
  store_id    uuid not null references public.stores(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  amount      numeric(12,2) not null,                -- + in, - out
  kind        text not null check (kind in ('add','use','refund','return','undo')),
  via         text check (via in ('Cash','UPI','Card')),
  bill_id     uuid references public.bills(id) on delete set null,
  note        text not null default '',
  by_name     text,
  created_at  timestamptz not null default now()
);
create index wallet_moves_cust_idx on public.wallet_moves(customer_id, created_at desc);
create index wallet_moves_store_idx on public.wallet_moves(store_id, created_at);

create table public.vouchers (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  code        text not null,
  amount      numeric(12,2) not null check (amount > 0),
  balance     numeric(12,2) not null check (balance >= 0),
  paid_via    text not null check (paid_via in ('Cash','UPI','Card','Free')),
  buyer_name  text not null default '',
  buyer_phone text not null default '',
  for_name    text not null default '',
  valid_until date,
  created_by_name text,
  cancelled_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (store_id, code)
);

create table public.returns (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  bill_id     uuid not null references public.bills(id) on delete cascade,
  return_no   int not null,
  customer_id uuid references public.customers(id) on delete set null,
  amount      numeric(12,2) not null check (amount >= 0),
  gst_total   numeric(12,2) not null default 0,
  refund_via  text not null check (refund_via in ('Cash','UPI','Wallet','Dues')),
  reason      text not null default '',
  created_by_name text,
  created_at  timestamptz not null default now()
);
create index returns_store_idx on public.returns(store_id, created_at);
create index returns_bill_idx on public.returns(bill_id);

create table public.return_items (
  id           bigint generated always as identity primary key,
  return_id    uuid not null references public.returns(id) on delete cascade,
  store_id     uuid not null references public.stores(id) on delete cascade,
  bill_item_id bigint not null references public.bill_items(id) on delete cascade,
  product_id   uuid references public.products(id) on delete set null,
  name         text not null,
  hsn          text not null default '',
  qty          numeric(10,3) not null check (qty > 0),
  amount       numeric(12,2) not null,
  gst_rate     numeric(5,2) not null
);
create index return_items_ret_idx on public.return_items(return_id);
create index return_items_bi_idx on public.return_items(bill_item_id);

create table public.discount_asks (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  asked_by      uuid not null default auth.uid(),
  asked_by_name text,
  amount        numeric(12,2) not null check (amount > 0),
  bill_value    numeric(12,2) not null check (bill_value > 0),
  note          text not null default '',
  status        text not null default 'waiting' check (status in ('waiting','yes','no','used')),
  decided_by_name text,
  decided_at    timestamptz,
  bill_id       uuid references public.bills(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index discount_asks_store_idx on public.discount_asks(store_id, created_at desc);

create table public.feedback (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  bill_id     uuid not null unique references public.bills(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  rating      smallint not null check (rating between 1 and 5),
  comment     text not null default '' check (length(comment) <= 500),
  created_at  timestamptz not null default now()
);
create index feedback_store_idx on public.feedback(store_id, created_at desc);

-- Held bills (kind 'hold') and restaurant tables (kind 'table'), shared by all phones of the store.
create table public.tabs (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  kind        text not null check (kind in ('hold','table')),
  label       text not null check (length(label) between 1 and 40),
  customer_phone text not null default '',
  customer_name  text not null default '',
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  kot_sent    jsonb not null default '{}'::jsonb,   -- {"<line key>": qty already sent to the kitchen}
  note        text not null default '' check (length(note) <= 200),
  guests      int,
  created_by_name text,
  updated_at  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index tabs_store_idx on public.tabs(store_id, kind);

create table public.packages (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 60),
  price        numeric(12,2) not null check (price >= 0),
  gst_rate     numeric(5,2) not null default 18 check (gst_rate in (0,0.25,1.5,3,5,18,40)),
  visits       int check (visits is null or visits between 1 and 1000),        -- e.g. 10 haircuts
  days         int check (days is null or days between 1 and 3660),            -- valid for
  discount_pct numeric(5,2) check (discount_pct is null or discount_pct between 0 and 100),  -- member discount on bills
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table public.customer_packages (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  customer_id  uuid not null references public.customers(id) on delete cascade,
  package_id   uuid references public.packages(id) on delete set null,
  name         text not null,
  visits_total int,
  visits_left  int,
  ends_on      date,
  discount_pct numeric(5,2),
  bill_id      uuid unique references public.bills(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index customer_packages_cust_idx on public.customer_packages(customer_id);

create table public.package_visits (
  id          bigint generated always as identity primary key,
  store_id    uuid not null references public.stores(id) on delete cascade,
  cp_id       uuid not null references public.customer_packages(id) on delete cascade,
  by_name     text,
  created_at  timestamptz not null default now()
);

create table public.appointments (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  name        text not null default '' check (length(name) <= 80),
  phone       text not null check (phone ~ '^[0-9]{10}$'),
  service     text not null default '' check (length(service) <= 80),
  starts_at   timestamptz not null,
  minutes     int not null default 30 check (minutes between 5 and 600),
  staff_name  text not null default '',
  note        text not null default '' check (length(note) <= 300),
  status      text not null default 'confirmed' check (status in ('requested','confirmed','done','cancelled','no-show')),
  source      text not null default 'counter' check (source in ('counter','online')),
  created_at  timestamptz not null default now()
);
create index appointments_store_idx on public.appointments(store_id, starts_at);

create table public.platform_settings (
  key   text primary key,
  value jsonb not null
);

create table public.plan_payments (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  plan_id     text not null references public.plans(id),
  months      int not null check (months in (1,12)),
  amount      numeric(12,2) not null check (amount > 0),
  utr         text not null check (utr ~ '^[0-9A-Za-z]{6,30}$'),
  status      text not null default 'submitted' check (status in ('submitted','confirmed','rejected')),
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create unique index plan_payments_utr_key on public.plan_payments(utr);

-- ---------------------------------------------------------------------
-- 3. Row security
-- ---------------------------------------------------------------------
alter table public.wallet_moves      enable row level security;
alter table public.vouchers          enable row level security;
alter table public.returns           enable row level security;
alter table public.return_items      enable row level security;
alter table public.discount_asks     enable row level security;
alter table public.feedback          enable row level security;
alter table public.tabs              enable row level security;
alter table public.packages          enable row level security;
alter table public.customer_packages enable row level security;
alter table public.package_visits    enable row level security;
alter table public.appointments      enable row level security;
alter table public.platform_settings enable row level security;
alter table public.plan_payments     enable row level security;

create policy wm_read  on public.wallet_moves      for select to authenticated using (public.is_member(store_id));
create policy vo_read  on public.vouchers          for select to authenticated using (public.is_member(store_id));
create policy rt_read  on public.returns           for select to authenticated using (public.is_member(store_id));
create policy ri_read  on public.return_items      for select to authenticated using (public.is_member(store_id));
create policy da_read  on public.discount_asks     for select to authenticated using (public.is_member(store_id));
create policy fb_read  on public.feedback          for select to authenticated using (public.is_member(store_id));
create policy tb_all   on public.tabs              for all    to authenticated using (public.is_member(store_id)) with check (public.is_member(store_id));
create policy pk_read  on public.packages          for select to authenticated using (public.is_member(store_id));
create policy pk_write on public.packages          for all    to authenticated using (public.can_manage(store_id)) with check (public.can_manage(store_id));
create policy cp_read  on public.customer_packages for select to authenticated using (public.is_member(store_id));
create policy pv_read  on public.package_visits    for select to authenticated using (public.is_member(store_id));
create policy ap_all   on public.appointments      for all    to authenticated using (public.is_member(store_id)) with check (public.is_member(store_id));
create policy ps_read  on public.platform_settings for select to authenticated using (true);
create policy ps_admin on public.platform_settings for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy pp_read  on public.plan_payments     for select to authenticated using (public.is_owner(store_id) or public.is_admin());

revoke all on public.wallet_moves, public.vouchers, public.returns, public.return_items, public.discount_asks, public.feedback,
  public.tabs, public.packages, public.customer_packages, public.package_visits, public.appointments,
  public.platform_settings, public.plan_payments from anon, authenticated;
grant select on public.wallet_moves, public.vouchers, public.returns, public.return_items, public.discount_asks, public.feedback,
  public.customer_packages, public.package_visits, public.platform_settings, public.plan_payments to authenticated;
grant select, insert, update, delete on public.tabs, public.packages, public.appointments to authenticated;
grant insert, update, delete on public.platform_settings to authenticated;
grant all on public.wallet_moves, public.vouchers, public.returns, public.return_items, public.discount_asks, public.feedback,
  public.tabs, public.packages, public.customer_packages, public.package_visits, public.appointments,
  public.platform_settings, public.plan_payments to service_role;

-- ---------------------------------------------------------------------
-- 4. Guards
-- ---------------------------------------------------------------------
-- Wallet balance and the school/extra fields: wallet only by the app.
create or replace function public._guard_customer_wallet() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public._is_internal() then new.wallet := 0; end if;
    if new.credit_limit is not null and not public.can_manage(new.store_id) and not public._is_internal() then new.credit_limit := null; end if;
    return new;
  end if;
  if public._is_internal() then return new; end if;
  if new.wallet is distinct from old.wallet then
    raise exception 'The wallet balance is changed by the app only' using errcode = '42501';
  end if;
  if new.credit_limit is distinct from old.credit_limit and not public.can_manage(new.store_id) then
    raise exception 'Only the owner or a manager can change a credit limit' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger customers_wallet_guard before insert or update on public.customers
  for each row execute function public._guard_customer_wallet();

-- Store fields only TillTalk sets, and new owner-only settings.
create or replace function public._guard_store_new_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._is_internal() or public.is_admin() then return new; end if;
  if new.return_seq is distinct from old.return_seq or new.slug is distinct from old.slug
     or new.ref_code is distinct from old.ref_code or new.referred_by is distinct from old.referred_by
     or new.paid_until is distinct from old.paid_until then
    raise exception 'Only TillTalk can change this' using errcode = '42501';
  end if;
  if not public.is_owner(new.id) and (
       (new.settings->'staff_max_disc_pct') is distinct from (old.settings->'staff_max_disc_pct')
    or (new.settings->'credit_limit') is distinct from (old.settings->'credit_limit')) then
    raise exception 'Only the store owner can change discount approval or credit limit settings' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger stores_new_fields before update on public.stores
  for each row execute function public._guard_store_new_fields();

-- New stores get a referral code.
create or replace function public._new_store_code() returns text
language plpgsql volatile set search_path = public as $$
declare v text; i int := 0;
begin
  loop
    v := 'TT' || upper(substr(md5(gen_random_uuid()::text), 1, 5));
    exit when length(v) = 7 and not exists (select 1 from stores where ref_code = v);
    i := i + 1; exit when i > 50;
  end loop;
  return v;
end $$;
create or replace function public._store_ref_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ref_code is null then new.ref_code := public._new_store_code(); end if;
  return new;
end $$;
create trigger stores_ref_code before insert on public.stores
  for each row execute function public._store_ref_code();
do $$ declare r record; begin
  perform set_config('tilltalk.internal', 'on', true);
  for r in select id from public.stores where ref_code is null loop
    update public.stores set ref_code = public._new_store_code() where id = r.id;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 5. Wallet
-- ---------------------------------------------------------------------
create or replace function public._wallet(p_store uuid, p_cust uuid, p_amount numeric, p_kind text, p_via text, p_bill uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_amount,0) = 0 then return; end if;
  perform public._internal_on();
  update customers set wallet = wallet + p_amount where id = p_cust and store_id = p_store;
  insert into wallet_moves(store_id, customer_id, amount, kind, via, bill_id, note, by_name)
  values (p_store, p_cust, p_amount, p_kind, p_via, p_bill, coalesce(p_note,''), public._my_name(p_store));
end $$;

-- Customer pays money in advance (or the shop keeps change as a balance).
create or replace function public.wallet_add(p_store uuid, p_customer uuid, p_amount numeric, p_via text, p_note text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  perform public._require(exists (select 1 from customers where id = p_customer and store_id = p_store), 'Unknown customer');
  perform public._require(p_amount > 0 and p_amount <= 1000000, 'Enter an amount');
  perform public._require(p_via in ('Cash','UPI','Card'), 'How was it paid?');
  perform public._wallet(p_store, p_customer, round(p_amount,2), 'add', p_via, null, p_note);
  select wallet into v from customers where id = p_customer;
  return v;
end $$;

-- Give wallet money back to the customer.
create or replace function public.wallet_refund(p_store uuid, p_customer uuid, p_amount numeric, p_via text) returns numeric
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can give wallet money back');
  perform public._require(p_via in ('Cash','UPI'), 'How was it given back?');
  select wallet into v from customers where id = p_customer and store_id = p_store for update;
  perform public._require(found, 'Unknown customer');
  perform public._require(p_amount > 0 and p_amount <= v, format('The wallet has only %s', public._rupees(v)));
  perform public._wallet(p_store, p_customer, -round(p_amount,2), 'refund', p_via, null, 'Given back');
  perform public._alert(p_store, format('%s gave back %s from %s''s wallet by %s.', public._my_name(p_store), public._rupees(p_amount),
    (select name from customers where id = p_customer), p_via));
  return v - p_amount;
end $$;

-- ---------------------------------------------------------------------
-- 6. Gift vouchers
-- ---------------------------------------------------------------------
create or replace function public.sell_voucher(p_store uuid, p_amount numeric, p_via text, p_buyer_name text default '',
  p_buyer_phone text default '', p_for_name text default '', p_valid_days int default 365) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text; i int := 0;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  perform public._require(p_amount > 0 and p_amount <= 200000, 'Enter the voucher amount');
  perform public._require(p_via in ('Cash','UPI','Card','Free'), 'How was it paid?');
  perform public._require(p_via <> 'Free' or public.can_manage(p_store), 'Only the owner or a manager can give free vouchers');
  loop
    v_code := 'GV' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
    exit when not exists (select 1 from vouchers where store_id = p_store and code = v_code)
      and not exists (select 1 from campaigns where store_id = p_store and code = v_code);
    i := i + 1; perform public._require(i < 50, 'Try again');
  end loop;
  insert into vouchers(store_id, code, amount, balance, paid_via, buyer_name, buyer_phone, for_name, valid_until, created_by_name)
  values (p_store, v_code, round(p_amount,2), round(p_amount,2), p_via, btrim(coalesce(p_buyer_name,'')), regexp_replace(coalesce(p_buyer_phone,''),'\D','','g'),
          btrim(coalesce(p_for_name,'')), case when coalesce(p_valid_days,0) > 0 then public.store_today(p_store) + least(p_valid_days, 3660) end,
          public._my_name(p_store));
  if p_via = 'Free' then
    perform public._alert(p_store, format('%s gave a free gift voucher of %s.', public._my_name(p_store), public._rupees(p_amount)));
  end if;
  return v_code;
end $$;

create or replace function public.check_voucher(p_store uuid, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v vouchers%rowtype;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  select * into v from vouchers where store_id = p_store and code = upper(btrim(p_code));
  if not found then return jsonb_build_object('ok', false, 'why', 'No gift voucher with this code'); end if;
  if v.cancelled_at is not null then return jsonb_build_object('ok', false, 'why', 'This voucher was cancelled'); end if;
  if v.valid_until is not null and v.valid_until < public.store_today(p_store) then return jsonb_build_object('ok', false, 'why', 'This voucher has expired'); end if;
  if v.balance <= 0 then return jsonb_build_object('ok', false, 'why', 'This voucher is fully used'); end if;
  return jsonb_build_object('ok', true, 'balance', v.balance, 'amount', v.amount, 'valid_until', v.valid_until, 'for', v.for_name);
end $$;

create or replace function public.cancel_voucher(p_voucher uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v vouchers%rowtype;
begin
  select * into v from vouchers where id = p_voucher for update;
  perform public._require(found and public.can_manage(v.store_id), 'Only the owner or a manager can cancel vouchers');
  perform public._require(v.cancelled_at is null, 'Already cancelled');
  perform public._require(v.balance = v.amount, 'This voucher has been used, so it can''t be cancelled');
  update vouchers set cancelled_at = now() where id = p_voucher;
  perform public._alert(v.store_id, format('%s cancelled gift voucher %s (%s).', public._my_name(v.store_id), v.code, public._rupees(v.amount)));
end $$;

-- ---------------------------------------------------------------------
-- 7. Owner approval for big discounts
-- ---------------------------------------------------------------------
create or replace function public.ask_discount(p_store uuid, p_amount numeric, p_bill_value numeric, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_n int;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  perform public._require(p_amount > 0 and p_bill_value > 0 and p_amount <= p_bill_value, 'Enter the discount and the bill value');
  select count(*) into v_n from discount_asks where store_id = p_store and asked_by = auth.uid() and created_at > now() - interval '1 hour';
  perform public._require(v_n < 20, 'Too many requests. Please wait a while.');
  insert into discount_asks(store_id, asked_by, asked_by_name, amount, bill_value, note)
  values (p_store, auth.uid(), public._my_name(p_store), round(p_amount,2), round(p_bill_value,2), left(btrim(coalesce(p_note,'')),200))
  returning id into v_id;
  insert into alerts(store_id, text) values (p_store,
    format('%s asks to give %s off a %s bill (%s%%). Open Alerts → Discount requests to say yes or no.',
      public._my_name(p_store), public._rupees(p_amount), public._rupees(p_bill_value), round(p_amount / p_bill_value * 100)));
  return v_id;
end $$;

create or replace function public.decide_discount(p_ask uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v discount_asks%rowtype;
begin
  select * into v from discount_asks where id = p_ask for update;
  perform public._require(found and public.can_manage(v.store_id), 'Only the owner or a manager can approve discounts');
  perform public._require(v.status = 'waiting', 'This request was already answered');
  update discount_asks set status = case when p_yes then 'yes' else 'no' end, decided_by_name = public._my_name(v.store_id), decided_at = now()
  where id = p_ask;
end $$;

-- ---------------------------------------------------------------------
-- 8. create_bill with split payment, wallet, gift voucher, credit limit
--    and discount approval
-- ---------------------------------------------------------------------
drop function public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid,int,text,timestamptz);
create or replace function public.create_bill(
  p_store uuid, p_items jsonb, p_discount numeric default 0, p_mode text default 'Cash',
  p_customer_phone text default null, p_customer_name text default null,
  p_offer_code text default null, p_job uuid default null, p_quote uuid default null,
  p_redeem int default 0, p_client_ref text default null, p_made_at timestamptz default null,
  p_split jsonb default null, p_wallet numeric default 0, p_voucher text default null,
  p_voucher_amt numeric default 0, p_approval uuid default null
) returns table(bill_id uuid, bill_no int)
language plpgsql security definer set search_path = public as $$
declare
  v_t record; v_t0 record; v_cust uuid; v_no int; v_id uuid; v_offer uuid; v_adv numeric := 0;
  v_max int; v_count int; v_pct numeric; v_thr numeric; v_job jobs%rowtype; v_quote quotes%rowtype;
  v_l record; v_code text; v_ref customers%rowtype; v_ref_disc numeric := 0; v_ref_pts int := 0;
  v_redeem int := greatest(coalesce(p_redeem,0),0); v_made_at timestamptz; v_red_val numeric := 0; v_earn int := 0; v_have int;
  v_wallet numeric := round(greatest(coalesce(p_wallet,0),0),2); v_vamt numeric := round(greatest(coalesce(p_voucher_amt,0),0),2);
  v_v vouchers%rowtype; v_split jsonb; v_due_now numeric; v_cap numeric; v_ask discount_asks%rowtype;
  v_limit numeric; v_owes numeric; v_cw numeric;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  -- A bill made offline may be sent twice (e.g. the reply was lost): return the first one.
  if p_client_ref is not null then
    perform public._require(p_client_ref ~ '^[A-Za-z0-9_-]{8,64}$', 'Bad offline reference');
    perform pg_advisory_xact_lock(hashtext(p_store::text || p_client_ref));
    return query select b.id, b.bill_no from bills b where b.store_id = p_store and b.client_ref = p_client_ref;
    if found then return; end if;
    if p_made_at between now() - interval '3 days' and now() + interval '5 minutes' then v_made_at := least(p_made_at, now()); end if;
  end if;
  perform public._require(p_mode in ('Cash','UPI','Card','Credit','Split'), 'Unknown payment mode');
  select p.max_bills into v_max from stores s join plans p on p.id = s.plan_id where s.id = p_store;
  if coalesce(v_max,0) > 0 then
    select bills_month into v_count from public.store_usage(p_store);
    perform public._require(v_count < v_max, format('Monthly bill limit of %s reached on this plan. Upgrade to make more bills.', v_max));
  end if;
  select * into v_t0 from public._totals(p_items, p_discount);
  v_cust := public._customer_for(p_store, p_customer_phone, p_customer_name);
  perform public._require(p_mode <> 'Credit' or v_cust is not null, 'Credit bills need the customer''s mobile number');
  select * into v_l from public._loyalty(p_store);

  -- Big discounts by staff may need the owner's yes
  if coalesce(p_discount,0) > 0 and v_t0.subtotal > 0 and not public.can_manage(p_store) then
    v_cap := (select (settings->>'staff_max_disc_pct')::numeric from stores where id = p_store);
    if v_cap is not null and least(p_discount, v_t0.subtotal) / v_t0.subtotal * 100 > v_cap + 0.001 then
      perform public._require(p_approval is not null, format('Discounts above %s%% need the owner''s yes. Tap “Ask owner”.', v_cap));
      select * into v_ask from discount_asks where id = p_approval and store_id = p_store for update;
      perform public._require(found and v_ask.status = 'yes' and v_ask.asked_by = auth.uid() and v_ask.created_at > now() - interval '6 hours',
        'The owner hasn''t approved this discount yet');
      perform public._require(p_discount <= v_ask.amount + 0.005, format('The owner approved up to %s off', public._rupees(v_ask.amount)));
    else
      p_approval := null;
    end if;
  else
    p_approval := null;
  end if;

  v_code := upper(btrim(coalesce(p_offer_code,'')));
  if v_code <> '' then
    select id into v_offer from campaigns where store_id = p_store and code = v_code;
    if v_offer is null then
      select * into v_ref from customers where store_id = p_store and ref_code = v_code;
      perform public._require(found, 'No offer or referral with this code');
      perform public._require(coalesce((select (settings->'referral'->>'on')::boolean from stores where id = p_store), false), 'Referral rewards are switched off in Settings');
      perform public._require(v_cust is not null, 'Add the new customer''s mobile number to use a referral code');
      perform public._require(v_cust <> v_ref.id, 'Customers can''t use their own referral code');
      perform public._require(not exists (select 1 from customers where id = v_cust and referred_by is not null)
                              and not exists (select 1 from bills where customer_id = v_cust and cancelled_at is null),
                              'Referral codes are for a new customer''s first bill');
      select greatest(coalesce((settings->'referral'->>'new_discount')::numeric,0),0),
             greatest(coalesce((settings->'referral'->>'referrer_points')::int,0),0)
        into v_ref_disc, v_ref_pts from stores where id = p_store;
    end if;
  end if;

  if v_redeem > 0 then
    perform public._require(v_l.on_, 'Loyalty points are switched off in Settings');
    perform public._require(v_cust is not null, 'Add the customer''s mobile number to use their points');
    select points into v_have from customers where id = v_cust for update;
    perform public._require(v_redeem <= v_have, format('The customer has only %s points', v_have));
    perform public._require(v_redeem >= v_l.min_redeem, format('At least %s points are needed to redeem', v_l.min_redeem));
    v_red_val := round(v_redeem * v_l.point_value, 2);
    perform public._require(v_red_val <= greatest(v_t0.subtotal - v_t0.discount - v_ref_disc, 0) + 0.005, 'That''s more points than this bill is worth');
  end if;
  select * into v_t from public._totals(p_items, coalesce(p_discount,0) + v_ref_disc + v_red_val);

  if p_job is not null then
    select * into v_job from jobs where id = p_job and store_id = p_store for update;
    perform public._require(found and v_job.bill_id is null, 'This order is already billed');
    v_adv := least(v_job.advance, greatest(v_t.total,0));
    if v_cust is null then v_cust := v_job.customer_id; end if;
  end if;
  if p_quote is not null then
    select * into v_quote from quotes where id = p_quote and store_id = p_store for update;
    perform public._require(found and v_quote.status = 'Open', 'This quote is not open');
    if v_cust is null then v_cust := v_quote.customer_id; end if;
  end if;

  -- Paid from the wallet or a gift voucher (both count as paid before)
  if v_wallet > 0 then
    perform public._require(v_cust is not null, 'Add the customer''s mobile number to use their wallet');
    select wallet into v_cw from customers where id = v_cust for update;
    perform public._require(v_wallet <= v_cw + 0.005, format('The wallet has only %s', public._rupees(v_cw)));
    perform public._require(v_wallet <= greatest(v_t.total - v_adv, 0) + 0.005, 'That''s more than the bill');
  end if;
  if coalesce(btrim(p_voucher),'') <> '' and v_vamt > 0 then
    select * into v_v from vouchers where store_id = p_store and code = upper(btrim(p_voucher)) for update;
    perform public._require(found and v_v.cancelled_at is null, 'No gift voucher with this code');
    perform public._require(v_v.valid_until is null or v_v.valid_until >= public.store_today(p_store), 'This voucher has expired');
    perform public._require(v_vamt <= v_v.balance + 0.005, format('The voucher has only %s left', public._rupees(v_v.balance)));
    perform public._require(v_vamt <= greatest(v_t.total - v_adv - v_wallet, 0) + 0.005, 'That''s more than the bill');
  else
    v_vamt := 0;
  end if;
  v_due_now := round(greatest(v_t.total - v_adv - v_wallet - v_vamt, 0), 2);

  -- Split payment: the parts must add up to what's due now
  if p_mode = 'Split' then
    perform public._require(p_split is not null and jsonb_typeof(p_split) = 'object', 'Enter how much was paid each way');
    v_split := jsonb_build_object(
      'Cash', round(greatest(coalesce((p_split->>'Cash')::numeric,0),0),2),
      'UPI',  round(greatest(coalesce((p_split->>'UPI')::numeric,0),0),2),
      'Card', round(greatest(coalesce((p_split->>'Card')::numeric,0),0),2));
    perform public._require(abs((v_split->>'Cash')::numeric + (v_split->>'UPI')::numeric + (v_split->>'Card')::numeric - v_due_now) < 0.01,
      format('The parts must add up to %s', public._rupees(v_due_now)));
  end if;

  -- Credit limit
  if p_mode = 'Credit' and v_cust is not null then
    select coalesce(c.credit_limit, (s.settings->>'credit_limit')::numeric) into v_limit
    from customers c join stores s on s.id = c.store_id where c.id = v_cust;
    if v_limit is not null then
      select coalesce(sum(total - advance),0) into v_owes from bills
      where customer_id = v_cust and payment_mode = 'Credit' and paid_at is null and cancelled_at is null;
      if v_owes + v_due_now > v_limit + 0.005 then
        perform public._require(public.can_manage(p_store),
          format('Credit limit is %s and they already owe %s. Ask the owner or a manager, or take payment now.', public._rupees(v_limit), public._rupees(v_owes)));
        perform public._alert(p_store, format('%s gave credit over the limit: %s now owes %s (limit %s).', public._my_name(p_store),
          (select name from customers where id = v_cust), public._rupees(v_owes + v_due_now), public._rupees(v_limit)));
      end if;
    end if;
  end if;

  if v_l.on_ and v_cust is not null then v_earn := floor(v_t.total / v_l.earn_per)::int; end if;

  perform public._internal_on();
  update stores set bill_seq = bill_seq + 1 where id = p_store returning bill_seq into v_no;
  insert into bills(store_id, bill_no, customer_id, subtotal, discount, gst_total, total, advance, payment_mode,
                    offer_id, job_id, quote_id, created_by_name, points_earned, points_used, referral_of, client_ref, created_at,
                    split, wallet_used, voucher_used, voucher_id, approval_id)
  values (p_store, v_no, v_cust, v_t.subtotal, v_t.discount, v_t.gst_total, v_t.total, v_adv + v_wallet + v_vamt, p_mode,
          v_offer, p_job, p_quote, public._my_name(p_store), v_earn, v_redeem, v_ref.id, p_client_ref, coalesce(v_made_at, now()),
          v_split, v_wallet, v_vamt, case when v_vamt > 0 then v_v.id end, p_approval)
  returning id into v_id;
  insert into bill_items(bill_id, store_id, name, price, qty, gst_rate, cost, product_id, hsn)
  select v_id, p_store, btrim(x->>'name'), (x->>'price')::numeric, (x->>'qty')::numeric, (x->>'gst_rate')::numeric, nullif(x->>'cost','')::numeric,
         case when coalesce(x->>'product_id','') ~ '^[0-9a-f-]{36}$' then (x->>'product_id')::uuid end,
         case when coalesce(x->>'hsn','') ~ '^[0-9]{4,8}$' then x->>'hsn' else '' end
  from jsonb_array_elements(p_items) x;

  if p_job is not null then
    update jobs set bill_id = v_id, status = 'Delivered', done_at = coalesce(done_at, now()) where id = p_job;
  end if;
  if p_quote is not null then
    update quotes set status = 'Billed', bill_id = v_id where id = p_quote;
  end if;
  if p_approval is not null then
    update discount_asks set status = 'used', bill_id = v_id where id = p_approval;
  end if;
  if v_wallet > 0 then perform public._wallet(p_store, v_cust, -v_wallet, 'use', null, v_id, format('Bill #%s', v_no)); end if;
  if v_vamt > 0 then update vouchers set balance = balance - v_vamt where id = v_v.id; end if;
  if v_redeem > 0 then perform public._points(p_store, v_cust, v_id, -v_redeem, 'redeem', format('%s off bill #%s', public._rupees(v_red_val), v_no)); end if;
  if v_earn > 0 then perform public._points(p_store, v_cust, v_id, v_earn, 'earn', format('Bill #%s', v_no)); end if;
  if v_ref.id is not null then
    update customers set referred_by = v_ref.id where id = v_cust;
    perform public._points(p_store, v_ref.id, v_id, v_ref_pts, 'referral',
      format('Referred %s', (select split_part(name,' ',1) from customers where id = v_cust)));
  end if;

  -- Alert on the discount staff typed in (not on points or referral rewards)
  v_thr := coalesce((select (settings->>'alert_discount_pct')::numeric from stores where id = p_store), 10);
  if coalesce(p_discount,0) > 0 and v_t.subtotal > 0 then
    v_pct := least(p_discount, v_t.subtotal) / v_t.subtotal * 100;
    if v_pct >= v_thr then
      perform public._alert(p_store, format('%s gave a %s discount (%s%%) on bill #%s%s.', public._my_name(p_store),
        public._rupees(least(p_discount, v_t.subtotal)), round(v_pct), v_no,
        case when p_approval is not null then format(', approved by %s', v_ask.decided_by_name) else '' end), v_id);
    end if;
  end if;
  return query select v_id, v_no;
end $$;
grant execute on function public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid,int,text,timestamptz,jsonb,numeric,text,numeric,uuid) to authenticated;
revoke execute on function public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid,int,text,timestamptz,jsonb,numeric,text,numeric,uuid) from anon, public;

-- edit_bill learns Split; bills with returns can't be edited.
drop function public.edit_bill(uuid,jsonb,numeric,text,text,text);
create or replace function public.edit_bill(
  p_bill uuid, p_items jsonb, p_discount numeric, p_mode text,
  p_customer_phone text default null, p_customer_name text default null, p_split jsonb default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype; v_t record; v_cust uuid; v_split jsonb; v_due numeric;
begin
  select * into v_b from bills where id = p_bill for update;
  perform public._require(found and public.can_manage(v_b.store_id), 'Only the owner or a manager can edit bills');
  perform public._require(v_b.cancelled_at is null, 'This bill is cancelled');
  perform public._require(v_b.returned = 0, 'Goods were returned against this bill, so it can''t be edited');
  perform public._require(p_mode in ('Cash','UPI','Card','Credit','Split'), 'Unknown payment mode');
  select * into v_t from public._totals(p_items, p_discount);
  perform public._require(v_t.total >= v_b.advance - 0.005, format('The total can''t be less than the %s already paid', public._rupees(v_b.advance)));
  v_cust := coalesce(public._customer_for(v_b.store_id, p_customer_phone, p_customer_name), v_b.customer_id);
  perform public._require(p_mode <> 'Credit' or v_cust is not null, 'Credit bills need the customer''s mobile number');
  perform public._require((v_b.wallet_used = 0 and v_b.points_used = 0) or v_cust = v_b.customer_id, 'This bill used the customer''s wallet or points, so the customer can''t be changed');
  if p_mode = 'Split' then
    v_due := round(v_t.total - v_b.advance, 2);
    perform public._require(p_split is not null and jsonb_typeof(p_split) = 'object', 'Enter how much was paid each way');
    v_split := jsonb_build_object(
      'Cash', round(greatest(coalesce((p_split->>'Cash')::numeric,0),0),2),
      'UPI',  round(greatest(coalesce((p_split->>'UPI')::numeric,0),0),2),
      'Card', round(greatest(coalesce((p_split->>'Card')::numeric,0),0),2));
    perform public._require(abs((v_split->>'Cash')::numeric + (v_split->>'UPI')::numeric + (v_split->>'Card')::numeric - v_due) < 0.01,
      format('The parts must add up to %s', public._rupees(v_due)));
  end if;
  update bills set customer_id = v_cust, subtotal = v_t.subtotal, discount = v_t.discount, gst_total = v_t.gst_total, total = v_t.total,
                   payment_mode = p_mode, split = v_split,
                   paid_at = case when p_mode = 'Credit' then paid_at end, paid_via = case when p_mode = 'Credit' then paid_via end,
                   upi_confirmed_at = case when (v_b.split->>'UPI') is distinct from (v_split->>'UPI') and p_mode = 'Split' then null else upi_confirmed_at end,
                   edited_at = now(), edited_by_name = public._my_name(v_b.store_id)
  where id = p_bill;
  delete from bill_items where bill_id = p_bill;
  insert into bill_items(bill_id, store_id, name, price, qty, gst_rate, cost, product_id, hsn)
  select p_bill, v_b.store_id, btrim(x->>'name'), (x->>'price')::numeric, (x->>'qty')::numeric, (x->>'gst_rate')::numeric, nullif(x->>'cost','')::numeric,
         case when coalesce(x->>'product_id','') ~ '^[0-9a-f-]{36}$' then (x->>'product_id')::uuid end,
         case when coalesce(x->>'hsn','') ~ '^[0-9]{4,8}$' then x->>'hsn' else '' end
  from jsonb_array_elements(p_items) x;
  perform public._alert(v_b.store_id, format('%s edited bill #%s: total %s → %s.', public._my_name(v_b.store_id), v_b.bill_no, public._rupees(v_b.total), public._rupees(v_t.total)), p_bill);
end $$;
grant execute on function public.edit_bill(uuid,jsonb,numeric,text,text,text,jsonb) to authenticated;
revoke execute on function public.edit_bill(uuid,jsonb,numeric,text,text,text,jsonb) from anon, public;

-- Cancelling: bills with returns can't be cancelled; wallet and voucher money goes back.
create or replace function public.cancel_bill(p_bill uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype;
begin
  select * into v_b from bills where id = p_bill for update;
  perform public._require(found and public.can_manage(v_b.store_id), 'Only the owner or a manager can cancel bills');
  perform public._require(v_b.cancelled_at is null, 'This bill is already cancelled');
  perform public._require(v_b.returned = 0, 'Goods were returned against this bill, so it can''t be cancelled. Return the rest instead.');
  update bills set cancelled_at = now(), cancelled_by_name = public._my_name(v_b.store_id) where id = p_bill;
  perform public._internal_on();
  update jobs set bill_id = null, status = 'Ready', done_at = null where bill_id = p_bill;
  update quotes set bill_id = null, status = 'Open' where bill_id = p_bill;
  update discount_asks set status = 'yes', bill_id = null where bill_id = p_bill;
  update customer_packages set bill_id = null, visits_left = 0, ends_on = least(coalesce(ends_on, public.store_today(v_b.store_id)), public.store_today(v_b.store_id) - 1) where bill_id = p_bill;
  if v_b.wallet_used > 0 then perform public._wallet(v_b.store_id, v_b.customer_id, v_b.wallet_used, 'undo', null, p_bill, format('Bill #%s cancelled', v_b.bill_no)); end if;
  if v_b.voucher_used > 0 then update vouchers set balance = balance + v_b.voucher_used where id = v_b.voucher_id; end if;
  perform public._alert(v_b.store_id, format('%s cancelled bill #%s for %s.', public._my_name(v_b.store_id), v_b.bill_no, public._rupees(v_b.total)), p_bill);
end $$;

-- UPI confirmation also for the UPI part of a split bill.
create or replace function public.confirm_upi(p_bill uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype;
begin
  select * into v_b from bills where id = p_bill for update;
  perform public._require(found and public.is_member(v_b.store_id), 'Not allowed');
  perform public._require(v_b.cancelled_at is null and (v_b.payment_mode = 'UPI' or (v_b.payment_mode = 'Split' and coalesce((v_b.split->>'UPI')::numeric,0) > 0)),
    'This isn''t a UPI bill');
  if v_b.upi_confirmed_at is null then
    perform public._internal_on();
    update bills set upi_confirmed_at = now(), upi_confirmed_by = public._my_name(v_b.store_id) where id = p_bill;
  end if;
end $$;

-- The public pay page: the UPI part of a split bill.
create or replace function public.pay_info(p_bill uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_b bills%rowtype; v_s stores%rowtype;
begin
  if p_bill is null or coalesce(p_token,'') !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into v_b from bills where id = p_bill and pay_token = p_token;
  if not found then return null; end if;
  select * into v_s from stores where id = v_b.store_id;
  if v_s.status not in ('trial','active') or coalesce(v_s.upi_id,'') = '' then return null; end if;
  return jsonb_build_object(
    'store', v_s.name, 'upi', v_s.upi_id, 'bill_no', v_b.bill_no,
    'amount', case when v_b.payment_mode = 'Split' then coalesce((v_b.split->>'UPI')::numeric,0) else greatest(v_b.total - v_b.advance, 0) end,
    'state', case when v_b.cancelled_at is not null then 'cancelled'
                  when v_b.paid_at is not null or (v_b.payment_mode in ('UPI','Split') and v_b.upi_confirmed_at is not null)
                       or v_b.payment_mode in ('Cash','Card') or (v_b.payment_mode = 'Split' and coalesce((v_b.split->>'UPI')::numeric,0) = 0)
                       or (v_b.payment_mode = 'Credit' and v_b.total - v_b.advance <= 0) then 'paid'
                  else 'due' end);
end $$;

-- ---------------------------------------------------------------------
-- 9. Returns and credit notes
-- p_lines: [{"item": <bill_items.id>, "qty": 1}]
-- p_via  : Cash / UPI (money given back), Wallet (kept as store credit),
--          Dues (taken off an unpaid credit bill)
-- ---------------------------------------------------------------------
create or replace function public.create_return(p_bill uuid, p_lines jsonb, p_via text, p_reason text default '') returns table(return_id uuid, return_no int, amount numeric)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_b bills%rowtype; v_id uuid; v_no int; v_f numeric; ln jsonb; v_i bill_items%rowtype; v_done numeric; v_q numeric;
  v_amt numeric := 0; v_gst numeric := 0; v_line numeric; v_due numeric; v_p products%rowtype; v_n int := 0;
begin
  select * into v_b from bills where id = p_bill for update;
  perform public._require(found and public.is_member(v_b.store_id), 'Not allowed');
  perform public._require(v_b.cancelled_at is null, 'This bill is cancelled');
  perform public._require(p_via in ('Cash','UPI','Wallet','Dues'), 'How is the money given back?');
  perform public._require(p_via <> 'Wallet' or v_b.customer_id is not null, 'Store credit needs the customer''s mobile number on the bill');
  perform public._require(p_via <> 'Dues' or (v_b.payment_mode = 'Credit' and v_b.paid_at is null), 'Only an unpaid credit bill can have its dues reduced');
  perform public._require(p_lines is not null and jsonb_typeof(p_lines) = 'array' and jsonb_array_length(p_lines) > 0, 'Pick what is being returned');
  perform public._require(public.store_date(v_b.store_id, v_b.created_at) >= public.store_today(v_b.store_id) - 365, 'Bills older than a year can''t take returns');
  v_f := case when v_b.subtotal > 0 then v_b.total / v_b.subtotal else 1 end;

  perform public._internal_on();
  update stores set return_seq = return_seq + 1 where id = v_b.store_id returning return_seq into v_no;
  insert into returns(store_id, bill_id, return_no, customer_id, amount, refund_via, reason, created_by_name)
  values (v_b.store_id, p_bill, v_no, v_b.customer_id, 0, p_via, left(btrim(coalesce(p_reason,'')),200), public._my_name(v_b.store_id))
  returning id into v_id;

  for ln in select * from jsonb_array_elements(p_lines) loop
    v_q := coalesce((ln->>'qty')::numeric, 0);
    continue when v_q <= 0;
    select * into v_i from bill_items where id = (ln->>'item')::bigint and bill_id = p_bill;
    perform public._require(found, 'That item isn''t on this bill');
    perform public._require(v_i.price > 0, 'Exchange or minus lines can''t be returned');
    select coalesce(sum(qty),0) into v_done from return_items where bill_item_id = v_i.id;
    perform public._require(v_q <= v_i.qty - v_done + 0.0005, format('Only %s of %s can still be returned', trim(trailing '.' from trim(trailing '0' from (v_i.qty - v_done)::text)), v_i.name));
    v_line := round(v_i.price * v_q * v_f, 2);
    v_amt := v_amt + v_line;
    v_gst := v_gst + v_line * v_i.gst_rate / (100 + v_i.gst_rate);
    insert into return_items(return_id, store_id, bill_item_id, product_id, name, hsn, qty, amount, gst_rate)
    values (v_id, v_b.store_id, v_i.id, v_i.product_id, v_i.name, v_i.hsn, v_q, v_line, v_i.gst_rate);
    v_n := v_n + 1;
    if v_i.product_id is not null then
      update products set stock = stock + v_q where id = v_i.product_id and stock is not null;
      if found then
        insert into stock_moves(store_id, product_id, qty, kind, bill_id, by_name)
        values (v_b.store_id, v_i.product_id, v_q, 'customer return', p_bill, public._my_name(v_b.store_id));
      end if;
    end if;
  end loop;
  perform public._require(v_n > 0, 'Pick what is being returned');
  -- never give back more than the bill was worth
  v_amt := least(v_amt, greatest(v_b.total - v_b.returned, 0));
  if p_via = 'Dues' then
    v_due := v_b.total - v_b.advance;
    perform public._require(v_amt <= v_due + 0.005, format('Only %s is still owed on this bill', public._rupees(v_due)));
    update bills set returned = returned + v_amt, due_cut = due_cut + v_amt, advance = advance + v_amt where id = p_bill;
  else
    update bills set returned = returned + v_amt where id = p_bill;
  end if;
  update returns set amount = v_amt, gst_total = round(v_gst, 2) where id = v_id;
  if p_via = 'Wallet' then
    perform public._wallet(v_b.store_id, v_b.customer_id, v_amt, 'return', null, p_bill, format('Return #%s on bill #%s', v_no, v_b.bill_no));
  end if;
  -- points earned on the returned part come back off
  if v_b.points_earned > 0 and v_b.customer_id is not null and v_b.total > 0 then
    v_q := floor(v_b.points_earned * v_amt / v_b.total);
    if v_q > 0 then perform public._points(v_b.store_id, v_b.customer_id, p_bill, -least(v_q::int, (select points from customers where id = v_b.customer_id)), 'undo', format('Return on bill #%s', v_b.bill_no)); end if;
  end if;
  perform public._alert(v_b.store_id, format('%s took back goods worth %s on bill #%s (%s).', public._my_name(v_b.store_id), public._rupees(v_amt), v_b.bill_no,
    case p_via when 'Wallet' then 'kept as store credit' when 'Dues' then 'taken off the dues' else 'money given back by ' || p_via end), p_bill);
  return query select v_id, v_no, v_amt;
end $$;

-- ---------------------------------------------------------------------
-- 10. Cash book with split parts, refunds, wallet money and vouchers
-- ---------------------------------------------------------------------
drop function public.cash_summary(uuid, date);
create or replace function public.cash_summary(p_store uuid, p_day date)
returns table(opening numeric, cash_sales numeric, credit_cash numeric, advances_cash numeric,
              expenses_cash numeric, owner_took numeric, expected numeric,
              total_sales numeric, upi numeric, card numeric, credit_given numeric,
              cost_of_goods numeric, items_without_cost numeric, running_expenses numeric,
              refunds_cash numeric, wallet_cash numeric, returns_total numeric, wallet_used numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  return query
  with b as (select * from bills where store_id = p_store and cancelled_at is null and public.store_date(p_store, created_at) = p_day),
  r as (select * from returns x where x.store_id = p_store and public.store_date(p_store, x.created_at) = p_day),
  w as (select * from wallet_moves m where m.store_id = p_store and public.store_date(p_store, m.created_at) = p_day),
  v as (select * from vouchers g where g.store_id = p_store and public.store_date(p_store, g.created_at) = p_day),
  s as (
    select
      coalesce((select d.opening from cash_days d where d.store_id = p_store and d.day = p_day),0) as op,
      coalesce((select sum(total - advance) from b where payment_mode = 'Cash'),0)
        + coalesce((select sum((split->>'Cash')::numeric) from b where payment_mode = 'Split'),0) as cs,
      coalesce((select sum(total - advance) from bills x where x.store_id = p_store and x.cancelled_at is null and x.payment_mode = 'Credit'
                 and x.paid_via = 'Cash' and public.store_date(p_store, x.paid_at) = p_day),0) as cc,
      coalesce((select sum(advance) from jobs j where j.store_id = p_store and j.advance_via = 'Cash' and public.store_date(p_store, j.created_at) = p_day),0) as ad,
      coalesce((select sum(amount) from expenses e where e.store_id = p_store and e.spent_on = p_day and e.paid_via = 'Cash' and e.category <> 'Owner took cash'),0) as ex,
      coalesce((select sum(amount) from expenses e where e.store_id = p_store and e.spent_on = p_day and e.paid_via = 'Cash' and e.category = 'Owner took cash'),0) as ot,
      coalesce((select sum(total) from b),0) as ts,
      coalesce((select sum(total - advance) from b where payment_mode = 'UPI'),0)
        + coalesce((select sum((split->>'UPI')::numeric) from b where payment_mode = 'Split'),0) as up,
      coalesce((select sum(total - advance) from b where payment_mode = 'Card'),0)
        + coalesce((select sum((split->>'Card')::numeric) from b where payment_mode = 'Split'),0) as cd,
      coalesce((select sum(total - advance) from b where payment_mode = 'Credit'),0) as cr,
      coalesce((select sum(i.cost * i.qty) from bill_items i join b on b.id = i.bill_id where i.cost is not null),0) as cg,
      coalesce((select sum(i.qty) from bill_items i join b on b.id = i.bill_id where i.cost is null),0) as nc,
      coalesce((select sum(amount) from expenses e where e.store_id = p_store and e.spent_on = p_day and e.category not in ('Owner took cash','Stock purchase')),0) as re,
      coalesce((select sum(amount) from r where refund_via = 'Cash'),0) as rc,
      coalesce((select sum(amount) from w where via = 'Cash'),0) + coalesce((select sum(amount) from v where paid_via = 'Cash'),0) as wc,
      coalesce((select sum(amount) from r),0) as rt,
      coalesce((select sum(wallet_used + voucher_used) from b),0) as wu
  )
  select op, cs, cc, ad, ex, ot, op + cs + cc + ad - ex - ot - rc + wc, ts, up, cd, cr, cg, nc, re, rc, wc, rt, wu from s;
end $$;
grant execute on function public.cash_summary(uuid,date) to authenticated;
revoke execute on function public.cash_summary(uuid,date) from anon, public;

-- ---------------------------------------------------------------------
-- 11. GST report: returns are credit notes (B2C netted by rate; B2B listed)
-- ---------------------------------------------------------------------
create or replace function public.gst_report(p_store uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can see GST reports');
  perform public._require(p_from <= p_to and p_to - p_from <= 400, 'Pick a period of up to a year');
  with b as (
    select bl.*, case when bl.subtotal > 0 then bl.total / bl.subtotal else 1 end f, c.gstin cgstin, c.name cname
    from bills bl left join customers c on c.id = bl.customer_id
    where bl.store_id = p_store and bl.cancelled_at is null
      and public.store_date(p_store, bl.created_at) between p_from and p_to
  ), sales as (
    select b.id bill_id, b.bill_no, b.created_at, b.cgstin, b.cname, i.name, i.hsn, i.qty, i.gst_rate rate,
           i.price * i.qty * b.f val
    from b join bill_items i on i.bill_id = b.id
  ), rets as (
    select rt.id ret_id, rt.return_no, rt.created_at, bl.bill_no, bl.created_at bill_at, c.gstin cgstin, c.name cname,
           ri.name, ri.hsn, ri.qty, ri.gst_rate rate, ri.amount val
    from returns rt join return_items ri on ri.return_id = rt.id join bills bl on bl.id = rt.bill_id
    left join customers c on c.id = bl.customer_id
    where rt.store_id = p_store and public.store_date(p_store, rt.created_at) between p_from and p_to
  ), l as (
    select bill_id, bill_no, created_at, cgstin, cname, name, hsn, qty, rate, val from sales
    union all
    select null, null, created_at, cgstin, cname, name, hsn, -qty, rate, -val from rets where coalesce(cgstin,'') = ''
  ), l2 as (select *, val * 100 / (100 + rate) taxable, val * rate / (100 + rate) tax from l)
  select jsonb_build_object(
    'bills', (select count(*) from b),
    'first_no', (select min(bill_no) from b), 'last_no', (select max(bill_no) from b),
    'cancelled', (select count(*) from bills where store_id = p_store and cancelled_at is not null
                    and public.store_date(p_store, created_at) between p_from and p_to),
    'value', (select round(coalesce(sum(val),0),2) from l2),
    'taxable', (select round(coalesce(sum(taxable),0),2) from l2),
    'tax', (select round(coalesce(sum(tax),0),2) from l2),
    'returns', (select jsonb_build_object('count', count(distinct ret_id), 'value', round(coalesce(sum(val),0),2)) from rets),
    'rates', coalesce((select jsonb_agg(x order by x->>'rate') from (
        select jsonb_build_object('rate', rate, 'value', round(sum(val),2), 'taxable', round(sum(taxable),2), 'tax', round(sum(tax),2),
               'b2c_taxable', round(coalesce(sum(taxable) filter (where cgstin = ''  or cgstin is null),0),2),
               'b2c_tax',     round(coalesce(sum(tax)     filter (where cgstin = ''  or cgstin is null),0),2)) x
        from l2 group by rate) t), '[]'::jsonb),
    'hsn', coalesce((select jsonb_agg(x order by x->>'hsn') from (
        select jsonb_build_object('hsn', hsn, 'rate', rate, 'qty', sum(qty), 'value', round(sum(val),2), 'taxable', round(sum(taxable),2), 'tax', round(sum(tax),2),
               'name', min(name)) x
        from l2 group by hsn, rate) t), '[]'::jsonb),
    'b2b', coalesce((select jsonb_agg(x order by (x->>'bill_no')::int) from (
        select jsonb_build_object('gstin', cgstin, 'name', cname, 'bill_no', bill_no, 'date', public.store_date(p_store, created_at),
               'rate', rate, 'value', round(sum(val),2), 'taxable', round(sum(taxable),2), 'tax', round(sum(tax),2),
               'invoice_value', (select total from bills where id = l2.bill_id)) x
        from l2 where cgstin <> '' group by bill_id, bill_no, created_at, cgstin, cname, rate) t), '[]'::jsonb),
    'cdnr', coalesce((select jsonb_agg(x order by (x->>'note_no')::int) from (
        select jsonb_build_object('gstin', cgstin, 'name', cname, 'note_no', return_no, 'date', public.store_date(p_store, created_at),
               'bill_no', bill_no, 'bill_date', public.store_date(p_store, bill_at), 'rate', rate,
               'value', round(sum(val),2), 'taxable', round(sum(val * 100 / (100 + rate)),2), 'tax', round(sum(val * rate / (100 + rate)),2)) x
        from rets where coalesce(cgstin,'') <> '' group by ret_id, return_no, created_at, bill_no, bill_at, cgstin, cname, rate) t), '[]'::jsonb),
    'purchases', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total),0), 'gst', coalesce(sum(gst_total),0))
                  from purchases where store_id = p_store and bought_on between p_from and p_to)
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 12. Purchases remember batch and expiry
-- ---------------------------------------------------------------------
create or replace function public.create_purchase(
  p_store uuid, p_items jsonb, p_supplier uuid default null, p_supplier_name text default null,
  p_supplier_phone text default null, p_invoice text default '', p_date date default null,
  p_paid boolean default true, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_sup uuid := p_supplier; v_id uuid; v_total numeric := 0; v_gst numeric := 0; it jsonb; v_pid uuid; v_phone text; v_exp date;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can record purchases');
  perform public._require(p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0, 'Add at least one item');
  if v_sup is not null then
    perform public._require(exists (select 1 from suppliers where id = v_sup and store_id = p_store), 'Unknown supplier');
  elsif nullif(btrim(coalesce(p_supplier_name,'')),'') is not null then
    select id into v_sup from suppliers where store_id = p_store and lower(name) = lower(btrim(p_supplier_name)) limit 1;
    if v_sup is null then
      v_phone := regexp_replace(coalesce(p_supplier_phone,''), '\D', '', 'g');
      insert into suppliers(store_id, name, phone) values (p_store, btrim(p_supplier_name), v_phone) returning id into v_sup;
    end if;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    perform public._require(coalesce(btrim(it->>'name'),'') <> '', 'Every item needs a name');
    perform public._require((it->>'qty')::numeric > 0, 'Quantity must be more than 0');
    perform public._require((it->>'cost')::numeric >= 0, 'Cost can''t be negative');
    perform public._require((it->>'gst_rate')::numeric in (0,0.25,1.5,3,5,18,40), 'GST rate isn''t valid');
    v_total := v_total + (it->>'qty')::numeric * (it->>'cost')::numeric;
    v_gst := v_gst + (it->>'qty')::numeric * (it->>'cost')::numeric * (it->>'gst_rate')::numeric / (100 + (it->>'gst_rate')::numeric);
  end loop;
  insert into purchases(store_id, supplier_id, invoice_no, bought_on, total, gst_total, paid_at, note, created_by_name)
  values (p_store, v_sup, btrim(coalesce(p_invoice,'')), coalesce(p_date, public.store_today(p_store)), round(v_total,2), round(v_gst,2),
          case when p_paid then now() end, btrim(coalesce(p_note,'')), public._my_name(p_store))
  returning id into v_id;
  perform public._internal_on();
  for it in select * from jsonb_array_elements(p_items) loop
    v_pid := case when coalesce(it->>'product_id','') ~ '^[0-9a-f-]{36}$' then (it->>'product_id')::uuid end;
    if v_pid is not null and not exists (select 1 from products where id = v_pid and store_id = p_store) then v_pid := null; end if;
    v_exp := case when coalesce(it->>'expiry','') ~ '^\d{4}-\d{2}-\d{2}$' then (it->>'expiry')::date end;
    insert into purchase_items(purchase_id, store_id, product_id, name, qty, cost, gst_rate, batch, expiry)
    values (v_id, p_store, v_pid, btrim(it->>'name'), (it->>'qty')::numeric, (it->>'cost')::numeric, (it->>'gst_rate')::numeric,
            left(btrim(coalesce(it->>'batch','')),30), v_exp);
    if v_pid is not null then
      update products set stock = coalesce(stock, 0) + (it->>'qty')::numeric, cost = (it->>'cost')::numeric where id = v_pid;
      insert into stock_moves(store_id, product_id, qty, kind, purchase_id, by_name)
      values (p_store, v_pid, (it->>'qty')::numeric, 'purchase', v_id, public._my_name(p_store));
    end if;
  end loop;
  return v_id;
end $$;

-- Goods expiring within p_days (or already expired) that are still in stock.
create or replace function public.expiring(p_store uuid, p_days int default 60) returns table(
  product_id uuid, name text, batch text, expiry date, bought numeric, in_stock numeric, supplier text, days_left int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  return query
  select distinct on (pi.product_id, pi.batch, pi.expiry) pi.product_id, coalesce(p.name, pi.name), pi.batch, pi.expiry, pi.qty, p.stock, s.name,
         (pi.expiry - public.store_today(p_store))::int
  from purchase_items pi join purchases pu on pu.id = pi.purchase_id
  left join products p on p.id = pi.product_id
  left join suppliers s on s.id = pu.supplier_id
  where pi.store_id = p_store and pi.expiry is not null
    and pi.expiry <= public.store_today(p_store) + least(greatest(p_days,1), 365)
    and pi.expiry >= public.store_today(p_store) - 90
    and (p.id is null or coalesce(p.stock, 1) > 0) and coalesce(p.active, true)
  order by pi.product_id, pi.batch, pi.expiry, pu.created_at desc;
end $$;

-- ---------------------------------------------------------------------
-- 13. Memberships and packages
-- ---------------------------------------------------------------------
-- Link a package to the bill that sold it (bill made with a line named "Package: <name>").
create or replace function public.give_package(p_bill uuid, p_package uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype; v_p packages%rowtype; v_id uuid;
begin
  select * into v_b from bills where id = p_bill;
  perform public._require(found and public.is_member(v_b.store_id), 'Not allowed');
  perform public._require(v_b.cancelled_at is null and v_b.customer_id is not null, 'The bill needs the customer''s mobile number');
  select * into v_p from packages where id = p_package and store_id = v_b.store_id and active;
  perform public._require(found, 'Unknown package');
  perform public._require(exists (select 1 from bill_items where bill_id = p_bill and name = 'Package: ' || v_p.name and price >= v_p.price - 0.005)
                          or public.can_manage(v_b.store_id), 'The bill doesn''t include this package');
  perform public._require(not exists (select 1 from customer_packages where bill_id = p_bill), 'This bill already gave a package');
  insert into customer_packages(store_id, customer_id, package_id, name, visits_total, visits_left, ends_on, discount_pct, bill_id)
  values (v_b.store_id, v_b.customer_id, v_p.id, v_p.name, v_p.visits, v_p.visits,
          case when v_p.days is not null then public.store_today(v_b.store_id) + v_p.days end, v_p.discount_pct, p_bill)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.use_package_visit(p_cp uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v customer_packages%rowtype;
begin
  select * into v from customer_packages where id = p_cp for update;
  perform public._require(found and public.is_member(v.store_id), 'Not allowed');
  perform public._require(v.ends_on is null or v.ends_on >= public.store_today(v.store_id), 'This package has ended');
  perform public._require(v.visits_left is not null and v.visits_left > 0, 'No visits left on this package');
  update customer_packages set visits_left = visits_left - 1 where id = p_cp;
  insert into package_visits(store_id, cp_id, by_name) values (v.store_id, p_cp, public._my_name(v.store_id));
  return v.visits_left - 1;
end $$;

-- ---------------------------------------------------------------------
-- 14. Feedback from customers (public page using the bill's secret)
-- ---------------------------------------------------------------------
create or replace function public.feedback_info(p_bill uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_b bills%rowtype; v_s stores%rowtype;
begin
  if p_bill is null or coalesce(p_token,'') !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into v_b from bills where id = p_bill and pay_token = p_token;
  if not found or v_b.cancelled_at is not null then return null; end if;
  select * into v_s from stores where id = v_b.store_id;
  if v_s.status not in ('trial','active') then return null; end if;
  return jsonb_build_object('store', v_s.name, 'bill_no', v_b.bill_no,
    'given', (select rating from feedback where bill_id = p_bill),
    'review_url', case when exists (select 1 from feedback where bill_id = p_bill and rating >= 4) then v_s.settings->>'review_url' end);
end $$;

create or replace function public.give_feedback(p_bill uuid, p_token text, p_rating int, p_comment text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype; v_s stores%rowtype;
begin
  if p_bill is null or coalesce(p_token,'') !~ '^[0-9a-f]{32}$' then raise exception 'Link not valid' using errcode = '22023'; end if;
  select * into v_b from bills where id = p_bill and pay_token = p_token;
  if not found or v_b.cancelled_at is not null then raise exception 'Link not valid' using errcode = '22023'; end if;
  perform public._require(p_rating between 1 and 5, 'Pick 1 to 5 stars');
  perform public._require(v_b.created_at > now() - interval '60 days', 'This feedback link has expired');
  perform public._require(not exists (select 1 from feedback where bill_id = p_bill), 'Thanks, we already have your feedback');
  select * into v_s from stores where id = v_b.store_id;
  insert into feedback(store_id, bill_id, customer_id, rating, comment)
  values (v_b.store_id, p_bill, v_b.customer_id, p_rating, left(btrim(coalesce(p_comment,'')), 500));
  if p_rating <= 3 then
    insert into alerts(store_id, text, bill_id) values (v_b.store_id,
      format('%s-star feedback on bill #%s%s%s', p_rating, v_b.bill_no,
        coalesce(' from ' || (select name from customers where id = v_b.customer_id), ''),
        case when btrim(coalesce(p_comment,'')) <> '' then ': “' || left(btrim(p_comment), 200) || '”' else '.' end), p_bill);
  end if;
  return jsonb_build_object('review_url', case when p_rating >= 4 then v_s.settings->>'review_url' end);
end $$;

-- ---------------------------------------------------------------------
-- 15. Sales insights and the day summary
-- ---------------------------------------------------------------------
create or replace function public.insights(p_store uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can see insights');
  perform public._require(p_from <= p_to and p_to - p_from <= 400, 'Pick a period of up to a year');
  with b as (
    select bl.*, public.store_date(p_store, bl.created_at) d,
           extract(hour from bl.created_at at time zone (select timezone from stores where id = p_store))::int h,
           case when bl.subtotal > 0 then bl.total / bl.subtotal else 1 end f
    from bills bl where bl.store_id = p_store and bl.cancelled_at is null
      and public.store_date(p_store, bl.created_at) between p_from and p_to
  ), i as (
    select it.name, it.product_id, it.qty, it.price * it.qty * b.f val, coalesce(it.cost,0) * it.qty cst, it.cost is not null has_cost
    from bill_items it join b on b.id = it.bill_id
  ), firsts as (
    select customer_id, min(created_at) first_at from bills where store_id = p_store and cancelled_at is null and customer_id is not null group by customer_id
  )
  select jsonb_build_object(
    'sales',    (select round(coalesce(sum(total),0),2) from b),
    'bills',    (select count(*) from b),
    'avg',      (select round(coalesce(avg(total),0),2) from b),
    'gst',      (select round(coalesce(sum(gst_total),0),2) from b),
    'discount', (select round(coalesce(sum(discount),0),2) from b),
    'items',    (select coalesce(sum(qty),0) from i),
    'profit',   (select round(coalesce(sum(val - cst) filter (where has_cost),0),2) from i),
    'costed_value', (select round(coalesce(sum(val) filter (where has_cost),0),2) from i),
    'returns',  (select round(coalesce(sum(amount),0),2) from returns where store_id = p_store and public.store_date(p_store, created_at) between p_from and p_to),
    'credit_given', (select round(coalesce(sum(total - advance),0),2) from b where payment_mode = 'Credit'),
    'credit_got', (select round(coalesce(sum(total - advance),0),2) from bills x where x.store_id = p_store and x.cancelled_at is null and x.payment_mode = 'Credit'
                     and public.store_date(p_store, x.paid_at) between p_from and p_to),
    'customers', (select count(distinct customer_id) from b where customer_id is not null),
    'new_customers', (select count(*) from firsts where public.store_date(p_store, first_at) between p_from and p_to),
    'walkins', (select count(*) from b where customer_id is null),
    'modes', coalesce((select jsonb_object_agg(payment_mode, s) from (select payment_mode, round(sum(total),2) s from b group by payment_mode) t), '{}'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('d', d, 'sales', s, 'bills', n) order by d) from (select d, round(sum(total),2) s, count(*) n from b group by d) t), '[]'::jsonb),
    'by_hour', coalesce((select jsonb_agg(jsonb_build_object('h', h, 'sales', s, 'bills', n) order by h) from (select h, round(sum(total),2) s, count(*) n from b group by h) t), '[]'::jsonb),
    'by_dow', coalesce((select jsonb_agg(jsonb_build_object('dow', dw, 'sales', s, 'bills', n) order by dw) from (select extract(isodow from d)::int dw, round(sum(total),2) s, count(*) n from b group by 1) t), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(x) from (select jsonb_build_object('name', name, 'qty', sum(qty), 'value', round(sum(val),2),
                       'profit', case when bool_and(has_cost) then round(sum(val - cst),2) end) x
                       from i where val > 0 group by name order by sum(val) desc limit 15) t), '[]'::jsonb),
    'top_customers', coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'bills', count(*), 'value', round(sum(b.total),2)) x
                       from b join customers c on c.id = b.customer_id group by c.id order by sum(b.total) desc limit 10) t), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(x) from (select jsonb_build_object('name', coalesce(created_by_name,'?'), 'bills', count(*), 'value', round(sum(total),2)) x
                       from b group by created_by_name order by sum(total) desc) t), '[]'::jsonb),
    'slow', coalesce((select jsonb_agg(x) from (select jsonb_build_object('name', p.name, 'stock', p.stock, 'value', round(p.stock * coalesce(p.cost, p.price),2)) x
                       from products p where p.store_id = p_store and p.active and p.stock > 0
                         and not exists (select 1 from i where i.product_id = p.id)
                       order by p.stock * coalesce(p.cost, p.price) desc limit 10) t), '[]'::jsonb),
    'lapsed', (select count(*) from (select c.id from customers c join bills x on x.customer_id = c.id and x.cancelled_at is null
                 where c.store_id = p_store group by c.id
                 having max(x.created_at) < now() - interval '60 days' and max(x.created_at) > now() - interval '365 days') t),
    'feedback', (select jsonb_build_object('count', count(*), 'avg', round(coalesce(avg(rating),0),1)) from feedback
                 where store_id = p_store and public.store_date(p_store, created_at) between p_from and p_to)
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 16. Store referrals, public pages (catalogue and booking)
-- ---------------------------------------------------------------------
create or replace function public.set_store_referrer(p_store uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare v_s stores%rowtype; v_r stores%rowtype;
begin
  perform public._require(public.is_owner(p_store), 'Only the owner can do this');
  select * into v_s from stores where id = p_store;
  perform public._require(v_s.referred_by is null, 'A referral is already saved');
  perform public._require(v_s.created_at > now() - interval '30 days', 'Referral codes can be added within 30 days of joining');
  select * into v_r from stores where ref_code = upper(btrim(p_code));
  perform public._require(found and v_r.id <> p_store, 'No shop with this code');
  perform public._internal_on();
  update stores set referred_by = v_r.id where id = p_store;
  return v_r.name;
end $$;

create or replace function public._slugify(p text) returns text language sql immutable as $$
  select trim(both '-' from left(regexp_replace(lower(coalesce(p,'')), '[^a-z0-9]+', '-', 'g'), 40))
$$;

create or replace function public.set_public_pages(p_store uuid, p_catalogue boolean, p_booking boolean) returns text
language plpgsql security definer set search_path = public as $$
declare v_slug text; v_base text; i int := 0;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can change this');
  select slug into v_slug from stores where id = p_store;
  if v_slug is null and (p_catalogue or p_booking) then
    select coalesce(nullif(public._slugify(name),''), 'shop') || '-' || coalesce(nullif(public._slugify(city),''), 'in') into v_base from stores where id = p_store;
    v_slug := v_base;
    while exists (select 1 from stores where slug = v_slug) loop
      i := i + 1; v_slug := v_base || '-' || i;
    end loop;
  end if;
  perform public._internal_on();
  update stores set slug = v_slug,
    settings = settings || jsonb_build_object('catalogue_on', coalesce(p_catalogue,false), 'booking_on', coalesce(p_booking,false))
  where id = p_store;
  return v_slug;
end $$;

-- Public: the shop's product list (only when the shop switched it on).
create or replace function public.catalogue(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s stores%rowtype;
begin
  select * into v_s from stores where slug = lower(btrim(p_slug));
  if not found or v_s.status not in ('trial','active') or not coalesce((v_s.settings->>'catalogue_on')::boolean, false) then return null; end if;
  return jsonb_build_object(
    'name', v_s.name, 'city', v_s.city, 'type', v_s.type,
    'phone', coalesce(nullif(v_s.whatsapp,''), v_s.phone),
    'logo', v_s.settings->>'logo', 'address', v_s.settings->>'address',
    'booking', coalesce((v_s.settings->>'booking_on')::boolean, false),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'unit', p.unit, 'loose', p.loose,
        'group', p.group_name, 'variant', p.variant, 'out', p.stock is not null and p.stock <= 0) order by p.group_name, p.name)
      from products p where p.store_id = v_s.id and p.active and p.online and p.price > 0), '[]'::jsonb));
end $$;

-- Public: what the booking page needs.
create or replace function public.booking_info(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s stores%rowtype;
begin
  select * into v_s from stores where slug = lower(btrim(p_slug));
  if not found or v_s.status not in ('trial','active') or not coalesce((v_s.settings->>'booking_on')::boolean, false) then return null; end if;
  return jsonb_build_object('name', v_s.name, 'city', v_s.city, 'logo', v_s.settings->>'logo',
    'services', coalesce(v_s.settings->'services', '[]'::jsonb),
    'open', coalesce(v_s.settings->>'open_at', '10:00'), 'close', coalesce(v_s.settings->>'close_at', '20:00'),
    'slot', coalesce((v_s.settings->>'slot_minutes')::int, 30), 'timezone', v_s.timezone,
    'taken', coalesce((select jsonb_agg(starts_at) from appointments a where a.store_id = v_s.id and a.status in ('requested','confirmed')
                        and a.starts_at between now() and now() + interval '30 days'), '[]'::jsonb));
end $$;

-- Public: ask for an appointment. The shop confirms it.
create or replace function public.book_slot(p_slug text, p_name text, p_phone text, p_service text, p_at timestamptz, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_s stores%rowtype; v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g'); v_n int; v_id uuid;
begin
  select * into v_s from stores where slug = lower(btrim(p_slug));
  if not found or v_s.status not in ('trial','active') or not coalesce((v_s.settings->>'booking_on')::boolean, false) then
    raise exception 'Online booking is not open for this shop' using errcode = '22023';
  end if;
  if length(v_phone) = 12 and left(v_phone,2) = '91' then v_phone := right(v_phone,10); end if;
  perform public._require(v_phone ~ '^[6-9][0-9]{9}$', 'Enter your 10-digit mobile number');
  perform public._require(length(btrim(coalesce(p_name,''))) between 1 and 80, 'Enter your name');
  perform public._require(p_at > now() + interval '15 minutes' and p_at < now() + interval '30 days', 'Pick a time in the next 30 days');
  select count(*) into v_n from appointments where store_id = v_s.id and phone = v_phone and source = 'online' and created_at > now() - interval '1 day';
  perform public._require(v_n < 3, 'You have already asked for appointments today. The shop will call you.');
  select count(*) into v_n from appointments where store_id = v_s.id and source = 'online' and created_at > now() - interval '1 day';
  perform public._require(v_n < 100, 'Too many requests today. Please call the shop.');
  perform public._require(not exists (select 1 from appointments where store_id = v_s.id and starts_at = p_at and status in ('requested','confirmed')),
    'That time was just taken. Please pick another.');
  insert into appointments(store_id, customer_id, name, phone, service, starts_at, note, status, source)
  values (v_s.id, (select id from customers where store_id = v_s.id and phone = v_phone), btrim(p_name), v_phone,
          left(btrim(coalesce(p_service,'')),80), p_at, left(btrim(coalesce(p_note,'')),300), 'requested', 'online')
  returning id into v_id;
  insert into alerts(store_id, text) values (v_s.id, format('New online booking: %s (%s) for %s on %s. Confirm it in Appointments.',
    btrim(p_name), v_phone, coalesce(nullif(btrim(p_service),''), 'a visit'), to_char(p_at at time zone v_s.timezone, 'DD Mon, HH12:MI AM')));
  return jsonb_build_object('ok', true, 'store', v_s.name);
end $$;

-- ---------------------------------------------------------------------
-- 17. Plan fees paid by UPI to TillTalk (admin confirms)
-- ---------------------------------------------------------------------
create or replace function public.submit_plan_payment(p_store uuid, p_plan text, p_months int, p_utr text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_amt numeric; v_id uuid;
begin
  perform public._require(public.is_owner(p_store), 'Only the owner can pay for the plan');
  perform public._require(p_months in (1,12), 'Pick monthly or yearly');
  select case when p_months = 12 then price * 10 else price end into v_amt from plans where id = p_plan and active;
  perform public._require(v_amt is not null and v_amt > 0, 'Unknown plan');
  perform public._require(btrim(coalesce(p_utr,'')) ~ '^[0-9A-Za-z]{6,30}$', 'Enter the UPI reference number (UTR) from your payment app');
  perform public._require(not exists (select 1 from plan_payments where utr = btrim(p_utr)), 'This UPI reference was already sent');
  insert into plan_payments(store_id, plan_id, months, amount, utr) values (p_store, p_plan, p_months, v_amt, btrim(p_utr)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.admin_decide_payment(p_payment uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v plan_payments%rowtype; v_today date;
begin
  perform public._require(public.is_admin(), 'Admins only');
  select * into v from plan_payments where id = p_payment for update;
  perform public._require(found and v.status = 'submitted', 'Already decided');
  update plan_payments set status = case when p_ok then 'confirmed' else 'rejected' end, decided_at = now() where id = p_payment;
  if p_ok then
    v_today := public.store_today(v.store_id);
    perform public._internal_on();
    update stores set plan_id = v.plan_id, status = 'active', requested_plan_id = null,
      paid_until = (greatest(coalesce(paid_until, v_today), v_today) + make_interval(months => v.months))::date
    where id = v.store_id;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 18. Grants
-- ---------------------------------------------------------------------
revoke execute on function public._guard_customer_wallet(), public._guard_store_new_fields(), public._store_ref_code(),
  public._new_store_code(), public._wallet(uuid,uuid,numeric,text,text,uuid,text) from public, anon, authenticated;
grant execute on function
  public.wallet_add(uuid,uuid,numeric,text,text), public.wallet_refund(uuid,uuid,numeric,text),
  public.sell_voucher(uuid,numeric,text,text,text,text,int), public.check_voucher(uuid,text), public.cancel_voucher(uuid),
  public.ask_discount(uuid,numeric,numeric,text), public.decide_discount(uuid,boolean),
  public.create_return(uuid,jsonb,text,text), public.expiring(uuid,int),
  public.give_package(uuid,uuid), public.use_package_visit(uuid),
  public.insights(uuid,date,date), public.set_store_referrer(uuid,text), public.set_public_pages(uuid,boolean,boolean),
  public.submit_plan_payment(uuid,text,int,text), public.admin_decide_payment(uuid,boolean)
  to authenticated;
revoke execute on function
  public.wallet_add(uuid,uuid,numeric,text,text), public.wallet_refund(uuid,uuid,numeric,text),
  public.sell_voucher(uuid,numeric,text,text,text,text,int), public.check_voucher(uuid,text), public.cancel_voucher(uuid),
  public.ask_discount(uuid,numeric,numeric,text), public.decide_discount(uuid,boolean),
  public.create_return(uuid,jsonb,text,text), public.expiring(uuid,int),
  public.give_package(uuid,uuid), public.use_package_visit(uuid),
  public.insights(uuid,date,date), public.set_store_referrer(uuid,text), public.set_public_pages(uuid,boolean,boolean),
  public.submit_plan_payment(uuid,text,int,text), public.admin_decide_payment(uuid,boolean)
  from anon, public;
grant execute on function public.feedback_info(uuid,text), public.give_feedback(uuid,text,int,text),
  public.catalogue(text), public.booking_info(text), public.book_slot(text,text,text,text,timestamptz,text) to anon, authenticated;
grant execute on function public._slugify(text) to authenticated;
