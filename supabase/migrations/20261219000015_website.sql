-- Website extras the admin edits without code: the WhatsApp chat number and shop owner stories.
create or replace function public.site_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'whatsapp', (select value->>'number' from platform_settings where key = 'site_whatsapp'),
    'stories', coalesce((select value from platform_settings where key = 'site_stories'), '[]'::jsonb))
$$;
revoke all on function public.site_info() from public;
grant execute on function public.site_info() to anon, authenticated;

create or replace function public.admin_set_site(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(public.is_admin(), 'Only the TillTalk admin can change the website');
  perform public._require(p_key in ('site_whatsapp', 'site_stories'), 'Unknown website setting');
  if p_key = 'site_whatsapp' then
    perform public._require(coalesce(p_value->>'number', '') ~ '^(91[6-9][0-9]{9})?$', 'Enter a 10-digit Indian mobile number');
  else
    perform public._require(jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) <= 12, 'Up to 12 stories');
    perform public._require(length(p_value::text) < 20000, 'Stories are too long');
  end if;
  insert into platform_settings(key, value) values (p_key, p_value)
    on conflict (key) do update set value = excluded.value;
end $$;
revoke all on function public.admin_set_site(text, jsonb) from public;
grant execute on function public.admin_set_site(text, jsonb) to authenticated;

-- Starting WhatsApp number for the website chat button (the admin can change it).
insert into public.platform_settings(key, value) values ('site_whatsapp', '{"number":"919698899996"}')
  on conflict (key) do nothing;
