-- ============================================================================
-- Continuous Improvement AI Research Agent Table: improvement_research
-- Run this migration in Supabase SQL Editor (or via Supabase CLI).
-- ============================================================================

create table if not exists public.improvement_research (
  id text primary key,
  focus_area text not null default 'All Areas',
  category text not null default 'Operations',
  priority text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  title text not null,
  problem_observed text not null,
  recommendation text not null,
  expected_impact text not null default '',
  implementation_steps jsonb not null default '[]'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (
    status in ('new', 'planned', 'implemented', 'dismissed')
  ),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_improvement_research_status_created
  on public.improvement_research (status, created_at desc);

insert into public.monitor_state (id, last_checked_at, last_sync_status, last_delta_count)
values ('research_agent', now() - interval '24 hours', 'idle', 0)
on conflict (id) do nothing;

alter table public.improvement_research enable row level security;
revoke all on table public.improvement_research from anon, authenticated;
grant select, insert, update, delete on table public.improvement_research to authenticated;

drop policy if exists "Authenticated operators can read improvement research" on public.improvement_research;
create policy "Authenticated operators can read improvement research"
  on public.improvement_research for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Authenticated operators can insert improvement research" on public.improvement_research;
create policy "Authenticated operators can insert improvement research"
  on public.improvement_research for insert to authenticated
  with check (auth.uid() is not null);

drop policy if exists "Authenticated operators can update improvement research" on public.improvement_research;
create policy "Authenticated operators can update improvement research"
  on public.improvement_research for update to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "Authenticated operators can delete improvement research" on public.improvement_research;
create policy "Authenticated operators can delete improvement research"
  on public.improvement_research for delete to authenticated
  using (auth.uid() is not null);

do $$
begin
  alter publication supabase_realtime add table public.improvement_research;
exception
  when duplicate_object or undefined_object then null;
end $$;
