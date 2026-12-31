-- FlashQ calls. Safe to run again.
create table if not exists public.call_signals (
  id bigint generated always as identity primary key,
  sender uuid not null default auth.uid() references public.profiles on delete cascade,
  recipient uuid not null references public.profiles on delete cascade,
  type text not null check (type in ('offer','answer','end')),
  payload jsonb not null check (pg_column_size(payload) < 60000),
  created_at timestamptz not null default now()
);
alter table public.call_signals enable row level security;
revoke all on public.call_signals from anon, authenticated;
grant select, insert, delete on public.call_signals to authenticated;
drop policy if exists read_signal on public.call_signals;
create policy read_signal on public.call_signals for select to authenticated using (auth.uid() in (sender, recipient));
drop policy if exists send_signal on public.call_signals;
create policy send_signal on public.call_signals for insert to authenticated
  with check (sender = auth.uid() and public.are_friends(sender, recipient) and not public.is_banned());
drop policy if exists clear_signal on public.call_signals;
create policy clear_signal on public.call_signals for delete to authenticated using (sender = auth.uid());
do $$ begin
  alter publication supabase_realtime add table public.call_signals;
exception when duplicate_object then null; end $$;
