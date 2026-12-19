-- =====================================================================
-- TillTalk batch 9: monthly profit and loss, "scan for your bill" QR at
-- the counter, margin warnings, stock transfers between branches, and
-- (in the app) matching UPI payments with the bank statement
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. New add-ons (prices per month; shops get 30 days free)
-- ---------------------------------------------------------------------
insert into public.addons(id, name, description, price, sort) values
  ('pnl',       'Monthly profit and loss', 'Profit month by month after costs, expenses and salaries, and GST to pay', 149, 10),
  ('transfers', 'Stock transfers between branches', 'Move goods from one branch to another with a transfer note', 149, 11),
  ('upi_match', 'UPI and bank matching', 'Match UPI bills with your bank statement and spot missing payments', 149, 12);
update public.plans set addons = addons || '{pnl,upi_match}' where id = 'growth';
update public.plans set addons = addons || '{pnl,transfers,upi_match}' where id = 'pro';
insert into public.store_addons(store_id, addon_id, until, note)
select s.id, a.id, current_date + 30, 'Free for 30 days at launch' from public.stores s cross join public.addons a
where a.id in ('pnl','transfers','upi_match') on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. Monthly profit and loss
-- ---------------------------------------------------------------------
create or replace function public.pnl(p_store uuid, p_from date, p_months int default 12) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_start date := date_trunc('month', p_from)::date; v_end date;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can see profit and loss');
  perform public._require(public.has_addon(p_store, 'pnl'), 'Profit and loss is an add-on. The owner can add it in Settings.');
  perform public._require(p_months between 1 and 24, 'Pick up to 24 months');
  v_end := (v_start + make_interval(months => p_months))::date;
  with m as (select generate_series(v_start, v_end - 1, interval '1 month')::date mon),
  b as (select date_trunc('month', public.store_date(p_store, created_at))::date mon, * from bills
        where store_id = p_store and cancelled_at is null and public.store_date(p_store, created_at) >= v_start and public.store_date(p_store, created_at) < v_end),
  it as (select b.mon, i.qty, i.cost from bill_items i join b on b.id = i.bill_id),
  r as (select date_trunc('month', public.store_date(p_store, x.created_at))::date mon, x.amount, x.gst_total, x.id from returns x
        where x.store_id = p_store and public.store_date(p_store, x.created_at) >= v_start and public.store_date(p_store, x.created_at) < v_end),
  rc as (select r.mon, ri.qty * bi.cost c from r join return_items ri on ri.return_id = r.id join bill_items bi on bi.id = ri.bill_item_id where bi.cost is not null),
  e as (select date_trunc('month', spent_on)::date mon, category, amount from expenses
        where store_id = p_store and spent_on >= v_start and spent_on < v_end and category not in ('Stock purchase','Owner took cash')),
  pu as (select date_trunc('month', bought_on)::date mon, gst_total, total from purchases where store_id = p_store and bought_on >= v_start and bought_on < v_end)
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', m.mon,
    'sales', coalesce((select sum(total) from b where b.mon = m.mon), 0),
    'bills', (select count(*) from b where b.mon = m.mon),
    'returns', coalesce((select sum(amount) from r where r.mon = m.mon), 0),
    'cogs', coalesce((select sum(qty * cost) from it where it.mon = m.mon and cost is not null), 0)
            - coalesce((select sum(c) from rc where rc.mon = m.mon), 0),
    'no_cost_items', coalesce((select sum(qty) from it where it.mon = m.mon and cost is null), 0),
    'expenses', coalesce((select jsonb_object_agg(category, s) from (select category, sum(amount) s from e where e.mon = m.mon group by category) t), '{}'::jsonb),
    'gst_out', coalesce((select sum(gst_total) from b where b.mon = m.mon), 0) - coalesce((select sum(gst_total) from r where r.mon = m.mon), 0),
    'gst_in', coalesce((select sum(gst_total) from pu where pu.mon = m.mon), 0),
    'purchases', coalesce((select sum(total) from pu where pu.mon = m.mon), 0)
  ) order by m.mon), '[]'::jsonb) into v from m;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 3. "Scan for your bill": customers check in at the counter
-- ---------------------------------------------------------------------
create table public.checkins (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  name        text not null default '',
  phone       text not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index checkins_store_idx on public.checkins(store_id, created_at desc);
alter table public.checkins enable row level security;
create policy ck_read on public.checkins for select to authenticated using (public.is_member(store_id));
create policy ck_update on public.checkins for update to authenticated using (public.is_member(store_id)) with check (public.is_member(store_id));
revoke all on public.checkins from anon, authenticated;
grant select, update on public.checkins to authenticated;
grant all on public.checkins to service_role;

-- The shop's counter QR needs a page address.
create or replace function public.counter_slug(p_store uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_slug text; v_base text; i int := 0;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can do this');
  select slug into v_slug from stores where id = p_store;
  if v_slug is null then
    select coalesce(nullif(public._slugify(name),''), 'shop') || '-' || coalesce(nullif(public._slugify(city),''), 'in') into v_base from stores where id = p_store;
    v_slug := v_base;
    while exists (select 1 from stores where slug = v_slug) loop i := i + 1; v_slug := v_base || '-' || i; end loop;
    perform public._internal_on();
    update stores set slug = v_slug where id = p_store;
  end if;
  return v_slug;
end $$;

create or replace function public.counter_info(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', s.name, 'city', s.city, 'logo', s.settings->>'logo',
    'loyalty', coalesce((s.settings->'loyalty'->>'on')::boolean, false))
  from stores s where s.slug = lower(btrim(p_slug)) and s.status in ('trial','active')
$$;

-- Public: the customer types their number; the cashier sees them on the bill screen.
create or replace function public.counter_join(p_slug text, p_phone text, p_name text, p_offers boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_s stores%rowtype; v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g'); v_c customers%rowtype; v_n int;
begin
  select * into v_s from stores where slug = lower(btrim(p_slug));
  if not found or v_s.status not in ('trial','active') then raise exception 'Shop not found' using errcode = '22023'; end if;
  if length(v_phone) = 12 and left(v_phone,2) = '91' then v_phone := right(v_phone,10); end if;
  perform public._require(v_phone ~ '^[6-9][0-9]{9}$', 'Enter your 10-digit mobile number');
  select count(*) into v_n from checkins where store_id = v_s.id and phone = v_phone and created_at > now() - interval '1 day';
  perform public._require(v_n < 6, 'You have already checked in today. Please tell the cashier your number.');
  select count(*) into v_n from checkins where store_id = v_s.id and created_at > now() - interval '1 hour';
  perform public._require(v_n < 120, 'Too many check-ins right now. Please tell the cashier your number.');
  perform public._internal_on();
  perform public._customer_for(v_s.id, v_phone, nullif(left(btrim(coalesce(p_name,'')),80),''));
  select * into v_c from customers where store_id = v_s.id and phone = v_phone;
  if p_offers and v_c.consent_at is null and not v_c.opted_out then
    update customers set consent_at = now(), consent_via = 'QR' where id = v_c.id;
  end if;
  insert into checkins(store_id, customer_id, name, phone) values (v_s.id, v_c.id, v_c.name, v_phone);
  return jsonb_build_object('c', v_c.id, 'k', v_c.access_token, 'name', v_c.name);
end $$;

-- ---------------------------------------------------------------------
-- 4. Margin warnings when a cost or price change leaves little profit
-- ---------------------------------------------------------------------
create or replace function public._margin_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_min numeric; v_new numeric; v_old numeric;
begin
  if new.cost is null or new.price is null or new.price <= 0 or not new.active then return new; end if;
  if tg_op = 'UPDATE' and new.cost is not distinct from old.cost and new.price is not distinct from old.price then return new; end if;
  v_min := coalesce((select (settings->>'min_margin_pct')::numeric from stores where id = new.store_id), 5);
  v_new := (new.price - new.cost) / new.price * 100;
  v_old := case when tg_op = 'UPDATE' and old.cost is not null and old.price > 0 then (old.price - old.cost) / old.price * 100 end;
  if v_new < v_min and (v_old is null or v_old >= v_min or (v_new < 0 and v_old >= 0)) then
    insert into alerts(store_id, text) values (new.store_id,
      case when v_new < 0 then format('Selling below cost: %s costs %s but sells for %s. Raise the price in Settings → Products.', new.name, public._rupees(new.cost), public._rupees(new.price))
           else format('Low margin: %s costs %s and sells for %s, only %s%% profit. Check the price.', new.name, public._rupees(new.cost), public._rupees(new.price), round(v_new, 1)) end);
  end if;
  return new;
end $$;
create trigger products_margin_alert after update of cost, price on public.products
  for each row execute function public._margin_alert();

-- ---------------------------------------------------------------------
-- 5. Stock transfers between branches
-- ---------------------------------------------------------------------
alter table public.stock_moves drop constraint stock_moves_kind_check;
alter table public.stock_moves add constraint stock_moves_kind_check
  check (kind in ('sale','return','purchase','count','customer return','transfer out','transfer in'));

create table public.stock_transfers (
  id         uuid primary key default gen_random_uuid(),
  from_store uuid not null references public.stores(id) on delete cascade,
  to_store   uuid not null references public.stores(id) on delete cascade,
  items      jsonb not null,                     -- [{name, qty, from_product, to_product}]
  note       text not null default '',
  by_name    text,
  created_at timestamptz not null default now()
);
create index stock_transfers_from_idx on public.stock_transfers(from_store, created_at desc);
create index stock_transfers_to_idx on public.stock_transfers(to_store, created_at desc);
alter table public.stock_transfers enable row level security;
create policy st_read on public.stock_transfers for select to authenticated using (public.is_member(from_store) or public.is_member(to_store));
revoke all on public.stock_transfers from anon, authenticated;
grant select on public.stock_transfers to authenticated;
grant all on public.stock_transfers to service_role;

-- p_items: [{"product_id": <from-branch product>, "qty": 5}]. The same product is found
-- in the other branch by barcode, then by name; if missing it is created there.
create or replace function public.transfer_stock(p_from uuid, p_to uuid, p_items jsonb, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare it jsonb; v_p products%rowtype; v_t uuid; v_q numeric; v_out jsonb := '[]'::jsonb; v_id uuid;
begin
  perform public._require(p_from <> p_to, 'Pick two different branches');
  perform public._require(public.can_manage(p_from) and public.can_manage(p_to), 'You need to be owner or manager in both branches');
  perform public._require(public.has_addon(p_from, 'transfers'), 'Stock transfers are an add-on. The owner can add it in Settings.');
  perform public._require(p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) between 1 and 300, 'Add at least one item');
  perform public._internal_on();
  for it in select * from jsonb_array_elements(p_items) loop
    v_q := coalesce((it->>'qty')::numeric, 0);
    continue when v_q <= 0;
    select * into v_p from products where id = (it->>'product_id')::uuid and store_id = p_from for update;
    perform public._require(found, 'Unknown product');
    perform public._require(v_p.stock is not null, format('%s isn''t stock-counted', v_p.name));
    perform public._require(v_q <= v_p.stock + 0.0005, format('Only %s of %s in stock', trim(trailing '.' from trim(trailing '0' from v_p.stock::text)), v_p.name));
    select id into v_t from products where store_id = p_to and active and
      ((v_p.barcode is not null and barcode = v_p.barcode) or lower(name) = lower(v_p.name)) order by (barcode = v_p.barcode) desc nulls last limit 1;
    if v_t is null then
      insert into products(store_id, name, price, cost, gst_rate, hsn, unit, barcode, stock, low_at, group_name, variant, loose, wholesale_price, warranty_months, track_serial)
      values (p_to, v_p.name, v_p.price, v_p.cost, v_p.gst_rate, v_p.hsn, v_p.unit, v_p.barcode, 0, v_p.low_at, v_p.group_name, v_p.variant, v_p.loose, v_p.wholesale_price, v_p.warranty_months, v_p.track_serial)
      returning id into v_t;
    end if;
    update products set stock = stock - v_q where id = v_p.id;
    update products set stock = coalesce(stock, 0) + v_q where id = v_t;
    insert into stock_moves(store_id, product_id, qty, kind, by_name) values
      (p_from, v_p.id, -v_q, 'transfer out', public._my_name(p_from)),
      (p_to, v_t, v_q, 'transfer in', public._my_name(p_from));
    v_out := v_out || jsonb_build_array(jsonb_build_object('name', v_p.name, 'qty', v_q, 'from_product', v_p.id, 'to_product', v_t));
  end loop;
  perform public._require(jsonb_array_length(v_out) > 0, 'Add at least one item');
  insert into stock_transfers(from_store, to_store, items, note, by_name)
  values (p_from, p_to, v_out, left(btrim(coalesce(p_note,'')),200), public._my_name(p_from)) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------
revoke execute on function public._margin_alert() from public, anon, authenticated;
grant execute on function public.pnl(uuid,date,int), public.counter_slug(uuid), public.transfer_stock(uuid,uuid,jsonb,text) to authenticated;
revoke execute on function public.pnl(uuid,date,int), public.counter_slug(uuid), public.transfer_stock(uuid,uuid,jsonb,text) from anon, public;
grant execute on function public.counter_info(text), public.counter_join(text,text,text,boolean) to anon, authenticated;
