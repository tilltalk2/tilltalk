-- Orders from the online shop page. The customer still sends the order on WhatsApp;
-- a copy is also saved here so it shows in the shop's app until someone acknowledges it.
create table if not exists public.web_orders (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  order_no    int not null,
  name        text not null check (length(name) between 1 and 80),
  phone       text not null check (phone ~ '^[6-9][0-9]{9}$'),
  items       jsonb not null check (jsonb_typeof(items) = 'array'),
  total       numeric(12,2) not null default 0,
  note        text not null default '' check (length(note) <= 300),
  status      text not null default 'new' check (status in ('new','accepted','declined','billed')),
  seen_by     text,
  seen_at     timestamptz,
  bill_id     uuid references public.bills(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (store_id, order_no)
);
create index if not exists web_orders_open on public.web_orders(store_id, status, created_at desc);
alter table public.web_orders enable row level security;
drop policy if exists wo_read on public.web_orders;
create policy wo_read on public.web_orders for select to authenticated using (public.is_member(store_id));
revoke all on public.web_orders from anon, authenticated;
grant select on public.web_orders to authenticated;
grant all on public.web_orders to service_role;

-- Public: save an order from /shop/<slug>. Prices come from the shop's own product list, not the visitor.
create or replace function public.place_web_order(p_slug text, p_name text, p_phone text, p_items jsonb, p_note text default '')
returns table(order_id uuid, order_no int, total numeric)
language plpgsql security definer set search_path = public as $$
declare v_s stores%rowtype; v_phone text; v_items jsonb; v_total numeric; v_no int; v_id uuid;
begin
  select * into v_s from stores where slug = lower(btrim(p_slug));
  perform public._require(found and v_s.status in ('trial','active') and public.has_addon(v_s.id, 'online')
    and coalesce((v_s.settings->>'catalogue_on')::boolean, false), 'This shop isn''t taking online orders right now');
  v_phone := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 10);
  perform public._require(v_phone ~ '^[6-9][0-9]{9}$', 'Enter your 10-digit mobile number');
  perform public._require(length(btrim(coalesce(p_name,''))) between 1 and 80, 'Enter your name');
  perform public._require(jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) between 1 and 100, 'Add at least one item');
  -- Limits so the page can't be used to flood a shop
  perform public._require((select count(*) from web_orders w where w.store_id = v_s.id and w.phone = v_phone and w.created_at > now() - interval '1 day') < 10,
    'Too many orders from this number today. Please call the shop.');
  perform public._require((select count(*) from web_orders w where w.store_id = v_s.id and w.created_at > now() - interval '1 day') < 500,
    'The shop has too many online orders today. Please call the shop.');
  select jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'price', p.price, 'qty', q.qty, 'unit', p.unit, 'loose', p.loose, 'gst_rate', p.gst_rate) order by p.name),
         round(sum(p.price * q.qty), 2)
    into v_items, v_total
  from (select (x->>'id')::uuid id, least(greatest((x->>'qty')::numeric, 0), 10000) qty from jsonb_array_elements(p_items) x) q
  join products p on p.id = q.id and p.store_id = v_s.id and p.active and p.online and p.price > 0
  where q.qty > 0;
  perform public._require(v_items is not null, 'Those items aren''t available any more');
  perform pg_advisory_xact_lock(hashtext('web_orders' || v_s.id::text));
  select coalesce(max(w.order_no), 0) + 1 into v_no from web_orders w where w.store_id = v_s.id;
  insert into web_orders(store_id, order_no, name, phone, items, total, note)
    values (v_s.id, v_no, btrim(p_name), v_phone, v_items, v_total, left(btrim(coalesce(p_note,'')), 300))
    returning id into v_id;
  return query select v_id, v_no, v_total;
end $$;
revoke all on function public.place_web_order(text, text, text, jsonb, text) from public;
grant execute on function public.place_web_order(text, text, text, jsonb, text) to anon, authenticated;

-- Shop side: acknowledge, decline, or link the bill made from it.
create or replace function public.web_order_set(p_order uuid, p_status text, p_bill uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare v web_orders%rowtype;
begin
  select * into v from web_orders where id = p_order;
  perform public._require(found and public.is_member(v.store_id), 'Order not found');
  perform public._require(p_status in ('accepted','declined','billed'), 'Unknown order status');
  if p_bill is not null then
    perform public._require(exists (select 1 from bills b where b.id = p_bill and b.store_id = v.store_id), 'Bill not found');
  end if;
  update web_orders set status = p_status,
    seen_by = coalesce(seen_by, public._my_name(v.store_id)), seen_at = coalesce(seen_at, now()),
    bill_id = coalesce(p_bill, bill_id)
  where id = p_order;
end $$;
revoke all on function public.web_order_set(uuid, text, uuid) from public;
grant execute on function public.web_order_set(uuid, text, uuid) to authenticated;
