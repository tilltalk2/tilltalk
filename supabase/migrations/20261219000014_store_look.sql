-- Shop background picture. Everyone in the shop sees it; only the owner can change it.
-- bg is a built-in name ('tilltalk', 'sunrise', 'leaves', 'ocean', 'rangoli', 'plain')
-- or a small photo (data:image/jpeg...) the owner uploaded.
create table if not exists public.store_look (
  store_id   uuid primary key references public.stores(id) on delete cascade,
  bg         text not null default 'tilltalk' check (length(bg) < 450000 and (bg in ('tilltalk','sunrise','leaves','ocean','rangoli','plain') or bg like 'data:image/%')),
  updated_at timestamptz not null default now()
);
alter table public.store_look enable row level security;
drop policy if exists look_read on public.store_look;
create policy look_read on public.store_look for select to authenticated using (public.is_member(store_id));
drop policy if exists look_write on public.store_look;
create policy look_write on public.store_look for all to authenticated using (public.is_owner(store_id)) with check (public.is_owner(store_id));
grant select, insert, update, delete on public.store_look to authenticated;
