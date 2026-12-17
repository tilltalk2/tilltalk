-- =====================================================================
-- TillTalk: bills made without internet are sent later with a reference
-- from the phone, so a retry never creates the same bill twice.
-- =====================================================================
alter table public.bills add column client_ref text;
create unique index bills_client_ref_key on public.bills(store_id, client_ref) where client_ref is not null;

drop function public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid,int);
create or replace function public.create_bill(
  p_store uuid, p_items jsonb, p_discount numeric default 0, p_mode text default 'Cash',
  p_customer_phone text default null, p_customer_name text default null,
  p_offer_code text default null, p_job uuid default null, p_quote uuid default null,
  p_redeem int default 0, p_client_ref text default null, p_made_at timestamptz default null
) returns table(bill_id uuid, bill_no int)
language plpgsql security definer set search_path = public as $$
declare
  v_t record; v_t0 record; v_cust uuid; v_no int; v_id uuid; v_offer uuid; v_adv numeric := 0;
  v_max int; v_count int; v_pct numeric; v_thr numeric; v_job jobs%rowtype; v_quote quotes%rowtype;
  v_l record; v_code text; v_ref customers%rowtype; v_ref_disc numeric := 0; v_ref_pts int := 0;
  v_redeem int := greatest(coalesce(p_redeem,0),0); v_made_at timestamptz; v_red_val numeric := 0; v_earn int := 0; v_have int;
begin
  perform public._require(public.is_member(p_store), 'Not allowed');
  -- A bill made offline may be sent twice (e.g. the reply was lost): return the first one.
  if p_client_ref is not null then
    perform public._require(p_client_ref ~ '^[A-Za-z0-9_-]{8,64}$', 'Bad offline reference');
    perform pg_advisory_xact_lock(hashtext(p_store::text || p_client_ref));
    return query select b.id, b.bill_no from bills b where b.store_id = p_store and b.client_ref = p_client_ref;
    if found then return; end if;
    -- keep the time it was really made (up to 3 days back) so it lands on the right day
    if p_made_at between now() - interval '3 days' and now() + interval '5 minutes' then v_made_at := least(p_made_at, now()); end if;
  end if;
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
                    offer_id, job_id, quote_id, created_by_name, points_earned, points_used, referral_of, client_ref, created_at)
  values (p_store, v_no, v_cust, v_t.subtotal, v_t.discount, v_t.gst_total, v_t.total, least(v_adv, greatest(v_t.total,0)), p_mode,
          v_offer, p_job, p_quote, public._my_name(p_store), v_earn, v_redeem, v_ref.id, p_client_ref, coalesce(v_made_at, now()))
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
grant execute on function public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid,int,text,timestamptz) to authenticated;
revoke execute on function public.create_bill(uuid,jsonb,numeric,text,text,text,text,uuid,uuid,int,text,timestamptz) from anon, public;
