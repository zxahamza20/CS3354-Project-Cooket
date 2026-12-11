-- Run once in the Supabase SQL Editor. This can also be applied to an existing Cooket database.
create table if not exists public.favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  url text not null,
  title text not null,
  ingredients text[] not null,
  steps text[] not null,
  saved_at timestamptz not null default now(),
  primary key (user_id, url)
);

alter table public.favorites enable row level security;
revoke all on public.favorites from anon, authenticated, service_role;
grant select, insert on public.favorites to service_role;
