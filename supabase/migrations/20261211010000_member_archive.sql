alter table public.members
  add column if not exists lifecycle_status text not null default 'active',
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by_name text;

alter table public.members drop constraint if exists members_lifecycle_status_check;
alter table public.members add constraint members_lifecycle_status_check check (lifecycle_status in ('active', 'archived'));
create index if not exists members_business_lifecycle_idx on public.members (business_id, lifecycle_status, created_at desc);

alter table public.businesses add column if not exists upi_qr_url text;
