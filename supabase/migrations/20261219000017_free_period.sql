-- Free plan: 7 days, 25 bills and 10 WhatsApp messages from when TillTalk approves the shop.
-- Free period: a shop on the Free plan, or on a free trial of a paid plan, can bill until free_until.
-- After that it can still log in, see its data and download a backup, but can't make new bills
-- until it pays. The admin sets the number of days and can extend any shop.
alter table public.stores add column if not exists free_until date;
alter table public.stores add column if not exists free_wa_used int not null default 0;

update public.plans set max_bills = 25, util_msgs = 10, mkt_msgs = 0 where id = 'free';
insert into public.platform_settings(key, value) values ('free_days', '{"days":7}') on conflict (key) do nothing;
create or replace function public.free_days() returns int language sql stable security definer set search_path = public as $$
  select greatest(1, least(365, coalesce((select (value->>'days')::int from platform_settings where key = 'free_days'), 7)))
$$;

-- Does this shop need to pay to keep billing? (null free_until = no limit set yet)
create or replace function public.free_ended(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(s.free_until < public.store_today(s.id) and (s.status = 'trial' or coalesce(p.price, 0) = 0), false)
  from stores s left join plans p on p.id = s.plan_id where s.id = p_store
$$;
grant execute on function public.free_ended(uuid) to authenticated;

-- Start the clock when TillTalk approves a shop (or when a shop is created already approved).
create or replace function public._start_free_period() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.free_until is null and new.status in ('trial', 'active')
     and (tg_op = 'INSERT' or old.status = 'pending') then
    new.free_until := current_date + public.free_days();
  end if;
  if tg_op = 'UPDATE' and new.free_until is distinct from old.free_until
     and not (public._is_internal() or public.is_admin() or (old.free_until is null and old.status = 'pending')) then
    raise exception 'Only TillTalk can change the free period' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.free_wa_used is distinct from old.free_wa_used and not (public._is_internal() or public.is_admin()) then
    raise exception 'Only TillTalk can change this' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists stores_free_period on public.stores;
create trigger stores_free_period before insert or update on public.stores
  for each row execute function public._start_free_period();

-- Shops already using TillTalk get a full free period from today.
update public.stores set free_until = current_date + public.free_days()
  where free_until is null and status in ('trial', 'active');

-- No new bills once the free period is over.
create or replace function public._free_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.free_ended(new.store_id) then
    raise exception 'Your free period has ended. Choose a plan in Settings → Plan and add-ons to keep making bills. Your data is safe.' using errcode = '42501';
  end if;
  -- The Free plan's bill limit counts every bill, not just this month's.
  if exists (select 1 from stores s join plans p on p.id = s.plan_id
             where s.id = new.store_id and p.price = 0 and p.max_bills > 0
               and (select count(*) from bills b where b.store_id = s.id) >= p.max_bills) then
    raise exception 'You have used all the bills in the Free plan. Choose a plan in Settings → Plan and add-ons to keep making bills. Your data is safe.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists bills_free_guard on public.bills;
create trigger bills_free_guard before insert on public.bills
  for each row execute function public._free_guard();

-- Admin: change the number of free days for new shops, or move one shop's end date.
create or replace function public.admin_set_free_days(p_days int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(public.is_admin(), 'Admins only');
  perform public._require(p_days between 1 and 365, 'Choose between 1 and 365 days');
  insert into platform_settings(key, value) values ('free_days', jsonb_build_object('days', p_days))
    on conflict (key) do update set value = excluded.value;
end $$;
create or replace function public.admin_set_free_until(p_store uuid, p_until date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(public.is_admin(), 'Admins only');
  perform public._internal_on();
  update stores set free_until = p_until where id = p_store;
end $$;
revoke all on function public.admin_set_free_days(int), public.admin_set_free_until(uuid, date), public.free_days() from public;
grant execute on function public.admin_set_free_days(int), public.admin_set_free_until(uuid, date), public.free_days() to authenticated;

-- What the shop's app shows: days, bills and WhatsApp messages left on the Free plan or trial.
create or replace function public.free_status(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_s stores%rowtype; v_p plans%rowtype; v_free boolean; v_bills int;
begin
  perform public._require(public.is_member(p_store) or public.is_admin(), 'Not your store');
  select * into v_s from stores where id = p_store;
  select * into v_p from plans where id = v_s.plan_id;
  v_free := coalesce(v_p.price, 0) = 0;
  if not v_free and v_s.status <> 'trial' then return jsonb_build_object('limited', false); end if;
  select count(*) into v_bills from bills where store_id = p_store;
  return jsonb_build_object('limited', true, 'free_plan', v_free, 'trial', v_s.status = 'trial',
    'until', v_s.free_until, 'days_left', case when v_s.free_until is null then null else v_s.free_until - public.store_today(p_store) end,
    'ended', public.free_ended(p_store),
    'bills_used', v_bills, 'bills_max', case when v_free then v_p.max_bills else null end,
    'wa_used', v_s.free_wa_used, 'wa_max', case when v_free then v_p.util_msgs + v_p.mkt_msgs else null end);
end $$;

-- Count a WhatsApp message sent from a shop on the Free plan. Refused once the limit is used up.
create or replace function public.use_free_wa(p_store uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_max int; v_used int;
begin
  perform public._require(public.is_member(p_store), 'Not your store');
  select p.util_msgs + p.mkt_msgs, s.free_wa_used into v_max, v_used
    from stores s join plans p on p.id = s.plan_id where s.id = p_store and p.price = 0;
  if v_max is null then return null; end if;            -- paid plan: no limit here
  perform public._require(v_used < v_max, 'You have used the ' || v_max || ' WhatsApp messages in the Free plan. Choose a plan to keep sending.');
  perform public._internal_on();
  update stores set free_wa_used = free_wa_used + 1 where id = p_store;
  return v_max - v_used - 1;
end $$;
revoke all on function public.free_status(uuid), public.use_free_wa(uuid) from public;
grant execute on function public.free_status(uuid), public.use_free_wa(uuid) to authenticated;

-- The website shows how long the free plan lasts.
create or replace function public.site_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'whatsapp', (select value->>'number' from platform_settings where key = 'site_whatsapp'),
    'stories', coalesce((select value from platform_settings where key = 'site_stories'), '[]'::jsonb),
    'free_days', public.free_days())
$$;

-- Warn the owner when WhatsApp messages run low.
-- Monthly plan messages: at 75% ("running low"), 90% ("almost used up") and 100% ("used up").
-- Free plan: when 3 messages are left, 1 left and none left; and when 5 bills, 1 bill and no bills are left.
create or replace function public._usage_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_inc int; v_extra numeric; v_used int; v_start timestamptz; v_tz text; v_what text; v_lvl text;
begin
  if new.channel <> 'api' or new.status = 'failed' or new.category not in ('mkt', 'util') then return new; end if;
  select s.timezone, case when new.category = 'mkt' then p.mkt_msgs else p.util_msgs end,
         case when new.category = 'mkt' then p.extra_mkt else p.extra_util end
    into v_tz, v_inc, v_extra
  from stores s join plans p on p.id = s.plan_id where s.id = new.store_id;
  if coalesce(v_inc, 0) <= 0 then return new; end if;
  v_start := (date_trunc('month', now() at time zone v_tz)) at time zone v_tz;
  select count(*) into v_used from messages m where m.store_id = new.store_id and m.channel = 'api' and m.status <> 'failed'
    and m.category = new.category and m.created_at >= v_start;
  v_what := case when new.category = 'mkt' then 'offer messages' else 'bill and reminder messages' end;
  v_lvl := case when v_used = v_inc then 'used up'
                when v_used = ceil(v_inc * 0.9) then 'almost used up'
                when v_used = ceil(v_inc * 0.75) then 'running low' end;
  if v_lvl is null then return new; end if;
  insert into alerts(store_id, text) values (new.store_id,
    case when v_lvl = 'used up'
      then format('All %s %s for this month are used. %s', v_inc, v_what,
             case when v_extra > 0 then format('Extra ones cost ₹%s each, or move to a bigger plan in Settings.', v_extra)
                  else 'More can go out next month, or move to a bigger plan in Settings.' end)
      else format('WhatsApp %s %s: %s of %s used this month (%s left).', v_what, v_lvl, v_used, v_inc, v_inc - v_used) end);
  return new;
end $$;
drop trigger if exists messages_usage_alert on public.messages;
create trigger messages_usage_alert after insert on public.messages
  for each row execute function public._usage_alert();

create or replace function public.use_free_wa(p_store uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_max int; v_used int; v_left int;
begin
  perform public._require(public.is_member(p_store), 'Not your store');
  select p.util_msgs + p.mkt_msgs, s.free_wa_used into v_max, v_used
    from stores s join plans p on p.id = s.plan_id where s.id = p_store and p.price = 0;
  if v_max is null then return null; end if;            -- paid plan: no limit here
  perform public._require(v_used < v_max, 'You have used the ' || v_max || ' WhatsApp messages in the Free plan. Choose a plan to keep sending.');
  perform public._internal_on();
  update stores set free_wa_used = free_wa_used + 1 where id = p_store;
  v_left := v_max - v_used - 1;
  if v_left in (3, 1, 0) then
    insert into alerts(store_id, text) values (p_store, case when v_left = 0
      then format('All %s free WhatsApp messages are used. Choose a plan in Settings to keep sending bills and reminders.', v_max)
      else format('Free plan: only %s WhatsApp message%s left. Choose a plan in Settings to keep sending.', v_left, case when v_left = 1 then '' else 's' end) end);
  end if;
  return v_left;
end $$;

create or replace function public._free_bill_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int; v_left int;
begin
  select p.max_bills into v_max from stores s join plans p on p.id = s.plan_id where s.id = new.store_id and p.price = 0 and p.max_bills > 0;
  if v_max is null then return new; end if;
  v_left := v_max - (select count(*) from bills where store_id = new.store_id);
  if v_left in (5, 1, 0) then
    insert into alerts(store_id, text) values (new.store_id, case when v_left = 0
      then format('All %s bills in the Free plan are used. Choose a plan in Settings to keep billing. Your data is safe.', v_max)
      else format('Free plan: only %s bill%s left. Choose a plan in Settings to keep billing.', v_left, case when v_left = 1 then '' else 's' end) end);
  end if;
  return new;
end $$;
drop trigger if exists bills_free_alert on public.bills;
create trigger bills_free_alert after insert on public.bills
  for each row execute function public._free_bill_alert();
