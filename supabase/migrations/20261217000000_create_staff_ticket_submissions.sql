-- Public IT Helpdesk ticket submissions from the standalone staff intake portal.
-- Allows unauthenticated branch staff (anon) to INSERT support requests
-- while restricting SELECT/DELETE access to authenticated CMMS IT operators.
create table if not exists public.staff_ticket_submissions (
  id text primary key,
  full_name text not null,
  branch_location text not null default 'CONCHU WAREHOUSE',
  department text not null default 'OPERATION',
  category text not null default '',
  description text not null,
  contact_info text not null default '',
  urgency text not null default 'Normal' check (urgency in ('Normal', 'Urgent')),
  submitted_at timestamptz not null default now()
);

create index if not exists idx_staff_ticket_submissions_submitted_at
  on public.staff_ticket_submissions (submitted_at desc);

alter table public.staff_ticket_submissions enable row level security;

revoke all on table public.staff_ticket_submissions from anon, authenticated;
grant insert on table public.staff_ticket_submissions to anon, authenticated;
grant select, delete on table public.staff_ticket_submissions to authenticated;

drop policy if exists "Public can submit staff helpdesk ticket" on public.staff_ticket_submissions;
create policy "Public can submit staff helpdesk ticket"
  on public.staff_ticket_submissions for insert to anon, authenticated
  with check (length(trim(full_name)) > 0 and length(trim(description)) > 0);

drop policy if exists "Authenticated operators can read staff ticket submissions" on public.staff_ticket_submissions;
create policy "Authenticated operators can read staff ticket submissions"
  on public.staff_ticket_submissions for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Authenticated operators can delete staff ticket submissions" on public.staff_ticket_submissions;
create policy "Authenticated operators can delete staff ticket submissions"
  on public.staff_ticket_submissions for delete to authenticated
  using (auth.uid() is not null);
