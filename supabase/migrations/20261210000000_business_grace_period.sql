alter table public.businesses
  add column if not exists grace_period_enabled boolean not null default false,
  add column if not exists grace_period_enabled_at timestamptz,
  add column if not exists grace_period_days integer not null default 3;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'businesses_grace_period_days_range'
      and conrelid = 'public.businesses'::regclass
  ) then
    alter table public.businesses
      add constraint businesses_grace_period_days_range
      check (grace_period_days between 1 and 90);
  end if;
end
$$;
