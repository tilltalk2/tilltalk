-- =====================================================================
-- TillTalk: customer import, stock and purchases, GST reports, barcodes
-- =====================================================================

-- ---------------------------------------------------------------------
-- New columns
-- ---------------------------------------------------------------------
alter table public.products
  add column stock  numeric(12,3),                 -- null = stock not tracked
  add column low_at numeric(12,3) check (low_at >= 0),
  add column hsn    text not null default '' check (hsn ~ '^([0-9]{4,8})?$'),
  add column unit   text not null default '' check (length(unit) <= 12);
create index products_barcode_idx on public.products(store_id, barcode) where barcode is not null;

alter table public.customers
  add column gstin text not null default '' check (gstin = '' or gstin ~ '^[0-9A-Z]{15}$');

alter table public.bill_items
  add column product_id uuid references public.products(id) on delete set null,
  add column hsn text not null default '';

-- ---------------------------------------------------------------------
-- Suppliers, purchases and the stock ledger
-- ---------------------------------------------------------------------
create table public.suppliers (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 80),
  phone      text not null default '' check (phone = '' or phone ~ '^[0-9]{10,13}$'),
  gstin      text not null default '' check (gstin = '' or gstin ~ '^[0-9A-Z]{15}$'),
  created_at timestamptz not null default now()
);
create index suppliers_store_idx on public.suppliers(store_id);

create table public.purchases (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  invoice_no  text not null default '' check (length(invoice_no) <= 40),
  bought_on   date not null,
  total       numeric(12,2) not null,
  gst_total   numeric(12,2) not null,
  paid_at     timestamptz,
  note        text not null default '' check (length(note) <= 200),
  created_by_name text,
  created_at  timestamptz not null default now()
);
create index purchases_store_idx on public.purchases(store_id, bought_on desc);

create table public.purchase_items (
  id          bigint generated always as identity primary key,
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  store_id    uuid not null references public.stores(id) on delete cascade,
  product_id  uuid references public.products(id) on delete set null,
  name        text not null,
  qty         numeric(12,3) not null check (qty > 0),
  cost        numeric(12,2) not null check (cost >= 0),   -- per unit, incl. GST
  gst_rate    numeric(5,2) not null check (gst_rate in (0,0.25,1.5,3,5,18,40))
);
create index purchase_items_p_idx on public.purchase_items(purchase_id);

create table public.stock_moves (
  id          bigint generated always as identity primary key,
  store_id    uuid not null references public.stores(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  qty         numeric(12,3) not null,          -- + in, - out
  kind        text not null check (kind in ('sale','return','purchase','count')),
  bill_id     uuid references public.bills(id) on delete set null,
  purchase_id uuid references public.purchases(id) on delete set null,
  by_name     text,
  created_at  timestamptz not null default now()
);
create index stock_moves_product_idx on public.stock_moves(product_id, created_at desc);

alter table public.suppliers      enable row level security;
alter table public.purchases      enable row level security;
alter table public.purchase_items enable row level security;
alter table public.stock_moves    enable row level security;

create policy sup_read   on public.suppliers for select to authenticated using (public.is_member(store_id));
create policy sup_write  on public.suppliers for all    to authenticated using (public.can_manage(store_id)) with check (public.can_manage(store_id));
create policy pur_read   on public.purchases for select to authenticated using (public.can_manage(store_id));
create policy puri_read  on public.purchase_items for select to authenticated using (public.can_manage(store_id));
create policy moves_read on public.stock_moves for select to authenticated using (public.is_member(store_id));

-- ---------------------------------------------------------------------
-- Stock bookkeeping
-- ---------------------------------------------------------------------
-- A product change: log hand counts and warn the owner when stock runs low.
create or replace function public._product_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stock is not distinct from old.stock and new.low_at is not distinct from old.low_at then return new; end if;
  if not public._is_internal() and new.stock is not null then
    insert into stock_moves(store_id, product_id, qty, kind, by_name)
    values (new.store_id, new.id, new.stock - coalesce(old.stock, 0), 'count', public._my_name(new.store_id));
  end if;
  if new.low_at is not null and new.stock is not null and new.stock <= new.low_at
     and (old.stock is null or old.stock > new.low_at or old.low_at is distinct from new.low_at) then
    insert into alerts(store_id, text) values (new.store_id,
      format('Low stock: %s, only %s left.', new.name, trim(trailing '.' from trim(trailing '0' from new.stock::text))));
  end if;
  return new;
end $$;
create trigger products_stock after update of stock, low_at on public.products
  for each row execute function public._product_stock();

create or replace function public._product_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stock is not null and new.stock <> 0 then
    insert into stock_moves(store_id, product_id, qty, kind, by_name)
    values (new.store_id, new.id, new.stock, 'count', public._my_name(new.store_id));
  end if;
  return new;
end $$;
create trigger products_new after insert on public.products
  for each row execute function public._product_new();

-- Bill lines take stock out; removing a line (edit) puts it back.
create or replace function public._bill_item_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_p products%rowtype; v_cancelled boolean;
begin
  if tg_op = 'INSERT' then
    if new.product_id is null then return new; end if;
    select * into v_p from products where id = new.product_id and store_id = new.store_id;
    if not found then new.product_id := null; return new; end if;   -- someone else's product: drop the link
    if new.hsn = '' then new.hsn := v_p.hsn; end if;
    select cancelled_at is not null into v_cancelled from bills where id = new.bill_id;
    if v_p.stock is not null and not coalesce(v_cancelled, false) then
      perform public._internal_on();
      update products set stock = stock - new.qty where id = v_p.id;
      insert into stock_moves(store_id, product_id, qty, kind, bill_id, by_name)
      values (new.store_id, v_p.id, -new.qty, 'sale', new.bill_id, public._my_name(new.store_id));
    end if;
    return new;
  else
    if old.product_id is null then return old; end if;
    select cancelled_at is not null into v_cancelled from bills where id = old.bill_id;
    if v_cancelled is null or v_cancelled then return old; end if;       -- bill gone or already cancelled
    perform public._internal_on();
    update products set stock = stock + old.qty where id = old.product_id and stock is not null;
    if found then
      insert into stock_moves(store_id, product_id, qty, kind, bill_id, by_name)
      values (old.store_id, old.product_id, old.qty, 'return', old.bill_id, public._my_name(old.store_id));
    end if;
    return old;
  end if;
end $$;
create trigger bill_items_stock before insert or delete on public.bill_items
  for each row execute function public._bill_item_stock();

-- Cancelling a bill puts its stock back.
create or replace function public._bill_cancel_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform public._internal_on();
  for r in select product_id, sum(qty) q from bill_items where bill_id = new.id and product_id is not null group by product_id loop
    update products set stock = stock + r.q where id = r.product_id and stock is not null;
    if found then
      insert into stock_moves(store_id, product_id, qty, kind, bill_id, by_name)
      values (new.store_id, r.product_id, r.q, 'return', new.id, public._my_name(new.store_id));
    end if;
  end loop;
  return new;
end $$;
create trigger bills_cancel_stock after update of cancelled_at on public.bills
  for each row when (old.cancelled_at is null and new.cancelled_at is not null)
  execute function public._bill_cancel_stock();

-- Record goods bought from a supplier. Adds stock and updates cost prices.
-- p_items: [{"product_id":..,"name":..,"qty":..,"cost":..,"gst_rate":..}]  (cost per unit incl. GST)
create or replace function public.create_purchase(
  p_store uuid, p_items jsonb, p_supplier uuid default null, p_supplier_name text default null,
  p_supplier_phone text default null, p_invoice text default '', p_date date default null,
  p_paid boolean default true, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_sup uuid := p_supplier; v_id uuid; v_total numeric := 0; v_gst numeric := 0; it jsonb; v_pid uuid; v_phone text;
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
    insert into purchase_items(purchase_id, store_id, product_id, name, qty, cost, gst_rate)
    values (v_id, p_store, v_pid, btrim(it->>'name'), (it->>'qty')::numeric, (it->>'cost')::numeric, (it->>'gst_rate')::numeric);
    if v_pid is not null then
      update products set stock = coalesce(stock, 0) + (it->>'qty')::numeric, cost = (it->>'cost')::numeric where id = v_pid;
      insert into stock_moves(store_id, product_id, qty, kind, purchase_id, by_name)
      values (p_store, v_pid, (it->>'qty')::numeric, 'purchase', v_id, public._my_name(p_store));
    end if;
  end loop;
  return v_id;
end $$;

create or replace function public.mark_purchase_paid(p_purchase uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_store uuid;
begin
  select store_id into v_store from purchases where id = p_purchase;
  perform public._require(v_store is not null and public.can_manage(v_store), 'Not allowed');
  update purchases set paid_at = coalesce(paid_at, now()) where id = p_purchase;
end $$;

-- Undo a purchase entered by mistake: takes the stock back out.
create or replace function public.delete_purchase(p_purchase uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_store uuid; r record;
begin
  select store_id into v_store from purchases where id = p_purchase;
  perform public._require(v_store is not null and public.can_manage(v_store), 'Not allowed');
  perform public._internal_on();
  for r in select product_id, sum(qty) q from purchase_items where purchase_id = p_purchase and product_id is not null group by product_id loop
    update products set stock = stock - r.q where id = r.product_id and stock is not null;
    if found then
      insert into stock_moves(store_id, product_id, qty, kind, by_name) values (v_store, r.product_id, -r.q, 'count', public._my_name(v_store));
    end if;
  end loop;
  delete from purchases where id = p_purchase;
end $$;

-- ---------------------------------------------------------------------
-- Import customers (from a phone's contacts, Excel or CSV)
-- p_rows: [{"name","phone","birth_month","birth_day","prev_spend","prev_visits","prev_last_visit","gstin"}]
-- ---------------------------------------------------------------------
create or replace function public.import_customers(p_store uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; v_phone text; v_name text; v_id uuid; v_cur customers%rowtype;
        v_max int; v_count int; v_added int := 0; v_updated int := 0; v_skipped int := 0; v_full int := 0;
        v_bm int; v_bd int; v_spend numeric; v_visits int; v_last date; v_gst text;
begin
  perform public._require(public.can_manage(p_store), 'Only the owner or a manager can import customers');
  perform public._require(jsonb_typeof(p_rows) = 'array' and jsonb_array_length(p_rows) <= 1000, 'Send up to 1000 customers at a time');
  select p.max_customers into v_max from stores s join plans p on p.id = s.plan_id where s.id = p_store;
  select count(*) into v_count from customers where store_id = p_store;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_phone := regexp_replace(coalesce(r->>'phone',''), '\D', '', 'g');
    if length(v_phone) = 12 and left(v_phone,2) = '91' then v_phone := right(v_phone,10); end if;
    if length(v_phone) = 11 and left(v_phone,1) = '0' then v_phone := right(v_phone,10); end if;
    if v_phone !~ '^[6-9][0-9]{9}$' then v_skipped := v_skipped + 1; continue; end if;
    v_name := left(btrim(regexp_replace(coalesce(r->>'name',''), '\s+', ' ', 'g')), 80);
    v_bm := case when coalesce(r->>'birth_month','') ~ '^[0-9]{1,2}$' and (r->>'birth_month')::int between 1 and 12 then (r->>'birth_month')::int end;
    v_bd := case when v_bm is not null and coalesce(r->>'birth_day','') ~ '^[0-9]{1,2}$' and (r->>'birth_day')::int between 1 and 31 then (r->>'birth_day')::int end;
    v_spend := case when coalesce(r->>'prev_spend','') ~ '^[0-9]+(\.[0-9]+)?$' then least((r->>'prev_spend')::numeric, 9999999999) else 0 end;
    v_visits := case when coalesce(r->>'prev_visits','') ~ '^[0-9]{1,6}$' then (r->>'prev_visits')::int else 0 end;
    v_last := case when coalesce(r->>'prev_last_visit','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (r->>'prev_last_visit')::date end;
    if v_last > current_date then v_last := null; end if;
    v_gst := upper(btrim(coalesce(r->>'gstin','')));
    if v_gst !~ '^[0-9A-Z]{15}$' then v_gst := ''; end if;

    select * into v_cur from customers where store_id = p_store and phone = v_phone;
    if found then
      update customers set
        name = case when v_name <> '' and (name = '' or name ~ '^Customer [0-9]{4}$') then v_name else name end,
        birth_month = coalesce(birth_month, v_bm), birth_day = case when birth_month is null then v_bd else birth_day end,
        prev_spend = case when prev_spend = 0 then v_spend else prev_spend end,
        prev_visits = case when prev_visits = 0 then v_visits else prev_visits end,
        prev_last_visit = coalesce(prev_last_visit, v_last),
        gstin = case when gstin = '' then v_gst else gstin end
      where id = v_cur.id;
      v_updated := v_updated + 1;
    else
      if coalesce(v_max,0) > 0 and v_count >= v_max then v_full := v_full + 1; continue; end if;
      insert into customers(store_id, name, phone, birth_month, birth_day, source, prev_spend, prev_visits, prev_last_visit, gstin)
      values (p_store, coalesce(nullif(v_name,''), 'Customer ' || right(v_phone,4)), v_phone, v_bm, v_bd, 'import', v_spend, v_visits, v_last, v_gst);
      v_count := v_count + 1; v_added := v_added + 1;
    end if;
  end loop;
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'skipped', v_skipped, 'over_limit', v_full, 'limit', coalesce(v_max,0));
end $$;

-- ---------------------------------------------------------------------
-- GST report for a period (owner/manager). Bill discounts are spread over
-- the lines in proportion, the same way bills work out their GST.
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
  ), l as (
    select b.id bill_id, b.bill_no, b.created_at, b.cgstin, b.cname, i.name, i.hsn, i.qty, i.gst_rate rate,
           i.price * i.qty * b.f val
    from b join bill_items i on i.bill_id = b.id
  ), l2 as (select *, val * 100 / (100 + rate) taxable, val * rate / (100 + rate) tax from l)
  select jsonb_build_object(
    'bills', (select count(*) from b),
    'first_no', (select min(bill_no) from b), 'last_no', (select max(bill_no) from b),
    'cancelled', (select count(*) from bills where store_id = p_store and cancelled_at is not null
                    and public.store_date(p_store, created_at) between p_from and p_to),
    'value', (select round(coalesce(sum(val),0),2) from l2),
    'taxable', (select round(coalesce(sum(taxable),0),2) from l2),
    'tax', (select round(coalesce(sum(tax),0),2) from l2),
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
    'purchases', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(total),0), 'gst', coalesce(sum(gst_total),0))
                  from purchases where store_id = p_store and bought_on between p_from and p_to)
  ) into v;
  return v;
end $$;

-- Grants (new tables get broad defaults on Supabase, so set them exactly)
revoke all on public.suppliers, public.purchases, public.purchase_items, public.stock_moves from anon, authenticated;
revoke execute on function public._product_stock(), public._product_new(), public._bill_item_stock(), public._bill_cancel_stock() from public, anon, authenticated;
grant select, insert, update, delete on public.suppliers to authenticated;
grant select on public.purchases, public.purchase_items, public.stock_moves to authenticated;
grant all on public.suppliers, public.purchases, public.purchase_items, public.stock_moves to service_role;
grant execute on function public.create_purchase(uuid,jsonb,uuid,text,text,text,date,boolean,text),
  public.mark_purchase_paid(uuid), public.delete_purchase(uuid),
  public.import_customers(uuid,jsonb), public.gst_report(uuid,date,date) to authenticated;
revoke execute on function public.create_purchase(uuid,jsonb,uuid,text,text,text,date,boolean,text),
  public.mark_purchase_paid(uuid), public.delete_purchase(uuid),
  public.import_customers(uuid,jsonb), public.gst_report(uuid,date,date) from anon, public;

-- Bills now remember which product each line came from (for stock).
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

  v_thr := coalesce((select (settings->>'alert_discount_pct')::numeric from stores where id = p_store), 10);
  if v_t.discount > 0 and v_t.subtotal > 0 then
    v_pct := v_t.discount / v_t.subtotal * 100;
    if v_pct >= v_thr then
      perform public._alert(p_store, format('%s gave a %s discount (%s%%) on bill #%s.', public._my_name(p_store), public._rupees(v_t.discount), round(v_pct), v_no), v_id);
    end if;
  end if;
  return query select v_id, v_no;
end $$;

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
  insert into bill_items(bill_id, store_id, name, price, qty, gst_rate, cost, product_id)
  select p_bill, v_b.store_id, btrim(x->>'name'), (x->>'price')::numeric, (x->>'qty')::numeric, (x->>'gst_rate')::numeric, nullif(x->>'cost','')::numeric,
         case when coalesce(x->>'product_id','') ~ '^[0-9a-f-]{36}$' then (x->>'product_id')::uuid end
  from jsonb_array_elements(p_items) x;
  perform public._alert(v_b.store_id, format('%s edited bill #%s: total %s → %s.', public._my_name(v_b.store_id), v_b.bill_no, public._rupees(v_b.total), public._rupees(v_t.total)), p_bill);
end $$;