-- Bagian nilai kontrak per pekerjaan, dasar nilai klaim progres.
alter table engineering.wbs
  add column contract_amount numeric(18, 2) not null default 0,
  add constraint wbs_contract_amount_ck check (contract_amount >= 0);

create table engineering.progress_claim (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  claim_no text not null,
  status text not null default 'DRAFT',
  project_id uuid not null,
  claim_date date not null,
  description text not null,
  correction_reason text,
  gross_amount numeric(18, 2) not null default 0,
  retention_amount numeric(18, 2) not null default 0,
  bast_no text,
  bast_date date,
  created_by uuid not null,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint progress_claim_pkey primary key (id),
  constraint progress_claim_organization_id_uk unique (organization_id, id),
  constraint progress_claim_project_fk foreign key (organization_id, project_id)
    references engineering.project (organization_id, id) on delete restrict on update restrict,
  constraint progress_claim_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint progress_claim_status_ck check (status in ('DRAFT', 'SUBMITTED', 'REJECTED', 'CERTIFIED', 'ACCEPTED', 'CANCELLED')),
  constraint progress_claim_bast_ck check ((status = 'ACCEPTED') = (bast_no is not null and bast_date is not null))
);
create unique index progress_claim_claim_no_uk on engineering.progress_claim (organization_id, claim_no);
create index progress_claim_project_ix on engineering.progress_claim (organization_id, project_id);
create index progress_claim_created_by_ix on engineering.progress_claim (organization_id, created_by);
create index progress_claim_status_ix on engineering.progress_claim (organization_id, status);
call core.enable_organization_rls('engineering.progress_claim');
grant select, insert, update on engineering.progress_claim to mbms_app;

create table engineering.progress_claim_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  progress_claim_id uuid not null,
  wbs_id uuid not null,
  previous_pct numeric(5, 2) not null,
  pct numeric(5, 2) not null,
  amount numeric(18, 2) not null,
  constraint progress_claim_line_pkey primary key (id),
  constraint progress_claim_line_organization_id_uk unique (organization_id, id),
  constraint progress_claim_line_progress_claim_fk foreign key (organization_id, progress_claim_id)
    references engineering.progress_claim (organization_id, id) on delete restrict on update restrict,
  constraint progress_claim_line_wbs_fk foreign key (organization_id, wbs_id)
    references engineering.wbs (organization_id, id) on delete restrict on update restrict,
  constraint progress_claim_line_pct_ck check (pct between 0 and 100 and previous_pct between 0 and 100 and pct <> previous_pct)
);
create unique index progress_claim_line_wbs_uk on engineering.progress_claim_line (organization_id, progress_claim_id, wbs_id);
create index progress_claim_line_wbs_ix on engineering.progress_claim_line (organization_id, wbs_id);
call core.enable_organization_rls('engineering.progress_claim_line');
grant select, insert, update, delete on engineering.progress_claim_line to mbms_app;

create table engineering.progress_evidence (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  progress_claim_id uuid not null,
  kind text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null,
  sha256 text not null,
  storage_key uuid not null,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint progress_evidence_pkey primary key (id),
  constraint progress_evidence_organization_id_uk unique (organization_id, id),
  constraint progress_evidence_progress_claim_fk foreign key (organization_id, progress_claim_id)
    references engineering.progress_claim (organization_id, id) on delete restrict on update restrict,
  constraint progress_evidence_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint progress_evidence_kind_ck check (kind in ('PROGRESS', 'BAST')),
  constraint progress_evidence_mime_type_ck check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  constraint progress_evidence_size_ck check (size_bytes between 1 and 10485760)
);
create unique index progress_evidence_sha256_uk on engineering.progress_evidence (organization_id, progress_claim_id, sha256);
create index progress_evidence_created_by_ix on engineering.progress_evidence (organization_id, created_by);
call core.enable_organization_rls('engineering.progress_evidence');
grant select, insert, update, delete on engineering.progress_evidence to mbms_app;

-- Klaim yang sudah disetujui customer menjadi dasar tagihan, jadi tidak bisa diubah lagi.
create function engineering.protect_accepted_claim() returns trigger language plpgsql as $$
declare
  claim uuid := case when tg_op = 'DELETE' then old.progress_claim_id else new.progress_claim_id end;
begin
  if exists (select from engineering.progress_claim where id = claim and status = 'ACCEPTED') then
    raise exception 'Klaim yang sudah disetujui customer tidak bisa diubah';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger progress_claim_line_protect before insert or update or delete
  on engineering.progress_claim_line for each row execute function engineering.protect_accepted_claim();
create trigger progress_evidence_protect before insert or update or delete
  on engineering.progress_evidence for each row execute function engineering.protect_accepted_claim();
create function engineering.protect_accepted_claim_header() returns trigger language plpgsql as $$
begin
  raise exception 'Klaim yang sudah disetujui customer tidak bisa diubah';
end $$;
create trigger progress_claim_protect before update or delete on engineering.progress_claim
  for each row when (old.status = 'ACCEPTED')
  execute function engineering.protect_accepted_claim_header();
