-- ============================================================================
-- Enable authenticated operator access (RLS + grants + Realtime) for
-- public.it_notes and public.team_chat_messages so agents and signed-in IT
-- operators never hit permission denied errors when saving notes or messages.
-- ============================================================================

create table if not exists public.it_notes (
  id text primary key,
  title text not null,
  content text not null,
  category text not null check (
    category in ('Handover', 'Runbook', 'Incident', 'Maintenance', 'Config')
  ),
  branch_location text not null default 'All Branches',
  asset_code text,
  author text not null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_it_notes_updated
  on public.it_notes (updated_at desc);

alter table public.it_notes enable row level security;
revoke all on table public.it_notes from anon, authenticated;
grant select, insert, update, delete on table public.it_notes to authenticated;

drop policy if exists "Authenticated operators can read IT notes" on public.it_notes;
create policy "Authenticated operators can read IT notes"
  on public.it_notes for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Authenticated operators can create IT notes" on public.it_notes;
create policy "Authenticated operators can create IT notes"
  on public.it_notes for insert to authenticated
  with check (auth.uid() is not null);

drop policy if exists "Authenticated operators can update IT notes" on public.it_notes;
create policy "Authenticated operators can update IT notes"
  on public.it_notes for update to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "Authenticated operators can delete IT notes" on public.it_notes;
create policy "Authenticated operators can delete IT notes"
  on public.it_notes for delete to authenticated
  using (auth.uid() is not null);

create table if not exists public.team_chat_messages (
  id text primary key,
  channel text not null default 'general-it',
  sender text not null,
  sender_role text,
  content text not null,
  asset_code text,
  branch_location text,
  created_at timestamptz not null default now()
);

create index if not exists idx_team_chat_created
  on public.team_chat_messages (created_at);

alter table public.team_chat_messages enable row level security;
revoke all on table public.team_chat_messages from anon, authenticated;
grant select, insert, delete on table public.team_chat_messages to authenticated;

drop policy if exists "Authenticated operators can read team chat" on public.team_chat_messages;
create policy "Authenticated operators can read team chat"
  on public.team_chat_messages for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Authenticated operators can post team chat" on public.team_chat_messages;
create policy "Authenticated operators can post team chat"
  on public.team_chat_messages for insert to authenticated
  with check (auth.uid() is not null);

drop policy if exists "Authenticated operators can delete team chat" on public.team_chat_messages;
create policy "Authenticated operators can delete team chat"
  on public.team_chat_messages for delete to authenticated
  using (auth.uid() is not null);

do $$
begin
  alter publication supabase_realtime add table public.it_notes;
exception
  when duplicate_object or undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.team_chat_messages;
exception
  when duplicate_object or undefined_object then null;
end $$;
