-- =====================================================================
-- TillTalk batch 8: paid add-ons, wholesale prices, serial numbers and
-- warranty, reorder list and purchase orders, customer's own page, home
-- delivery orders, staff salary book (labels and Excel product upload
-- need no database changes)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Paid add-ons
-- ---------------------------------------------------------------------
create table public.addons (
  id          text primary key,
  name        text not null,
  description text not null default '',
  price       numeric(10,2) not null default 0 check (price >= 0),   -- per month; 0 = free for everyone (not locked)
  sort        int not null default 0
);
-- Prices per month (yearly = 10 months). TillTalk can change them in the Admin console.
insert into public.addons(id, name, description, price, sort) values
  ('online',      'Online shop and booking', 'Your product page and online appointment booking', 199, 1),
  ('delivery',    'Home delivery orders',    'Phone and WhatsApp orders, delivery person, cash on delivery', 299, 2),
  ('tables',      'Restaurant tables',       'Tables, kitchen tickets (KOT) and table bills', 299, 3),
  ('school',      'School and coaching fees','Students by class and fee bills for a whole class', 399, 4),
  ('wholesale',   'Wholesale prices',        'A second price for wholesale customers', 149, 5),
  ('warranty',    'Serial numbers and warranty', 'IMEI/serial on bills, warranty lookup and reminders', 149, 6),
  ('photo_bills', 'Supplier bills from photos', 'Fill purchases from a photo of the supplier''s bill', 299, 7),
  ('backup',      'Excel backup and Tally',  'Full Excel backup and sales file for Tally', 99, 8),
  ('salary',      'Staff salary book',       'Salaries, advances and deductions from attendance', 149, 9);

alter table public.plans add column addons text[] not null default '{}';   -- add-ons included in the plan
update public.plans set addons = '{online,wholesale,warranty,backup,salary}' where id = 'growth';
update public.plans set addons = '{online,delivery,tables,school,wholesale,warranty,photo_bills,backup,salary}' where id = 'pro';

-- TillTalk can give a shop a discount on all add-ons, or its own price for one add-on.
alter table public.stores add column addon_discount_pct numeric(5,2) not null default 0 check (addon_discount_pct between 0 and 100);
create table public.store_addon_prices (
  store_id uuid not null references public.stores(id) on delete cascade,
  addon_id text not null references public.addons(id) on delete cascade,
  price    numeric(10,2) not null check (price >= 0),
  primary key (store_id, addon_id)
);

create table public.store_addons (
  store_id  uuid not null references public.stores(id) on delete cascade,
  addon_id  text not null references public.addons(id) on delete cascade,
  until     date,                                  -- null = no end (given by TillTalk)
  note      text not null default '',
  primary key (store_id, addon_id)
);

alter table public.plan_payments add column addon_id text references public.addons(id);

-- What this shop pays per month for an add-on, after its discount.
create or replace function public.addon_price(p_store uuid, p_addon text) returns numeric
language sql stable security definer set search_path = public as $$
  select round(coalesce((select x.price from store_addon_prices x where x.store_id = p_store and x.addon_id = p_addon), a.price)
               * (1 - coalesce((select s.addon_discount_pct from stores s where s.id = p_store), 0) / 100), 0)
  from addons a where a.id = p_addon
$$;

-- Can this store use the add-on? Free ones (price 0 for this shop) are open.
create or replace function public.has_addon(p_store uuid, p_addon text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.addon_price(p_store, p_addon) = 0, true)
      or exists (select 1 from stores s join plans p on p.id = s.plan_id where s.id = p_store and p_addon = any(p.addons))
      or exists (select 1 from store_addons x where x.store_id = p_store and x.addon_id = p_addon
                   and (x.until is null or x.until >= public.store_today(p_store)))
$$;

alter table public.store_addon_prices enable row level security;
create policy sap_read  on public.store_addon_prices for select to authenticated using (public.is_member(store_id) or public.is_admin());
create policy sap_admin on public.store_addon_prices for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.store_addon_prices from anon, authenticated;
grant select, insert, update, delete on public.store_addon_prices to authenticated;
grant all on public.store_addon_prices to service_role;

-- Shops already using TillTalk get every add-on free for 30 days, so nothing switches off suddenly.
insert into public.store_addons(store_id, addon_id, until, note)
select s.id, a.id, current_date + 30, 'Free for 30 days at launch' from public.stores s cross join public.addons a;

-- New shops also get every add-on free for their first 30 days.
create or replace function public._store_addon_trial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into store_addons(store_id, addon_id, until, note)
  select new.id, a.id, current_date + 30, 'Free for the first 30 days' from addons a on conflict do nothing;
  return new;
end $$;
create trigger stores_addon_trial after insert on public.stores for each row execute function public._store_addon_trial();
revoke execute on function public._store_addon_trial() from public, anon, authenticated;

alter table public.addons       enable row level security;
alter table public.store_addons enable row level security;
create policy ad_read  on public.addons for select to authenticated using (true);
create policy ad_admin on public.addons for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy sa_read  on public.store_addons for select to authenticated using (public.is_member(store_id) or public.is_admin());
create policy sa_admin on public.store_addons for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.addons, public.store_addons from anon, authenticated;
grant select, insert, update, delete on public.addons, public.store_addons to authenticated;
grant all on public.addons, public.store_addons to service_role;

create or replace function public.submit_addon_payment(p_store uuid, p_addon text, p_months int, p_utr text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_amt numeric; v_id uuid;
begin
  perform public._require(public.is_owner(p_store), 'Only the owner can pay for add-ons');
  perform public._require(p_months in (1,12), 'Pick monthly or yearly');
  v_amt := public.addon_price(p_store, p_addon) * case when p_months = 12 then 10 else 1 end;
  perform public._require(v_amt is not null and v_amt > 0, 'This add-on is free');
  perform public._require(btrim(coalesce(p_utr,'')) ~ '^[0-9A-Za-z]{6,30}$', 'Enter the UPI reference number (UTR) from your payment app');
  perform public._require(not exists (select 1 from plan_payments where utr = btrim(p_utr)), 'This UPI reference was already sent');
  insert into plan_payments(store_id, plan_id, months, amount, utr, addon_id)
  values (p_store, (select plan_id from stores where id = p_store), p_months, v_amt, btrim(p_utr), p_addon) returning id into v_id;
  return v_id;
end $$;

-- Confirming a payment: an add-on payment extends that add-on, a plan payment the plan.
create or replace function public.admin_decide_payment(p_payment uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v plan_payments%rowtype; v_today date;
begin
  perform public._require(public.is_admin(), 'Admins only');
  select * into v from plan_payments where id = p_payment for update;
  perform public._require(found and v.status = 'submitted', 'Already decided');
  update plan_payments set status = case when p_ok then 'confirmed' else 'rejected' end, decided_at = now() where id = p_payment;
  if not p_ok then return; end if;
  v_today := public.store_today(v.store_id);
  if v.addon_id is not null then
    insert into store_addons(store_id, addon_id, until) values (v.store_id, v.addon_id, (v_today + make_interval(months => v.months))::date)
    on conflict (store_id, addon_id) do update set until = case when store_addons.until is null then null
      else (greatest(store_addons.until, v_today) + make_interval(months => v.months))::date end;
  else
    perform public._internal_on();
    update stores set plan_id = v.plan_id, status = 'active', requested_plan_id = null,
      paid_until = (greatest(coalesce(paid_until, v_today), v_today) + make_interval(months => v.months))::date
    where id = v.store_id;
  end if;
end $$;

-- Restaurant tables need the add-on (held bills don't).
drop policy tb_all on public.tabs;
create policy tb_all on public.tabs for all to authenticated using (public.is_member(store_id))
  with check (public.is_member(store_id) and (kind = 'hold' or public.has_addon(store_id, 'tables')));

-- ---------------------------------------------------------------------
-- 2. New columns
-- ---------------------------------------------------------------------
alter table public.products
  add column wholesale_price numeric(12,2) check (wholesale_price is null or wholesale_price >= 0),
  add column warranty_months int check (warranty_months is null or warranty_months between 1 and 120),
  add column track_serial    boolean not null default false,
  add column supplier_id     uuid references public.suppliers(id) on delete set null,
  add column reorder_qty     numeric(12,3) check (reorder_qty is null or reorder_qty > 0);

alter table public.customers
  add column price_list   text not null default 'retail' check (price_list in ('retail','wholesale')),
  add column address      text not null default '' check (length(address) <= 300),
  add column access_token text not null default replace(gen_random_uuid()::text, '-', '');

alter table public.bill_items
  add column serial          text not null default '' check (length(serial) <= 60),
  add column warranty_months int;
create index bill_items_serial_idx on public.bill_items(store_id, serial) where serial <> '';

alter table public.stores
  add column po_seq       int not null default 0,
  add column delivery_seq int not null default 0;

create or replace function public._guard_store_seq2() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._is_internal() or public.is_admin() then return new; end if;
  if new.po_seq is distinct from old.po_seq or new.delivery_seq is distinct from old.delivery_seq or new.addon_discount_pct is distinct from old.addon_discount_pct then
    raise exception 'Only TillTalk can change this' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger stores_seq2_guard before update on public.stores for each row execute function public._guard_store_seq2();

-- Only managers set a customer's price list.
create or replace function public._guard_price_list() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._is_internal() or public.can_manage(new.store_id) then return new; end if;
  if tg_op = 'INSERT' then new.price_list := 'retail'; return new; end if;
  if new.price_list is distinct from old.price_list then
    raise exception 'Only the owner or a manager can make someone a wholesale customer' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger customers_price_list_guard before insert or update on public.customers for each row execute function public._guard_price_list();

-- ---------------------------------------------------------------------
-- 3. Bills keep serial numbers and warranty
-- ---------------------------------------------------------------------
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
  insert into bill_items(bill_id, store_id, name, price, qty, gst_rate, cost, product_id, hsn, serial, warranty_months)
  select v_id, p_store, btrim(x->>'name'), (x->>'price')::numeric, (x->>'qty')::numeric, (x->>'gst_rate')::numeric, nullif(x->>'cost','')::numeric,
         case when coalesce(x->>'product_id','') ~ '^[0-9a-f-]{36}$' then (x->>'product_id')::uuid end,
         case when coalesce(x->>'hsn','') ~ '^[0-9]{4,8}$' then x->>'hsn' else '' end,
         left(btrim(coalesce(x->>'serial','')), 60),
         case when coalesce(x->>'warranty_months','') ~ '^[0-9]{1,3}$' and (x->>'warranty_months')::int between 1 and 120 then (x->>'warranty_months')::int end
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
  insert into bill_items(bill_id, store_id, name, price, qty, gst_rate, cost, product_id, hsn, serial, warranty_months)
  select p_bill, v_b.store_id, btrim(x->>'name'), (x->>'price')::numeric, (x->>'qty')::numeric, (x->>'gst_rate')::numeric, nullif(x->>'cost','')::numeric,
         case when coalesce(x->>'product_id','') ~ '^[0-9a-f-]{36}$' then (x->>'product_id')::uuid end,
         case when coalesce(x->>'hsn','') ~ '^[0-9]{4,8}$' then x->>'hsn' else '' end,
         left(btrim(coalesce(x->>'serial','')), 60),
         case when coalesce(x->>'warranty_months','') ~ '^[0-9]{1,3}$' and (x->>'warranty_months')::int between 1 and 120 then (x->>'warranty_months')::int end
  from jsonb_array_elements(p_items) x;
  perform public._alert(v_b.store_id, format('%s edited bill #%s: total %s → %s.', public._my_name(v_b.store_id), v_b.bill_no, public._rupees(v_b.total), public._rupees(v_t.total)), p_bill);
end $$;

-- Below-list-price alert: wholesale customers are checked against the wholesale price.
create or replace function public._bill_price_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype; v_hidden numeric; v_thr numeric; v_gold boolean; v_base numeric; v_who text; v_ws boolean;
begin
  select * into v_b from bills where id = new.id;
  if not found or v_b.cancelled_at is not null then return null; end if;
  select coalesce((settings->>'alert_discount_pct')::numeric, 10), 'gold' = any(packs)
    into v_thr, v_gold from stores where id = v_b.store_id;
  v_ws := coalesce((select price_list = 'wholesale' from customers where id = v_b.customer_id), false);
  select coalesce(sum(case
           when i.price < 0 and not (v_gold and i.name like 'Old gold exchange%') then -i.price * i.qty
           when i.product_id is not null and i.price >= 0
                and (case when v_ws then coalesce(p.wholesale_price, p.price) else p.price end) > i.price
             then ((case when v_ws then coalesce(p.wholesale_price, p.price) else p.price end) - i.price) * i.qty
           else 0 end), 0)
    into v_hidden
    from bill_items i left join products p on p.id = i.product_id
   where i.bill_id = v_b.id;
  if v_hidden <= 0 then return null; end if;
  v_base := v_b.total + v_b.discount + v_hidden;
  if v_base > 0 and (v_b.discount + v_hidden) / v_base * 100 >= v_thr then
    v_who := coalesce(case when tg_op = 'UPDATE' then v_b.edited_by_name end, v_b.created_by_name, 'Someone');
    insert into alerts(store_id, text, bill_id)
    select v_b.store_id, format('%s billed %s below list prices on bill #%s (lower prices or minus lines).', v_who, public._rupees(v_hidden), v_b.bill_no), v_b.id
     where not exists (select 1 from alerts a where a.bill_id = v_b.id and a.text like '%below list prices%')
       and public.my_role(v_b.store_id) is distinct from 'owner';
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------
-- 4. Purchase orders to suppliers
-- ---------------------------------------------------------------------
create table public.purchase_orders (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  po_no       int not null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  items       jsonb not null check (jsonb_typeof(items) = 'array'),   -- [{product_id,name,qty,cost}]
  status      text not null default 'open' check (status in ('open','received','cancelled')),
  note        text not null default '' check (length(note) <= 300),
  purchase_id uuid references public.purchases(id) on delete set null,
  created_by_name text,
  created_at  timestamptz not null default now()
);
create index purchase_orders_store_idx on public.purchase_orders(store_id, created_at desc);
alter table public.purchase_orders enable row level security;
create policy po_read on public.purchase_orders for select to authenticated using (public.is_member(store_id));
create policy po_update on public.purchase_orders for update to authenticated using (public.can_manage(store_id)) with check (public.can_manage(store_id));
revoke all on public.purchase_orders from anon, authenticated;
grant select, update on public.purchase_orders to authenticated;
grant all on public.purchase_orders to service_role;

create or replace function public.create_po(p_store uuid, p_supplier uuid, p_items jsonb, p_note text default '') returns table(po_id uuid, po_no int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_no int; v_id uuid;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can order from suppliers');
  perform public._require(p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) between 1 and 300, 'Add at least one item');
  perform public._require(p_supplier is null or exists (select 1 from suppliers where id = p_supplier and store_id = p_store), 'Unknown supplier');
  perform public._internal_on();
  update stores set po_seq = po_seq + 1 where id = p_store returning po_seq into v_no;
  insert into purchase_orders(store_id, po_no, supplier_id, items, note, created_by_name)
  values (p_store, v_no, p_supplier,
          (select jsonb_agg(jsonb_build_object('product_id', nullif(x->>'product_id',''), 'name', left(btrim(x->>'name'),80),
             'qty', greatest(coalesce((x->>'qty')::numeric,0),0), 'cost', nullif(x->>'cost','')::numeric)) from jsonb_array_elements(p_items) x),
          left(btrim(coalesce(p_note,'')),300), public._my_name(p_store))
  returning id into v_id;
  return query select v_id, v_no;
end $$;

-- ---------------------------------------------------------------------
-- 5. Home delivery orders
-- ---------------------------------------------------------------------
create table public.deliveries (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  order_no    int not null,
  customer_id uuid references public.customers(id) on delete set null,
  name        text not null default '' check (length(name) <= 80),
  phone       text not null check (phone ~ '^[0-9]{10}$'),
  address     text not null default '' check (length(address) <= 300),
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  total       numeric(12,2) not null default 0,
  cod         boolean not null default true,
  status      text not null default 'new' check (status in ('new','packed','out','delivered','cancelled')),
  rider       text not null default '' check (length(rider) <= 60),
  note        text not null default '' check (length(note) <= 300),
  bill_id     uuid references public.bills(id) on delete set null,
  created_by_name text,
  delivered_at timestamptz,
  created_at  timestamptz not null default now()
);
create index deliveries_store_idx on public.deliveries(store_id, created_at desc);
alter table public.deliveries enable row level security;
create policy dl_read on public.deliveries for select to authenticated using (public.is_member(store_id));
create policy dl_update on public.deliveries for update to authenticated using (public.is_member(store_id)) with check (public.is_member(store_id));
revoke all on public.deliveries from anon, authenticated;
grant select, update on public.deliveries to authenticated;
grant all on public.deliveries to service_role;

create or replace function public.create_delivery(p_store uuid, p_phone text, p_name text, p_address text, p_items jsonb, p_cod boolean default true, p_note text default '') returns table(delivery_id uuid, order_no int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_no int; v_id uuid; v_cust uuid; v_total numeric;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  perform public._require(public.has_addon(p_store, 'delivery'), 'Home delivery is an add-on. The owner can add it in Settings.');
  perform public._require(p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) between 1 and 200, 'Add at least one item');
  v_cust := public._customer_for(p_store, p_phone, p_name);
  perform public._require(v_cust is not null, 'Enter the customer''s mobile number');
  if coalesce(btrim(p_address),'') <> '' then update customers set address = left(btrim(p_address),300) where id = v_cust; end if;
  select round(coalesce(sum((x->>'price')::numeric * (x->>'qty')::numeric),0),2) into v_total from jsonb_array_elements(p_items) x;
  perform public._internal_on();
  update stores set delivery_seq = delivery_seq + 1 where id = p_store returning delivery_seq into v_no;
  insert into deliveries(store_id, order_no, customer_id, name, phone, address, items, total, cod, note, created_by_name)
  select p_store, v_no, v_cust, c.name, c.phone, left(btrim(coalesce(p_address, c.address)),300), p_items, v_total, coalesce(p_cod,true),
         left(btrim(coalesce(p_note,'')),300), public._my_name(p_store)
  from customers c where c.id = v_cust
  returning id into v_id;
  return query select v_id, v_no;
end $$;

-- ---------------------------------------------------------------------
-- 6. Customer's own page (link with a secret per customer)
-- ---------------------------------------------------------------------
create or replace function public.my_account(p_cust uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_c customers%rowtype; v_s stores%rowtype;
begin
  if p_cust is null or coalesce(p_token,'') !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into v_c from customers where id = p_cust and access_token = p_token;
  if not found then return null; end if;
  select * into v_s from stores where id = v_c.store_id;
  if v_s.status not in ('trial','active') then return null; end if;
  return jsonb_build_object(
    'store', v_s.name, 'logo', v_s.settings->>'logo', 'city', v_s.city, 'phone', coalesce(nullif(v_s.whatsapp,''), v_s.phone),
    'upi', nullif(v_s.upi_id,''), 'name', v_c.name,
    'points', v_c.points, 'loyalty', coalesce((v_s.settings->'loyalty'->>'on')::boolean, false),
    'point_value', coalesce((v_s.settings->'loyalty'->>'point_value')::numeric, 0),
    'wallet', v_c.wallet, 'ref_code', case when coalesce((v_s.settings->'referral'->>'on')::boolean, false) then v_c.ref_code end,
    'due', (select coalesce(sum(total - advance),0) from bills where customer_id = v_c.id and payment_mode = 'Credit' and paid_at is null and cancelled_at is null),
    'bills', coalesce((select jsonb_agg(x order by (x->>'at') desc) from (
        select jsonb_build_object('id', b.id, 'no', b.bill_no, 'at', b.created_at, 'total', b.total, 'mode', b.payment_mode,
               'due', case when b.payment_mode = 'Credit' and b.paid_at is null then b.total - b.advance else 0 end,
               'k', case when b.payment_mode = 'Credit' and b.paid_at is null then b.pay_token end,
               'items', (select string_agg(i.name || case when i.qty <> 1 then ' × ' || trim(trailing '.' from trim(trailing '0' from i.qty::text)) else '' end, ', ') from bill_items i where i.bill_id = b.id)) x
        from bills b where b.customer_id = v_c.id and b.cancelled_at is null order by b.created_at desc limit 30) t), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'visits_left', visits_left, 'ends_on', ends_on, 'discount_pct', discount_pct))
        from customer_packages where customer_id = v_c.id and (ends_on is null or ends_on >= public.store_today(v_c.store_id))), '[]'::jsonb),
    'warranty', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'serial', i.serial,
          'until', (public.store_date(b.store_id, b.created_at) + make_interval(months => i.warranty_months))::date))
        from bill_items i join bills b on b.id = i.bill_id
        where b.customer_id = v_c.id and b.cancelled_at is null and i.warranty_months is not null), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------
-- 7. Staff salary book (owner only)
-- ---------------------------------------------------------------------
create table public.staff_pay (
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id  uuid not null references auth.users(id) on delete cascade,
  monthly  numeric(12,2) not null default 0 check (monthly >= 0),
  days     int not null default 26 check (days between 1 and 31),     -- working days a month
  primary key (store_id, user_id)
);
create table public.salary_moves (
  id         bigint generated always as identity primary key,
  store_id   uuid not null references public.stores(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  month      date not null,                              -- first day of the month
  kind       text not null check (kind in ('advance','deduction','bonus','paid')),
  amount     numeric(12,2) not null check (amount > 0),
  via        text check (via in ('Cash','UPI')),
  note       text not null default '' check (length(note) <= 200),
  by_name    text,
  created_at timestamptz not null default now()
);
create index salary_moves_idx on public.salary_moves(store_id, month);
alter table public.staff_pay    enable row level security;
alter table public.salary_moves enable row level security;
create policy sp_owner on public.staff_pay    for all to authenticated using (public.is_owner(store_id)) with check (public.is_owner(store_id));
create policy sm_owner on public.salary_moves for all to authenticated using (public.is_owner(store_id)) with check (public.is_owner(store_id));
revoke all on public.staff_pay, public.salary_moves from anon, authenticated;
grant select, insert, update, delete on public.staff_pay, public.salary_moves to authenticated;
grant all on public.staff_pay, public.salary_moves to service_role;

-- ---------------------------------------------------------------------
-- 8. Public pages need the online add-on
-- ---------------------------------------------------------------------
create or replace function public.catalogue(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s stores%rowtype;
begin
  select * into v_s from stores where slug = lower(btrim(p_slug));
  if not found or v_s.status not in ('trial','active') or not public.has_addon(v_s.id, 'online') or not coalesce((v_s.settings->>'catalogue_on')::boolean, false) then return null; end if;
  return jsonb_build_object(
    'name', v_s.name, 'city', v_s.city, 'type', v_s.type,
    'phone', coalesce(nullif(v_s.whatsapp,''), v_s.phone),
    'logo', v_s.settings->>'logo', 'address', v_s.settings->>'address',
    'booking', coalesce((v_s.settings->>'booking_on')::boolean, false),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'unit', p.unit, 'loose', p.loose,
        'group', p.group_name, 'variant', p.variant, 'out', p.stock is not null and p.stock <= 0) order by p.group_name, p.name)
      from products p where p.store_id = v_s.id and p.active and p.online and p.price > 0), '[]'::jsonb));
end $$;

create or replace function public.booking_info(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s stores%rowtype;
begin
  select * into v_s from stores where slug = lower(btrim(p_slug));
  if not found or v_s.status not in ('trial','active') or not public.has_addon(v_s.id, 'online') or not coalesce((v_s.settings->>'booking_on')::boolean, false) then return null; end if;
  return jsonb_build_object('name', v_s.name, 'city', v_s.city, 'logo', v_s.settings->>'logo',
    'services', coalesce(v_s.settings->'services', '[]'::jsonb),
    'open', coalesce(v_s.settings->>'open_at', '10:00'), 'close', coalesce(v_s.settings->>'close_at', '20:00'),
    'slot', coalesce((v_s.settings->>'slot_minutes')::int, 30), 'timezone', v_s.timezone,
    'taken', coalesce((select jsonb_agg(starts_at) from appointments a where a.store_id = v_s.id and a.status in ('requested','confirmed')
                        and a.starts_at between now() and now() + interval '30 days'), '[]'::jsonb));
end $$;

create or replace function public.book_slot(p_slug text, p_name text, p_phone text, p_service text, p_at timestamptz, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_s stores%rowtype; v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g'); v_n int; v_id uuid;
begin
  select * into v_s from stores where slug = lower(btrim(p_slug));
  if not found or v_s.status not in ('trial','active') or not public.has_addon(v_s.id, 'online') or not coalesce((v_s.settings->>'booking_on')::boolean, false) then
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
-- 9. Grants
-- ---------------------------------------------------------------------
revoke execute on function public._guard_store_seq2(), public._guard_price_list() from public, anon, authenticated;
grant execute on function public.addon_price(uuid,text), public.has_addon(uuid,text), public.submit_addon_payment(uuid,text,int,text),
  public.create_po(uuid,uuid,jsonb,text), public.create_delivery(uuid,text,text,text,jsonb,boolean,text) to authenticated;
revoke execute on function public.addon_price(uuid,text), public.has_addon(uuid,text), public.submit_addon_payment(uuid,text,int,text),
  public.create_po(uuid,uuid,jsonb,text), public.create_delivery(uuid,text,text,text,jsonb,boolean,text) from anon, public;
grant execute on function public.my_account(uuid,text) to anon, authenticated;
