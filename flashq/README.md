# FlashQ: Connect With Trust

## Setup
1. Create a free project at supabase.com.
2. In **SQL Editor**, paste all of `supabase/schema.sql` and run it once.
3. In **Authentication > URL Configuration**, set the Site URL to `http://localhost:5173` and add it to Redirect URLs.
4. Copy `.env.example` to `.env` and fill in the project URL and the anon (public) key from **Project Settings > API**. Never use the service_role key here.
5. With Node.js 20.19+ (or 22.12+): `npm install`, then `npm run dev`.

## Put it online
Import the project into Vercel or Netlify (build command `npm run build`, output folder `dist`), add the two `VITE_` variables, then add the live address to Supabase's Site URL and Redirect URLs.

## Before inviting real users
- Set up your own email (SMTP) service in Supabase. The built-in sender is only for testing.
- Publish a privacy policy and terms.
- There is no moderation yet. Until the admin dashboard is built, remove bad content in the Supabase table editor.
- Post and profile files are in a public bucket: anyone with a file's link can open it, including files on friends-only posts. Deleting a post does not delete its file.
- Online status is visible to signed-in users who connect to the presence channel.

## Included
Sign up, log in and out, password recovery, profiles, feed (text, photo, video, reactions, replies, share, edit, delete, infinite scroll), friends, search for people and posts, private chat, notifications, online friends.

## Not built yet
Stories, groups, pages, follow, admin dashboard and reports, saved posts, memories, trending topics.
