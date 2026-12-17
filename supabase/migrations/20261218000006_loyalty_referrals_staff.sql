-- =====================================================================
-- TillTalk: loyalty points, referral codes, review requests,
-- staff commission and attendance (quotes already exist in the database)
--
-- Store settings used (stores.settings, edited by owner/manager):
--   loyalty  : {"on":true, "earn_per":100, "point_value":1, "min_redeem":50}
--              1 point per ₹earn_per spent; 1 point = ₹point_value off
--   referral : {"on":true, "new_discount":100, "referrer_points":100}
--   review_url: the store's Google review link
-- =====================================================================

alter table public.customers
  add column points      int not null default 0,
  add column ref_code    text,
  add column referred_by uuid references public.customers(id) on delete set null;
create unique index customers_ref_code_key on public.customers(store_id, ref_code);

alter table public.bills
  add column points_earned int not null default 0,
  add column points_used   int not null default 0,
  add column referral_of   uuid references public.customers(id) on delete set null;

alter table public.members
  add column commission_pct numeric(5,2) not null default 0 check (commission_pct between 0 and 50);

alter table public.reminder_rules drop constraint reminder_rules_kind_check;
alter table public.reminder_rules add constraint reminder_rules_kind_check
  check (kind in ('thanks','winback','bday','due','repeat','eyetest','welcome','review'));

create table public.loyalty_moves (
  id          bigint generated always as identity primary key,
  store_id    uuid not null references public.stores(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  bill_id     uuid references public.bills(id) on delete set null,
  points      int not null,
  kind        text not null check (kind in ('earn','redeem','undo','referral','adjust')),
  note        text not null default '',
  by_name     text,
  created_at  timestamptz not null default now()
);
create index loyalty_moves_cust_idx on public.loyalty_moves(customer_id, created_at desc);

create table public.attendance (
  id       bigint generated always as identity primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id  uuid not null references auth.users(id) on delete cascade,
  name     text not null default '',
  day      date not null,
  in_at    timestamptz not null default now(),
  out_at   timestamptz
);
create index attendance_store_day_idx on public.attendance(store_id, day);

alter table public.loyalty_moves enable row level security;
alter table public.attendance    enable row level security;
create policy lm_read  on public.loyalty_moves for select to authenticated using (public.is_member(store_id));
create policy att_read on public.attendance for select to authenticated using (user_id = auth.uid() or public.can_manage(store_id));

-- ---------------------------------------------------------------------
-- Customers: referral codes, and points that only the server changes
-- ---------------------------------------------------------------------
create or replace function public._new_ref_code(p_store uuid, p_name text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare v_base text; v_code text; i int := 0;
begin
  v_base := upper(left(regexp_replace(coalesce(p_name,''), '[^A-Za-z]', '', 'g'), 4));
  if length(v_base) < 2 or v_base = 'CUST' then v_base := 'TT'; end if;
  loop
    v_code := v_base || lpad((floor(random() * (case when i < 20 then 1000 else 100000 end)))::int::text, case when i < 20 then 3 else 5 end, '0');
    exit when not exists (select 1 from customers where store_id = p_store and ref_code = v_code)
          and not exists (select 1 from campaigns where store_id = p_store and code = v_code);
    i := i + 1;
  end loop;
  return v_code;
end $$;

create or replace function public._customer_points_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public._is_internal() then new.points := 0; new.referred_by := null; end if;
    if new.ref_code is null or not public._is_internal() then new.ref_code := public._new_ref_code(new.store_id, new.name); end if;
    return new;
  end if;
  if public._is_internal() then return new; end if;
  if new.points is distinct from old.points or new.ref_code is distinct from old.ref_code or new.referred_by is distinct from old.referred_by then
    raise exception 'Points and referrals are changed by the app only' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger customers_points_guard before insert or update on public.customers
  for each row execute function public._customer_points_guard();

-- Give existing customers a referral code
do $$ declare r record; begin
  perform set_config('tilltalk.internal', 'on', true);
  for r in select id, store_id, name from public.customers where ref_code is null loop
    update public.customers set ref_code = public._new_ref_code(r.store_id, r.name) where id = r.id;
  end loop;
end $$;
alter table public.customers alter column ref_code set not null;

-- Settings helpers
create or replace function public._loyalty(p_store uuid, out on_ boolean, out earn_per numeric, out point_value numeric, out min_redeem int)
language sql stable security definer set search_path = public as $$
  select coalesce((settings->'loyalty'->>'on')::boolean, false),
         greatest(coalesce((settings->'loyalty'->>'earn_per')::numeric, 100), 1),
         greatest(coalesce((settings->'loyalty'->>'point_value')::numeric, 1), 0),
         greatest(coalesce((settings->'loyalty'->>'min_redeem')::int, 0), 0)
  from stores where id = p_store
$$;

create or replace function public._points(p_store uuid, p_customer uuid, p_bill uuid, p_points int, p_kind text, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_customer is null or p_points = 0 then return; end if;
  perform public._internal_on();
  update customers set points = greatest(points + p_points, 0) where id = p_customer;
  insert into loyalty_moves(store_id, customer_id, bill_id, points, kind, note, by_name)
  values (p_store, p_customer, p_bill, p_points, p_kind, coalesce(p_note,''), public._my_name(p_store));
end $$;

-- What a typed code means, before the bill is saved (for the bill screen).
create or replace function public.check_code(p_store uuid, p_code text, p_phone text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_code text := upper(btrim(coalesce(p_code,''))); v_c record; v_ref record; v_phone text; v_disc numeric;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  if v_code = '' then return null; end if;
  select name into v_c from campaigns where store_id = p_store and code = v_code;
  if found then return jsonb_build_object('kind', 'offer', 'name', v_c.name); end if;
  select id, name into v_ref from customers where store_id = p_store and ref_code = v_code;
  if not found then return jsonb_build_object('kind', 'none'); end if;
  if not coalesce((select (settings->'referral'->>'on')::boolean from stores where id = p_store), false) then
    return jsonb_build_object('kind', 'none', 'why', 'Referral rewards are switched off in Settings');
  end if;
  v_phone := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone,2) = '91' then v_phone := right(v_phone,10); end if;
  if exists (select 1 from customers c where c.store_id = p_store and c.phone = v_phone
             and (c.id = v_ref.id or c.referred_by is not null
                  or exists (select 1 from bills b where b.customer_id = c.id and b.cancelled_at is null))) then
    return jsonb_build_object('kind', 'referral', 'ok', false, 'from', split_part(v_ref.name,' ',1), 'why', 'Referral codes are for a new customer''s first bill');
  end if;
  v_disc := greatest(coalesce((select (settings->'referral'->>'new_discount')::numeric from stores where id = p_store), 0), 0);
  return jsonb_build_object('kind', 'referral', 'ok', true, 'from', split_part(v_ref.name,' ',1), 'discount', v_disc);
end $$;

-- ---------------------------------------------------------------------
-- Bills: redeem points, referral codes, earn points
-- ---------------------------------------------------------------------
drop function public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid);
create or replace function public.create_bill(
  p_store uuid, p_items jsonb, p_discount numeric default 0, p_mode text default 'Cash',
  p_customer_phone text default null, p_customer_name text default null,
  p_offer_code text default null, p_job uuid default null, p_quote uuid default null,
  p_redeem int default 0
) returns table(bill_id uuid, bill_no int)
language plpgsql security definer set search_path = public as $$
declare
  v_t record; v_t0 record; v_cust uuid; v_no int; v_id uuid; v_offer uuid; v_adv numeric := 0;
  v_max int; v_count int; v_pct numeric; v_thr numeric; v_job jobs%rowtype; v_quote quotes%rowtype;
  v_l record; v_code text; v_ref customers%rowtype; v_ref_disc numeric := 0; v_ref_pts int := 0;
  v_redeem int := greatest(coalesce(p_redeem,0),0); v_red_val numeric := 0; v_earn int := 0; v_have int;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  perform public._require(p_mode in ('Cash','UPI','Card','Credit'), 'Unknown payment mode');
  select p.max_bills into v_max from stores s join plans p on p.id = s.plan_id where s.id = p_store;
  if coalesce(v_max,0) > 0 then
    select bills_month into v_count from public.store_usage(p_store);
    perform public._require(v_count < v_max, format('Monthly bill limit of %s reached on this plan. Upgrade to make more bills.', v_max));
  end if;
  select * into v_t0 from public._totals(p_items, p_discount);
  v_cust := public._customer_for(p_store, p_customer_phone, p_customer_name);
  perform public._require(p_mode <> 'Credit' or v_cust is not null, 'Credit bills need the customer''s mobile number');
  select * into v_l from public._loyalty(p_store);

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
    v_adv := v_job.advance;
    if v_cust is null then v_cust := v_job.customer_id; end if;
  end if;
  if p_quote is not null then
    select * into v_quote from quotes where id = p_quote and store_id = p_store for update;
    perform public._require(found and v_quote.status = 'Open', 'This quote is not open');
    if v_cust is null then v_cust := v_quote.customer_id; end if;
  end if;
  if v_l.on_ and v_cust is not null then v_earn := floor(v_t.total / v_l.earn_per)::int; end if;

  perform public._internal_on();
  update stores set bill_seq = bill_seq + 1 where id = p_store returning bill_seq into v_no;
  insert into bills(store_id, bill_no, customer_id, subtotal, discount, gst_total, total, advance, payment_mode,
                    offer_id, job_id, quote_id, created_by_name, points_earned, points_used, referral_of)
  values (p_store, v_no, v_cust, v_t.subtotal, v_t.discount, v_t.gst_total, v_t.total, least(v_adv, greatest(v_t.total,0)), p_mode,
          v_offer, p_job, p_quote, public._my_name(p_store), v_earn, v_redeem, v_ref.id)
  returning id into v_id;
  insert into bill_items(bill_id, store_id, name, price, qty, gst_rate, cost, product_id)
  select v_id, p_store, btrim(x->>'name'), (x->>'price')::numeric, (x->>'qty')::numeric, (x->>'gst_rate')::numeric, nullif(x->>'cost','')::numeric,
         case when coalesce(x->>'product_id','') ~ '^[0-9a-f-]{36}$' then (x->>'product_id')::uuid end
  from jsonb_array_elements(p_items) x;

  if p_job is not null then
    update jobs set bill_id = v_id, status = 'Delivered', done_at = coalesce(done_at, now()) where id = p_job;
  end if;
  if p_quote is not null then
    update quotes set status = 'Billed', bill_id = v_id where id = p_quote;
  end if;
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
      perform public._alert(p_store, format('%s gave a %s discount (%s%%) on bill #%s.', public._my_name(p_store), public._rupees(least(p_discount, v_t.subtotal)), round(v_pct), v_no), v_id);
    end if;
  end if;
  return query select v_id, v_no;
end $$;

-- Cancelling a bill takes back points earned and returns points used.
create or replace function public._bill_cancel_points() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.points_earned > 0 then perform public._points(new.store_id, new.customer_id, new.id, -new.points_earned, 'undo', format('Bill #%s cancelled', new.bill_no)); end if;
  if new.points_used > 0 then perform public._points(new.store_id, new.customer_id, new.id, new.points_used, 'undo', format('Points back from cancelled bill #%s', new.bill_no)); end if;
  return new;
end $$;
create trigger bills_cancel_points after update of cancelled_at on public.bills
  for each row when (old.cancelled_at is null and new.cancelled_at is not null)
  execute function public._bill_cancel_points();

-- Editing a bill's total or customer re-works the points it earned.
create or replace function public._bill_edit_points() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_l record; v_new int := 0;
begin
  if new.cancelled_at is not null then return new; end if;
  select * into v_l from public._loyalty(new.store_id);
  if v_l.on_ and new.customer_id is not null then v_new := floor(new.total / v_l.earn_per)::int; end if;
  if v_new = old.points_earned and new.customer_id is not distinct from old.customer_id then return new; end if;
  if old.points_earned > 0 then perform public._points(new.store_id, old.customer_id, new.id, -old.points_earned, 'undo', format('Bill #%s edited', new.bill_no)); end if;
  if v_new > 0 then perform public._points(new.store_id, new.customer_id, new.id, v_new, 'earn', format('Bill #%s (edited)', new.bill_no)); end if;
  update bills set points_earned = v_new where id = new.id;
  return new;
end $$;
create trigger bills_edit_points after update of total, customer_id on public.bills
  for each row when (old.cancelled_at is null) execute function public._bill_edit_points();

-- Owner/manager correction of a customer's points
create or replace function public.adjust_points(p_customer uuid, p_points int, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_store uuid;
begin
  select store_id into v_store from customers where id = p_customer;
  perform public._require(v_store is not null and public.can_manage(v_store), 'Only the owner or a manager can change points');
  perform public._require(p_points <> 0 and abs(p_points) <= 1000000, 'Enter the points to add or take away');
  perform public._points(v_store, p_customer, null, p_points, 'adjust', left(coalesce(p_note,''), 120));
end $$;

-- ---------------------------------------------------------------------
-- Staff: attendance and the sales/commission report
-- ---------------------------------------------------------------------
create or replace function public.clock(p_store uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_day date; v_open attendance%rowtype;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  v_day := public.store_today(p_store);
  select * into v_open from attendance where store_id = p_store and user_id = auth.uid() and out_at is null order by in_at desc limit 1;
  if found then
    update attendance set out_at = now() where id = v_open.id;
    return jsonb_build_object('state', 'out', 'at', now());
  end if;
  insert into attendance(store_id, user_id, name, day) values (p_store, auth.uid(), public._my_name(p_store), v_day);
  return jsonb_build_object('state', 'in', 'at', now());
end $$;

create or replace function public.staff_report(p_store uuid, p_from date, p_to date)
returns table(user_id uuid, name text, role text, active boolean, commission_pct numeric, bills int, sales numeric, sales_ex_gst numeric,
              discounts numeric, cancelled int, commission numeric, days int, hours numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can see staff reports');
  perform public._require(p_from <= p_to and p_to - p_from <= 400, 'Pick a period of up to a year');
  return query
  with b as (
    select * from bills where store_id = p_store and public.store_date(p_store, created_at) between p_from and p_to
  ), a as (
    select at.user_id, count(distinct at.day)::int days,
           round(sum(extract(epoch from (coalesce(at.out_at, least(now(), at.in_at + interval '14 hours')) - at.in_at)) / 3600)::numeric, 1) hours
    from attendance at where at.store_id = p_store and at.day between p_from and p_to group by at.user_id
  )
  select m.user_id, m.name, m.role, m.active, m.commission_pct,
         coalesce(count(b.id) filter (where b.cancelled_at is null), 0)::int,
         round(coalesce(sum(b.total) filter (where b.cancelled_at is null), 0), 2),
         round(coalesce(sum(b.total - b.gst_total) filter (where b.cancelled_at is null), 0), 2),
         round(coalesce(sum(b.discount) filter (where b.cancelled_at is null), 0), 2),
         coalesce(count(b.id) filter (where b.cancelled_at is not null), 0)::int,
         round(coalesce(sum(b.total - b.gst_total) filter (where b.cancelled_at is null), 0) * m.commission_pct / 100, 2),
         coalesce(a.days, 0), coalesce(a.hours, 0)
  from members m
  left join b on b.created_by = m.user_id
  left join a on a.user_id = m.user_id
  where m.store_id = p_store
  group by m.user_id, m.name, m.role, m.active, m.commission_pct, a.days, a.hours
  order by 7 desc;
end $$;

-- Grants
revoke all on public.loyalty_moves, public.attendance from anon, authenticated;
grant select on public.loyalty_moves, public.attendance to authenticated;
grant all on public.loyalty_moves, public.attendance to service_role;
revoke execute on function public._new_ref_code(uuid,text), public._customer_points_guard(), public._loyalty(uuid),
  public._points(uuid,uuid,uuid,int,text,text), public._bill_cancel_points(), public._bill_edit_points() from public, anon, authenticated;
grant execute on function public.check_code(uuid,text,text), public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid,int),
  public.adjust_points(uuid,int,text), public.clock(uuid), public.staff_report(uuid,date,date) to authenticated;
revoke execute on function public.check_code(uuid,text,text), public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid,int),
  public.adjust_points(uuid,int,text), public.clock(uuid), public.staff_report(uuid,date,date) from anon, public;
