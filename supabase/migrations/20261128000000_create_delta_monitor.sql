-- ============================================================================
-- Delta Monitor Workflow Tables: monitor_state & cmms_deltas
-- Run this migration in Supabase SQL Editor (or via Supabase CLI).
-- ============================================================================

create table if not exists public.monitor_state (
  id text primary key,
  last_checked_at timestamptz not null default (now() - interval '24 hours'),
  last_sync_status text not null default 'idle',
  last_delta_count integer not null default 0,
  last_error text,
  updated_at timestamptz not null default now()
);

create table if not exists public.cmms_deltas (
  id text primary key,
  source_key text not null unique,
  source_table text not null,
  source_id text not null,
  category text not null default 'Operations',
  severity text not null default 'info' check (severity in ('critical', 'warning', 'info')),
  title text not null,
  summary text not null,
  status text not null default 'unacknowledged' check (
    status in ('unacknowledged', 'acknowledged', 'resolved')
  ),
  acknowledged_by text,
  acknowledged_at timestamptz,
  payload jsonb not null default '{}'::jsonb,
  detected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_cmms_deltas_status_detected
  on public.cmms_deltas (status, detected_at desc);

create index if not exists idx_cmms_deltas_detected
  on public.cmms_deltas (detected_at desc);

insert into public.monitor_state (id, last_checked_at, last_sync_status, last_delta_count)
values ('cmms_default', now() - interval '24 hours', 'idle', 0)
on conflict (id) do nothing;

alter table public.monitor_state enable row level security;
revoke all on table public.monitor_state from anon, authenticated;
grant select, insert, update on table public.monitor_state to authenticated;

drop policy if exists "Authenticated operators can read monitor state" on public.monitor_state;
create policy "Authenticated operators can read monitor state"
  on public.monitor_state for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Authenticated operators can insert monitor state" on public.monitor_state;
create policy "Authenticated operators can insert monitor state"
  on public.monitor_state for insert to authenticated
  with check (auth.uid() is not null);

drop policy if exists "Authenticated operators can update monitor state" on public.monitor_state;
create policy "Authenticated operators can update monitor state"
  on public.monitor_state for update to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

alter table public.cmms_deltas enable row level security;
revoke all on table public.cmms_deltas from anon, authenticated;
grant select, insert, update on table public.cmms_deltas to authenticated;

drop policy if exists "Authenticated operators can read cmms deltas" on public.cmms_deltas;
create policy "Authenticated operators can read cmms deltas"
  on public.cmms_deltas for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Authenticated operators can insert cmms deltas" on public.cmms_deltas;
create policy "Authenticated operators can insert cmms deltas"
  on public.cmms_deltas for insert to authenticated
  with check (auth.uid() is not null);

drop policy if exists "Authenticated operators can update cmms deltas" on public.cmms_deltas;
create policy "Authenticated operators can update cmms deltas"
  on public.cmms_deltas for update to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

do $$
begin
  alter publication supabase_realtime add table public.cmms_deltas;
exception
  when duplicate_object or undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.monitor_state;
exception
  when duplicate_object or undefined_object then null;
end $$;

