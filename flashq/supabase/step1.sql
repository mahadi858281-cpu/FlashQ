-- FlashQ step 1: admin, reports, bans. Safe to run again.
create table if not exists public.admins (user_id uuid primary key references public.profiles on delete cascade);
create table if not exists public.bans (user_id uuid primary key references public.profiles on delete cascade, created_at timestamptz not null default now());
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  reporter uuid not null default auth.uid() references public.profiles on delete cascade,
  post_id bigint not null references public.posts on delete cascade,
  reason text not null check (char_length(reason) between 1 and 500),
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  unique (reporter, post_id)
);
-- No direct access to admins or bans; users may only add reports.
alter table public.admins enable row level security;
alter table public.bans enable row level security;
alter table public.reports enable row level security;
revoke all on public.admins, public.bans, public.reports from anon, authenticated;
grant insert on public.reports to authenticated;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from admins where user_id = auth.uid()) $$;
create or replace function public.is_banned(u uuid default auth.uid()) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from bans where user_id = u) $$;

drop policy if exists add_report on public.reports;
create policy add_report on public.reports for insert to authenticated
  with check (reporter = auth.uid() and status = 'open' and public.can_see_post(post_id) and not public.is_banned());

-- Banned users cannot write anything
do $$ declare t text; begin
  foreach t in array array['posts','comments','reactions','messages','friendships'] loop
    execute format('drop policy if exists ban_insert on public.%I', t);
    execute format('create policy ban_insert on public.%I as restrictive for insert to authenticated with check (not public.is_banned())', t);
  end loop;
  foreach t in array array['posts','reactions','profiles','friendships'] loop
    execute format('drop policy if exists ban_update on public.%I', t);
    execute format('create policy ban_update on public.%I as restrictive for update to authenticated using (not public.is_banned())', t);
  end loop;
end $$;
drop policy if exists ban_upload on storage.objects;
create policy ban_upload on storage.objects as restrictive for insert to authenticated with check (not public.is_banned());
-- Posts of banned users are hidden from others
drop policy if exists hide_banned on public.posts;
create policy hide_banned on public.posts as restrictive for select to authenticated
  using (author = auth.uid() or not public.is_banned(author));

-- Admin actions: each one checks is_admin()
create or replace function public.admin_overview() returns json language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return json_build_object(
    'users', (select count(*) from profiles),
    'posts', (select count(*) from posts),
    'banned', (select coalesce(json_agg(json_build_object('id', p.id, 'name', p.name)), '[]') from bans b join profiles p on p.id = b.user_id),
    'reports', (select coalesce(json_agg(x order by x.id), '[]') from (
      select r.id, r.reason, r.post_id, po.body, po.media_url, po.media_type, po.author, a.name as author_name, q.name as reporter_name
      from reports r join posts po on po.id = r.post_id
        join profiles a on a.id = po.author join profiles q on q.id = r.reporter
      where r.status = 'open') x));
end $$;
create or replace function public.admin_remove_post(p bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  delete from posts where id = p;
end $$;
create or replace function public.admin_dismiss(r bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update reports set status = 'closed' where id = r;
end $$;
create or replace function public.admin_set_ban(u uuid, banned boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if exists (select 1 from admins where user_id = u) then raise exception 'An admin cannot be banned'; end if;
  if banned then insert into bans (user_id) values (u) on conflict do nothing;
  else delete from bans where user_id = u; end if;
end $$;
revoke execute on function public.admin_overview(), public.admin_remove_post(bigint), public.admin_dismiss(bigint), public.admin_set_ban(uuid, boolean) from public, anon;
grant execute on function public.admin_overview(), public.admin_remove_post(bigint), public.admin_dismiss(bigint), public.admin_set_ban(uuid, boolean), public.is_admin(), public.is_banned(uuid) to authenticated;
