-- FlashQ database. Run once in the Supabase SQL Editor on a new project.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  avatar_url text, cover_url text,
  bio text check (char_length(bio) <= 300),
  location text, education text, work text,
  created_at timestamptz not null default now()
);
-- Phone numbers are kept apart so only their owner can read them.
create table public.private_info (
  user_id uuid primary key references public.profiles on delete cascade,
  phone text
);
create table public.friendships (
  id bigint generated always as identity primary key,
  requester uuid not null default auth.uid() references public.profiles on delete cascade,
  addressee uuid not null references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  check (requester <> addressee)
);
create unique index friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));

create table public.posts (
  id bigint generated always as identity primary key,
  author uuid not null default auth.uid() references public.profiles on delete cascade,
  body text not null default '' check (char_length(body) <= 5000),
  media_url text,
  media_type text check (media_type in ('image','video')),
  visibility text not null default 'public' check (visibility in ('public','friends')),
  shared_from bigint references public.posts on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.posts (author, id desc);

create table public.reactions (
  post_id bigint not null references public.posts on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  type text not null check (type in ('like','love','haha','wow','sad','angry')),
  primary key (post_id, user_id)
);
create table public.comments (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts on delete cascade,
  parent_id bigint,
  author uuid not null default auth.uid() references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  unique (id, post_id),
  foreign key (parent_id, post_id) references public.comments (id, post_id) on delete cascade
);
create index on public.comments (post_id);

create table public.messages (
  id bigint generated always as identity primary key,
  sender uuid not null default auth.uid() references public.profiles on delete cascade,
  recipient uuid not null references public.profiles on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  image_path text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.messages (sender, recipient, id);

create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,
  actor uuid not null references public.profiles on delete cascade,
  type text not null,
  post_id bigint references public.posts on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, id desc);

-- Helper functions
create function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from friendships where status = 'accepted'
    and ((requester = a and addressee = b) or (requester = b and addressee = a)));
$$;
create function public.can_see_post(p bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from posts where id = p
    and (visibility = 'public' or author = auth.uid() or are_friends(author, auth.uid())));
$$;
create function public.is_public_post(p bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from posts where id = p and visibility = 'public');
$$;

-- Row level security
alter table public.profiles enable row level security;
alter table public.private_info enable row level security;
alter table public.friendships enable row level security;
alter table public.posts enable row level security;
alter table public.reactions enable row level security;
alter table public.comments enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;

create policy read_profiles on public.profiles for select to authenticated using (true);
create policy edit_profile on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy own_private on public.private_info for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy read_friends on public.friendships for select to authenticated
  using (status = 'accepted' or auth.uid() in (requester, addressee));
create policy send_request on public.friendships for insert to authenticated
  with check (requester = auth.uid() and status = 'pending');
create policy accept_request on public.friendships for update to authenticated
  using (addressee = auth.uid()) with check (addressee = auth.uid());
create policy remove_friend on public.friendships for delete to authenticated
  using (auth.uid() in (requester, addressee));

create policy read_posts on public.posts for select to authenticated
  using (visibility = 'public' or author = auth.uid() or public.are_friends(author, auth.uid()));
create policy add_post on public.posts for insert to authenticated
  with check (author = auth.uid() and (shared_from is null or public.is_public_post(shared_from)));
create policy edit_post on public.posts for update to authenticated using (author = auth.uid()) with check (author = auth.uid());
create policy delete_post on public.posts for delete to authenticated using (author = auth.uid());

create policy read_reactions on public.reactions for select to authenticated using (public.can_see_post(post_id));
create policy add_reaction on public.reactions for insert to authenticated with check (user_id = auth.uid() and public.can_see_post(post_id));
create policy change_reaction on public.reactions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_see_post(post_id));
create policy remove_reaction on public.reactions for delete to authenticated using (user_id = auth.uid());

create policy read_comments on public.comments for select to authenticated using (public.can_see_post(post_id));
create policy add_comment on public.comments for insert to authenticated with check (author = auth.uid() and public.can_see_post(post_id));
create policy delete_comment on public.comments for delete to authenticated
  using (author = auth.uid() or exists (select 1 from public.posts p where p.id = post_id and p.author = auth.uid()));

create policy read_messages on public.messages for select to authenticated using (auth.uid() in (sender, recipient));
create policy send_message on public.messages for insert to authenticated
  with check (sender = auth.uid() and read_at is null and public.are_friends(sender, recipient)
    and (image_path is null or image_path like sender::text || '/' || recipient::text || '/%'));
create policy mark_read on public.messages for update to authenticated using (recipient = auth.uid()) with check (recipient = auth.uid());

create policy read_notifications on public.notifications for select to authenticated using (user_id = auth.uid());
create policy mark_notifications on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- API access for signed-in users (row level security above still applies)
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Only these columns can be changed after a row is created
revoke update on public.friendships, public.posts, public.messages, public.notifications, public.profiles from authenticated, anon;
grant update (status) on public.friendships to authenticated;
grant update (body, visibility) on public.posts to authenticated;
grant update (read_at) on public.messages to authenticated;
grant update (read) on public.notifications to authenticated;
grant update (name, avatar_url, cover_url, bio, location, education, work) on public.profiles to authenticated;

-- Create the profile when someone signs up
create function public.new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name) values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), 'FlashQ user'), 80));
  insert into private_info (user_id, phone) values (new.id, new.raw_user_meta_data->>'phone');
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.new_user();

-- Notifications are written only by the database
create function public.notify() returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid; replied uuid;
begin
  if tg_table_name = 'friendships' then
    if tg_op = 'INSERT' then
      insert into notifications (user_id, actor, type) values (new.addressee, new.requester, 'friend_request');
    elsif old.status = 'pending' and new.status = 'accepted' then
      insert into notifications (user_id, actor, type) values (new.requester, new.addressee, 'friend_accept');
    end if;
  elsif tg_table_name = 'reactions' then
    select author into owner from posts where id = new.post_id;
    if owner <> new.user_id then
      insert into notifications (user_id, actor, type, post_id) values (owner, new.user_id, 'reaction', new.post_id);
    end if;
  elsif tg_table_name = 'comments' then
    select author into owner from posts where id = new.post_id;
    select author into replied from comments where id = new.parent_id;
    if replied <> new.author then
      insert into notifications (user_id, actor, type, post_id) values (replied, new.author, 'reply', new.post_id);
    end if;
    if owner <> new.author and owner is distinct from replied then
      insert into notifications (user_id, actor, type, post_id) values (owner, new.author, 'comment', new.post_id);
    end if;
  elsif tg_table_name = 'messages' then
    insert into notifications (user_id, actor, type) values (new.recipient, new.sender, 'message');
  end if;
  return new;
end $$;
create trigger n_friend after insert or update on public.friendships for each row execute function public.notify();
create trigger n_react after insert on public.reactions for each row execute function public.notify();
create trigger n_comment after insert on public.comments for each row execute function public.notify();
create trigger n_message after insert on public.messages for each row execute function public.notify();

-- Storage: "media" is public (profile and post files), "chat" is private
insert into storage.buckets (id, name, public) values ('media','media',true), ('chat','chat',false);
create policy upload_media on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy delete_media on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy upload_chat on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (storage.foldername(name))[1] = auth.uid()::text);
create policy read_chat on storage.objects for select to authenticated
  using (bucket_id = 'chat' and auth.uid()::text in ((storage.foldername(name))[1], (storage.foldername(name))[2]));

alter publication supabase_realtime add table public.messages, public.notifications;
