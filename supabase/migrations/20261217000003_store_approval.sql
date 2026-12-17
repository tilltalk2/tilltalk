-- New stores wait for TillTalk's approval before they can be used.
--   pending   -> owner can log in but only sees "waiting for approval"
--   trial / active -> normal use
--   suspended -> locked out

alter table public.stores drop constraint stores_status_check;
alter table public.stores add constraint stores_status_check check (status in ('pending','trial','active','suspended'));
alter table public.stores alter column status set default 'pending';

-- Pending and suspended stores give their people no access to data.
create or replace function public.my_role(p_store uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.role
  from members m join stores s on s.id = m.store_id
  where m.store_id = p_store and m.user_id = auth.uid()
    and m.active and s.status not in ('suspended','pending')
$$;

-- Lets a signed-in person see the name and status of their own store(s),
-- even while it is waiting for approval or suspended.
create or replace function public.my_stores()
returns table(store_id uuid, store_name text, status text, login_active boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.status, m.active
  from members m join stores s on s.id = m.store_id
  where m.user_id = auth.uid()
$$;

drop function public.create_store(text,text,text,text,text,text,text,text,text);
create or replace function public.create_store(
  p_name text, p_owner_name text, p_type text, p_city text, p_phone text,
  p_whatsapp text default '', p_gstin text default '', p_upi text default '', p_plan text default 'starter',
  p_products jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
begin
  perform public._require(auth.uid() is not null, 'Please sign in first');
  if length(v_phone) = 12 and left(v_phone,2) = '91' then v_phone := right(v_phone,10); end if;
  perform public._require(exists (select 1 from plans where id = p_plan and active), 'Unknown plan');
  perform public._internal_on();
  insert into stores(name, owner_name, type, city, phone, whatsapp, gstin, upi_id, plan_id, packs)
  values (btrim(p_name), btrim(coalesce(p_owner_name,'')), coalesce(p_type,'Other'), btrim(coalesce(p_city,'')), v_phone,
          coalesce(nullif(regexp_replace(coalesce(p_whatsapp,''),'\D','','g'),''), v_phone),
          upper(btrim(coalesce(p_gstin,''))), btrim(coalesce(p_upi,'')), p_plan,
          case p_type when 'Tailor' then '{jobs,measure}' when 'Laundry' then '{jobs}' when 'Repair shop' then '{jobs,quotes}'
                      when 'Bakery' then '{jobs,cakes}' when 'Electronics' then '{jobs,quotes}' when 'Clothing' then '{measure}'
                      when 'Jeweller' then '{gold}' when 'Optician' then '{eyes}' when 'Hardware' then '{quotes}' else '{}' end::text[])
  returning id into v_id;
  insert into members(store_id, user_id, role, name, phone) values (v_id, auth.uid(), 'owner', btrim(coalesce(p_owner_name,'')), v_phone);
  insert into reminder_rules(store_id, kind, enabled, days, message) values
   (v_id,'thanks', true, 1,  'Hi {name}, thanks for shopping at {store}! How was everything? Reply with any feedback.'),
   (v_id,'winback',true, 30, 'Hi {name}, we miss you at {store}! Show this message for 10% off your next visit this week.'),
   (v_id,'bday',   true, 2,  'Happy birthday in advance, {name}! Enjoy a 15% birthday discount at {store} this week.'),
   (v_id,'due',    true, 7,  'Hi {name}, a gentle reminder that {amount} is pending at {store} from {date}. Pay by UPI to {upi}, or at the counter. Thank you!'),
   (v_id,'repeat', true, 2,  'Hi {name}, running low on {item}? You usually pick it up around now, and it''s in stock at {store}. Reply here and we''ll keep it ready for you.'),
   (v_id,'welcome',true, 0,  'Hi {name}, welcome to {store}! {offer}'),
   (v_id,'eyetest',p_type = 'Optician', 365, 'Hi {name}, it''s been a year since your eye test at {store}. Come in this week for a quick check-up.');
  -- Starter products, added here because a store waiting for approval
  -- can't add them itself.
  insert into products(store_id, name, price, gst_rate)
  select v_id, btrim(x->>'name'), (x->>'price')::numeric, (x->>'gst_rate')::numeric
  from jsonb_array_elements(coalesce(p_products,'[]'::jsonb)) x
  where coalesce(btrim(x->>'name'),'') <> ''
  limit 50;
  return v_id;
end $$;

revoke execute on function public.my_stores() from public, anon;
revoke execute on function public.create_store(text,text,text,text,text,text,text,text,text,jsonb) from public, anon;
grant execute on function public.my_stores(), public.create_store(text,text,text,text,text,text,text,text,text,jsonb) to authenticated;
