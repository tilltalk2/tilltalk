-- =====================================================================
-- TillTalk: security fixes from the December 2026 review
--  1. Only the owner may change where money goes (UPI ID), the store's
--     name and GSTIN, loyalty/referral values and the discount-alert level.
--     The owner is alerted whenever the UPI ID changes.
--  2. Only the owner or a manager may change an order's advance or customer.
--  3. Selling below the list price, or adding a minus line, now raises the
--     same owner alert as a big discount.
--  4. Payment links carry a secret per bill instead of the UPI ID itself,
--     so nobody can make a TillTalk page that pays someone else.
-- =====================================================================

-- 1. Owner-only store settings ------------------------------------------
create or replace function public._guard_store_owner_fields() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner boolean := public.is_owner(new.id) or public.is_admin() or public._is_internal();
begin
  if not v_owner and (
       new.upi_id is distinct from old.upi_id
    or new.name   is distinct from old.name
    or new.gstin  is distinct from old.gstin
    or (new.settings->'loyalty')  is distinct from (old.settings->'loyalty')
    or (new.settings->'referral') is distinct from (old.settings->'referral')
    or (new.settings->'alert_discount_pct') is distinct from (old.settings->'alert_discount_pct')) then
    raise exception 'Only the store owner can change the UPI ID, shop name, GSTIN, loyalty, referral or alert settings'
      using errcode = '42501';
  end if;
  if new.upi_id is distinct from old.upi_id and not public._is_internal() then
    insert into alerts(store_id, text) values (new.id,
      format('The UPI ID for payments was changed from %s to %s by %s. If this wasn''t you, change it back in Settings now.',
             coalesce(nullif(old.upi_id,''),'(none)'), coalesce(nullif(new.upi_id,''),'(none)'), public._my_name(new.id)));
  end if;
  return new;
end $$;
create trigger stores_owner_fields before update on public.stores
  for each row execute function public._guard_store_owner_fields();

-- 2. Orders: advance and customer only by owner/manager -------------------
create or replace function public._guard_job_money() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._is_internal() or public.can_manage(new.store_id) then return new; end if;
  if new.advance is distinct from old.advance or new.advance_via is distinct from old.advance_via
     or new.customer_id is distinct from old.customer_id then
    raise exception 'Only the owner or a manager can change an order''s advance or customer' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger jobs_money_guard before update on public.jobs
  for each row execute function public._guard_job_money();

-- 3. Hidden discounts: price below list, or minus lines ------------------
create or replace function public._bill_price_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype; v_hidden numeric; v_thr numeric; v_gold boolean; v_base numeric; v_who text;
begin
  select * into v_b from bills where id = new.id;
  if not found or v_b.cancelled_at is not null then return null; end if;
  select coalesce((settings->>'alert_discount_pct')::numeric, 10), 'gold' = any(packs)
    into v_thr, v_gold from stores where id = v_b.store_id;
  select coalesce(sum(case
           when i.price < 0 and not (v_gold and i.name like 'Old gold exchange%') then -i.price * i.qty
           when i.product_id is not null and p.price > i.price and i.price >= 0 then (p.price - i.price) * i.qty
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
create constraint trigger bills_price_alert after insert or update of total on public.bills
  deferrable initially deferred for each row execute function public._bill_price_alert();

-- 4. Payment links with a secret per bill ---------------------------------
alter table public.bills add column pay_token text not null default replace(gen_random_uuid()::text, '-', '');

-- What a customer's pay page may show: shop name, UPI ID and the amount due.
-- Works without logging in, but only with the bill's own secret.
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
    'amount', greatest(v_b.total - v_b.advance, 0),
    'state', case when v_b.cancelled_at is not null then 'cancelled'
                  when v_b.paid_at is not null or (v_b.payment_mode = 'UPI' and v_b.upi_confirmed_at is not null)
                       or v_b.payment_mode in ('Cash','Card') then 'paid'
                  else 'due' end);
end $$;

revoke execute on function public._guard_store_owner_fields(), public._guard_job_money(), public._bill_price_alert() from public, anon, authenticated;
grant execute on function public.pay_info(uuid, text) to anon, authenticated;
