-- GA4 realtime dashboard schema.
-- Run once in the Supabase SQL editor (or `supabase db push`) on the project you pick.
-- Tables are prefixed ga_ so they can live beside other apps in the same database.

create extension if not exists pgcrypto;

create table if not exists ga_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text,
  created_at timestamptz not null default now()
);

create table if not exists ga_google_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references ga_users(id) on delete cascade,
  google_sub text not null,
  email text not null,
  -- AES-256-GCM ciphertext; the key lives only in the server's TOKEN_ENCRYPTION_KEY.
  refresh_token_enc text not null,
  scopes text not null,
  status text not null default 'active' check (status in ('active', 'needs_reconnect')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists ga_properties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references ga_users(id) on delete cascade,
  connection_id uuid not null references ga_google_connections(id) on delete cascade,
  property_id text not null,          -- e.g. properties/123456789
  display_name text not null,
  account_id text not null,           -- e.g. accounts/987654
  account_name text not null,
  property_type text not null,
  enabled boolean not null default true,
  sort_order integer not null default 0,
  last_synced_at timestamptz not null default now(),
  unique (user_id, property_id)
);

create table if not exists ga_realtime_snapshots (
  id bigint generated always as identity primary key,
  user_id uuid not null references ga_users(id) on delete cascade,
  property_id text not null,
  taken_at timestamptz not null,
  active_users integer not null check (active_users >= 0)
);
create index if not exists ga_realtime_snapshots_user_time on ga_realtime_snapshots (user_id, taken_at);
create index if not exists ga_realtime_snapshots_time on ga_realtime_snapshots (taken_at);

create table if not exists ga_user_settings (
  user_id uuid primary key references ga_users(id) on delete cascade,
  refresh_interval_seconds integer not null default 30 check (refresh_interval_seconds in (30, 60, 120)),
  updated_at timestamptz not null default now()
);

-- Only the server (connecting with the database password) reads these tables.
-- RLS on with no policies keeps them closed to Supabase's public anon and authenticated keys.
alter table ga_users enable row level security;
alter table ga_google_connections enable row level security;
alter table ga_properties enable row level security;
alter table ga_realtime_snapshots enable row level security;
alter table ga_user_settings enable row level security;
