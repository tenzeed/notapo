-- Jalankan di Supabase > SQL Editor
create table if not exists supplier (
  id uuid primary key default gen_random_uuid(),
  name varchar(150) not null,
  name_key text generated always as (lower(trim(name))) stored unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now());

create table if not exists material_type (
  id smallint generated always as identity primary key,
  code varchar(20) not null unique,
  name varchar(80) not null,
  sort_order smallint not null default 0,
  is_active boolean not null default true);

create table if not exists po_followup (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null check (doc_type in ('SJ','PO')),
  doc_number varchar(60) not null,
  supplier_id uuid not null references supplier(id),
  arrival_date date not null,
  status text not null default 'OPEN' check (status in ('OPEN','PARTIAL','COMPLETE','CANCELLED')),
  public_note varchar(300),
  internal_note text,
  completed_at timestamptz,
  deleted_at timestamptz,
  delete_reason varchar(200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier_id, doc_type, doc_number),
  check (status <> 'COMPLETE' or completed_at is not null),
  check (deleted_at is null or delete_reason is not null));
create index if not exists po_followup_active on po_followup (status, arrival_date) where deleted_at is null;

create table if not exists po_followup_item (
  id uuid primary key default gen_random_uuid(),
  followup_id uuid not null references po_followup(id) on delete cascade,
  material_type_id smallint not null references material_type(id),
  weight_kg numeric(12,3) not null check (weight_kg > 0));

create table if not exists po_followup_issue (
  id uuid primary key default gen_random_uuid(),
  followup_id uuid not null references po_followup(id) on delete cascade,
  issue_type text not null check (issue_type in ('MISSING_INVOICE','MISSING_TRANSFER_PROOF','MISSING_SJ','MISSING_PO','OTHER')),
  detail varchar(200),
  is_resolved boolean not null default false,
  resolved_at timestamptz);

-- Status dihitung otomatis dari checklist kekurangan
create or replace function sync_followup_status() returns trigger language plpgsql as $$
declare fid uuid := coalesce(new.followup_id, old.followup_id); total int; done int;
begin
  select count(*), count(*) filter (where is_resolved) into total, done from po_followup_issue where followup_id = fid;
  update po_followup set
    status = case when status = 'CANCELLED' then status when total > 0 and done = total then 'COMPLETE' when done > 0 then 'PARTIAL' else 'OPEN' end,
    completed_at = case when total > 0 and done = total then coalesce(completed_at, now()) else null end,
    updated_at = now()
  where id = fid;
  return null;
end $$;
drop trigger if exists trg_sync on po_followup_issue;
create trigger trg_sync after insert or update or delete on po_followup_issue for each row execute function sync_followup_status();

-- Tampilan publik: tanpa catatan internal; yang selesai hanya 7 hari terakhir (arsip otomatis)
create or replace view v_public_backlog as
select f.id, f.doc_type, f.doc_number, s.name as supplier, f.arrival_date, f.status, f.public_note,
  (current_date - f.arrival_date) as aging_days,
  coalesce((select jsonb_agg(jsonb_build_object('type', m.code, 'kg', i.weight_kg) order by m.sort_order)
    from po_followup_item i join material_type m on m.id = i.material_type_id where i.followup_id = f.id), '[]'::jsonb) as items,
  coalesce((select jsonb_agg(jsonb_build_object('type', x.issue_type, 'done', x.is_resolved))
    from po_followup_issue x where x.followup_id = f.id), '[]'::jsonb) as issues
from po_followup f join supplier s on s.id = f.supplier_id
where f.deleted_at is null
  and (f.status in ('OPEN','PARTIAL') or (f.status = 'COMPLETE' and f.completed_at > now() - interval '7 days'));

-- Keamanan: publik hanya boleh membaca view; hanya akun login (admin) yang boleh menulis
alter table supplier enable row level security;
alter table material_type enable row level security;
alter table po_followup enable row level security;
alter table po_followup_item enable row level security;
alter table po_followup_issue enable row level security;
do $$ declare t text; begin
  foreach t in array array['supplier','material_type','po_followup','po_followup_item','po_followup_issue'] loop
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all to authenticated using (true) with check (true)', t);
  end loop; end $$;
revoke all on supplier, material_type, po_followup, po_followup_item, po_followup_issue from anon;
grant select on v_public_backlog to anon, authenticated;

insert into material_type (code, name, sort_order) values
  ('MIXED','Mixed',1), ('FLAKE','Flake',2), ('PK','PK',3), ('BM','BM',4) on conflict (code) do nothing;
