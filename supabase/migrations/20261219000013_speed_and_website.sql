-- =====================================================================
-- TillTalk batch 10: speed for big shops (counting done in the database
-- instead of on the phone), and add-on prices for the public website
-- =====================================================================

-- Faster lookups for unpaid credit bills and UPI bills waiting for confirmation
create index if not exists bills_credit_open_idx on public.bills(store_id, created_at)
  where payment_mode = 'Credit' and paid_at is null and cancelled_at is null;
create index if not exists bills_upi_wait_idx on public.bills(store_id, created_at)
  where upi_confirmed_at is null and cancelled_at is null and payment_mode in ('UPI','Split');
create index if not exists bill_items_store_idx on public.bill_items(store_id);

-- The website shows plans and add-on prices to visitors who aren't logged in.
create policy ad_public on public.addons for select to anon using (true);
grant select on public.addons to anon;

-- ---------------------------------------------------------------------
-- Home screen: today, this month, 14 days, dues, UPI waiting, low stock
-- ---------------------------------------------------------------------
create or replace function public.home_summary(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_today date; v jsonb;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  v_today := public.store_today(p_store);
  with b as (
    select id, bill_no, total, payment_mode, split, upi_confirmed_at, created_at, public.store_date(p_store, created_at) d
    from bills where store_id = p_store and cancelled_at is null
      and created_at >= (date_trunc('month', least(v_today - 13, date_trunc('month', v_today)::date)) - interval '1 day')
  )
  select jsonb_build_object(
    'today', coalesce((select sum(total) from b where d = v_today), 0),
    'today_bills', (select count(*) from b where d = v_today),
    'month', coalesce((select sum(total) from b where d >= date_trunc('month', v_today)::date), 0),
    'days', (select jsonb_agg(coalesce((select sum(total) from b where b.d = g::date), 0) order by g)
             from generate_series(v_today - 13, v_today, interval '1 day') g),
    'credit_due', (select coalesce(sum(total - advance), 0) from bills where store_id = p_store and payment_mode = 'Credit' and paid_at is null and cancelled_at is null),
    'upi_wait', (select jsonb_build_object('count', count(*), 'first', (array_agg(jsonb_build_object('id', id, 'bill_no', bill_no, 'total', total) order by created_at desc))[1])
                 from bills where store_id = p_store and cancelled_at is null and upi_confirmed_at is null
                   and created_at > now() - interval '40 days'
                   and (payment_mode = 'UPI' or (payment_mode = 'Split' and coalesce((split->>'UPI')::numeric, 0) > 0))),
    'low', (select count(*) from products where store_id = p_store and active and stock is not null and low_at is not null and stock <= low_at),
    'recent', coalesce((select jsonb_agg(x order by (x->>'created_at') desc) from (
        select jsonb_build_object('id', bl.id, 'bill_no', bl.bill_no, 'total', bl.total, 'advance', bl.advance, 'payment_mode', bl.payment_mode,
               'paid_at', bl.paid_at, 'cancelled_at', bl.cancelled_at, 'created_at', bl.created_at, 'upi_confirmed_at', bl.upi_confirmed_at,
               'split', bl.split, 'customer', case when c.id is not null then jsonb_build_object('name', c.name) end) x
        from bills bl left join customers c on c.id = bl.customer_id
        where bl.store_id = p_store order by bl.created_at desc limit 15) t), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Customers list: search and sort in the database, a page at a time
-- ---------------------------------------------------------------------
create or replace function public.customer_page(p_store uuid, p_q text default '', p_limit int default 100, p_offset int default 0)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_q text := btrim(coalesce(p_q, '')); v_digits text := regexp_replace(coalesce(p_q,''), '\D', '', 'g'); v jsonb;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  with c as (
    select * from customers where store_id = p_store
      and (v_q = '' or name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or (length(v_digits) >= 3 and phone like '%' || v_digits || '%'))
  ), s as (
    select c.id, c.name, c.phone, c.opted_out,
           (select count(*) from bills b where b.customer_id = c.id and b.cancelled_at is null) + c.prev_visits visits,
           coalesce((select sum(total) from bills b where b.customer_id = c.id and b.cancelled_at is null), 0) + c.prev_spend spent,
           greatest((select max(created_at) from bills b where b.customer_id = c.id and b.cancelled_at is null), c.prev_last_visit::timestamptz) last_visit,
           coalesce((select sum(total - advance) from bills b where b.customer_id = c.id and b.cancelled_at is null and b.payment_mode = 'Credit' and b.paid_at is null), 0) credit_due
    from c
  )
  select jsonb_build_object(
    'total', (select count(*) from c),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.last_visit desc nulls last, x.name) from (
        select * from s order by last_visit desc nulls last, name limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)) x), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Offer groups: counts for every group, and the customers in one group
-- (only customers who agreed to offers and haven't opted out)
-- ---------------------------------------------------------------------
create or replace function public.audience(p_store uuid, p_aud text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_m int;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  v_m := extract(month from public.store_today(p_store))::int;
  with c as (
    select c.id, c.birth_month, c.consent_at, c.opted_out, c.phone,
           (select count(*) from bills b where b.customer_id = c.id and b.cancelled_at is null) + c.prev_visits visits,
           coalesce((select sum(total) from bills b where b.customer_id = c.id and b.cancelled_at is null), 0) + c.prev_spend spent,
           greatest((select max(created_at) from bills b where b.customer_id = c.id and b.cancelled_at is null), c.prev_last_visit::timestamptz) last_visit
    from customers c where c.store_id = p_store
  ), ok as (select * from c where not opted_out and coalesce(phone,'') <> '' and consent_at is not null),
  g as (
    select id, true is_all,
           (last_visit is not null and last_visit < now() - interval '30 days') inactive,
           visits >= 3 regular, spent >= 2000 big, birth_month = v_m bmonth
    from ok
  )
  select jsonb_build_object(
    'counts', jsonb_build_object('all', (select count(*) from g), 'inactive', (select count(*) from g where inactive),
      'regular', (select count(*) from g where regular), 'big', (select count(*) from g where big), 'bmonth', (select count(*) from g where bmonth)),
    'no_consent', (select count(*) from c where not opted_out and coalesce(phone,'') <> '' and consent_at is null),
    'ids', case when p_aud is null then null else coalesce((select jsonb_agg(id) from g where
        case p_aud when 'inactive' then inactive when 'regular' then regular when 'big' then big when 'bmonth' then bmonth else true end), '[]'::jsonb) end
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Reminders: only the bills the rules can use, and buying cycles worked
-- out in the database (instead of sending 400 days of bills to the phone)
-- ---------------------------------------------------------------------
create or replace function public.reminder_feed(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_win int;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  select greatest(coalesce(max(days) filter (where kind in ('thanks','review') and enabled), 1), 1) + 4 into v_win
    from reminder_rules where store_id = p_store;
  v_win := least(coalesce(v_win, 5), 740);
  with recent as (
    select id, bill_no, pay_token, customer_id, total, advance, payment_mode, paid_at, created_at from bills
    where store_id = p_store and cancelled_at is null and customer_id is not null and created_at > now() - make_interval(days => v_win)
  ), credit as (
    select id, bill_no, pay_token, customer_id, total, advance, payment_mode, paid_at, created_at from bills
    where store_id = p_store and cancelled_at is null and customer_id is not null and payment_mode = 'Credit' and paid_at is null
  ), buys as (
    select b.customer_id, i.name item, public.store_date(p_store, b.created_at) d
    from bills b join bill_items i on i.bill_id = b.id
    where b.store_id = p_store and b.cancelled_at is null and b.customer_id is not null and i.price > 0
      and b.created_at > now() - interval '400 days'
    group by 1, 2, 3
  ), cyc as (
    select customer_id, item, count(*) n, min(d) first_d, max(d) last_d from buys group by 1, 2 having count(*) >= 2
  )
  select jsonb_build_object(
    'bills', coalesce((select jsonb_agg(to_jsonb(x)) from (select * from recent union select * from credit) x), '[]'::jsonb),
    'cycles', coalesce((select jsonb_agg(jsonb_build_object('customer_id', customer_id, 'item', item, 'last', last_d,
        'gap', round((last_d - first_d)::numeric / (n - 1))))
      from cyc where round((last_d - first_d)::numeric / (n - 1)) >= 3), '[]'::jsonb)
  ) into v;
  return v;
end $$;

grant execute on function public.home_summary(uuid), public.customer_page(uuid,text,int,int), public.audience(uuid,text), public.reminder_feed(uuid) to authenticated;
revoke execute on function public.home_summary(uuid), public.customer_page(uuid,text,int,int), public.audience(uuid,text), public.reminder_feed(uuid) from anon, public;
