create table if not exists public.medications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  strength text not null check (length(btrim(strength)) > 0),
  dosage_instructions text not null check (length(btrim(dosage_instructions)) > 0),
  dosage_form text,
  frequency text not null check (length(btrim(frequency)) > 0),
  scheduled_times text[] not null default '{}',
  start_date date not null,
  end_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint medications_end_date_after_start check (end_date is null or end_date >= start_date)
);

create index if not exists medications_user_start_date_idx
  on public.medications (user_id, start_date);
create index if not exists medications_user_created_at_idx
  on public.medications (user_id, created_at desc);

alter table public.medications enable row level security;
revoke all on table public.medications from anon, authenticated;
grant select, insert, update, delete on table public.medications to authenticated;

drop policy if exists "Users can read their medications" on public.medications;
create policy "Users can read their medications" on public.medications
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their medications" on public.medications;
create policy "Users can add their medications" on public.medications
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their medications" on public.medications;
create policy "Users can update their medications" on public.medications
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their medications" on public.medications;
create policy "Users can delete their medications" on public.medications
  for delete to authenticated using ((select auth.uid()) = user_id);

create or replace function public.set_medications_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists set_medications_updated_at on public.medications;
create trigger set_medications_updated_at
  before update on public.medications
  for each row execute function public.set_medications_updated_at();
