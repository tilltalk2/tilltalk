-- =====================================================================
-- TillTalk: UPI bills wait for the cashier to confirm the money arrived
-- (the customer pays the shop's own UPI ID, so TillTalk can't see it).
-- =====================================================================
alter table public.bills
  add column upi_confirmed_at timestamptz,
  add column upi_confirmed_by text;

-- Bills from before this change count as confirmed.
update public.bills set upi_confirmed_at = created_at where payment_mode = 'UPI';

create or replace function public.confirm_upi(p_bill uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_b bills%rowtype;
begin
  select * into v_b from bills where id = p_bill for update;
  perform public._require(found and public.is_member(v_b.store_id), 'Not allowed');
  perform public._require(v_b.payment_mode = 'UPI' and v_b.cancelled_at is null, 'This isn''t a UPI bill');
  if v_b.upi_confirmed_at is null then
    perform public._internal_on();
    update bills set upi_confirmed_at = now(), upi_confirmed_by = public._my_name(v_b.store_id) where id = p_bill;
  end if;
end $$;

-- An edit that turns a bill into a UPI bill needs confirming again;
-- one that moves away from UPI clears it.
create or replace function public._bill_upi_mode() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_mode is distinct from old.payment_mode then
    new.upi_confirmed_at := null; new.upi_confirmed_by := null;
  end if;
  return new;
end $$;
create trigger bills_upi_mode before update of payment_mode on public.bills
  for each row execute function public._bill_upi_mode();

revoke execute on function public._bill_upi_mode() from public, anon, authenticated;
grant execute on function public.confirm_upi(uuid) to authenticated;
revoke execute on function public.confirm_upi(uuid) from anon, public;
