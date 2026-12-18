-- UXness Voice Pulse: database setup (Milestone 2)
-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- It is safe to run again; it skips things that already exist.

-- 1. Tables ---------------------------------------------------------------

create table if not exists public.projects (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references auth.users(id) on delete cascade,
  name            text not null,
  allowed_domains text[] not null default '{}',
  prompt_question text not null default 'Got 30 seconds? Tell us what you think of this page.',
  created_at      timestamptz not null default now()
);

create table if not exists public.voice_notes (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  page_path   text not null,            -- path only, never query strings
  device      text,                     -- 'mobile' or 'desktop'
  duration_ms integer not null check (duration_ms between 0 and 31000),
  audio_path  text not null,            -- location inside the private bucket
  mime_type   text not null,
  size_bytes  integer not null check (size_bytes between 1 and 409600),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default (now() + interval '30 days')
);

create index if not exists voice_notes_project_created_idx
  on public.voice_notes (project_id, created_at desc);
create index if not exists voice_notes_expires_idx
  on public.voice_notes (expires_at);

-- Totals that survive after the audio is deleted
create table if not exists public.daily_counts (
  project_id uuid not null references public.projects(id) on delete cascade,
  day        date not null,
  count      integer not null default 0,
  primary key (project_id, day)
);

-- Short-lived anti-abuse table. Holds a hashed value, never a raw IP.
-- Purged every day (see section 5).
create table if not exists public.rate_limits (
  id         bigserial primary key,
  ip_hash    text not null,
  project_id uuid not null,
  hit_at     timestamptz not null default now()
);
create index if not exists rate_limits_lookup_idx
  on public.rate_limits (ip_hash, project_id, hit_at desc);

-- 2. Count each new note in daily_counts -----------------------------------

create or replace function public.bump_daily_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.daily_counts (project_id, day, count)
  values (new.project_id, (new.created_at at time zone 'utc')::date, 1)
  on conflict (project_id, day)
  do update set count = public.daily_counts.count + 1;
  return new;
end;
$$;

drop trigger if exists voice_notes_count on public.voice_notes;
create trigger voice_notes_count
  after insert on public.voice_notes
  for each row execute function public.bump_daily_count();

-- 3. Row-level security: owners see only their own data ---------------------
-- Visitors never touch these tables directly. The submit function does the
-- writing with a server-side key. No policy = no access for everyone else.

alter table public.projects     enable row level security;
alter table public.voice_notes  enable row level security;
alter table public.daily_counts enable row level security;
alter table public.rate_limits  enable row level security;  -- no policies on purpose

drop policy if exists "owner reads own projects"   on public.projects;
drop policy if exists "owner updates own projects" on public.projects;
drop policy if exists "owner reads own notes"      on public.voice_notes;
drop policy if exists "owner deletes own notes"    on public.voice_notes;
drop policy if exists "owner reads own counts"     on public.daily_counts;

create policy "owner reads own projects"
  on public.projects for select
  using (owner_id = auth.uid());

create policy "owner updates own projects"
  on public.projects for update
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy "owner reads own notes"
  on public.voice_notes for select
  using (project_id in (select id from public.projects where owner_id = auth.uid()));

create policy "owner deletes own notes"
  on public.voice_notes for delete
  using (project_id in (select id from public.projects where owner_id = auth.uid()));

create policy "owner reads own counts"
  on public.daily_counts for select
  using (project_id in (select id from public.projects where owner_id = auth.uid()));

-- 4. Private audio storage ---------------------------------------------------
-- Files are stored as <project_id>/<note_id>.<ext>. The bucket is private:
-- playback uses short-lived signed links only.

insert into storage.buckets (id, name, public, file_size_limit)
values ('voice-notes', 'voice-notes', false, 409600)
on conflict (id) do nothing;

drop policy if exists "owner reads own audio"   on storage.objects;
drop policy if exists "owner deletes own audio" on storage.objects;

create policy "owner reads own audio"
  on storage.objects for select
  using (
    bucket_id = 'voice-notes'
    and (storage.foldername(name))[1] in
        (select id::text from public.projects where owner_id = auth.uid())
  );

create policy "owner deletes own audio"
  on storage.objects for delete
  using (
    bucket_id = 'voice-notes'
    and (storage.foldername(name))[1] in
        (select id::text from public.projects where owner_id = auth.uid())
  );

-- 5. Daily purge of the anti-abuse table -------------------------------------
-- If the next line errors, enable pg_cron first:
-- Dashboard > Database > Extensions > search "pg_cron" > turn on, then run again.

create extension if not exists pg_cron;

select cron.schedule(
  'purge-rate-limits',
  '15 3 * * *',
  $$ delete from public.rate_limits where hit_at < now() - interval '24 hours' $$
);

-- NOTE: Deleting expired audio is done by the cleanup Edge Function
-- (Milestone 4), not by SQL, because deleting rows in storage.objects with
-- SQL can leave the actual files behind.
