create table workflow.approval_instance (
  id               uuid not null default uuidv7(),
  organization_id  uuid not null,
  doc_type         text not null,
  doc_id           uuid not null,
  doc_no           text not null,
  title            text not null,
  amount           numeric(20, 2),
  -- Null untuk dokumen yang berlaku di semua BU, misalnya request item.
  business_unit_id uuid,
  status           text not null default 'PENDING',
  submitted_by     uuid not null,
  submitted_at     timestamptz(6) not null default current_timestamp,
  completed_at     timestamptz(6),
  constraint approval_instance_pkey primary key (id),
  constraint approval_instance_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint approval_instance_submitted_by_fk foreign key (organization_id, submitted_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint approval_instance_status_ck
    check (status in ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
  constraint approval_instance_completed_ck
    check ((status = 'PENDING') = (completed_at is null))
);
create unique index approval_instance_organization_id_uk
  on workflow.approval_instance (organization_id, id);
create index approval_instance_doc_ix
  on workflow.approval_instance (organization_id, doc_type, doc_id);
-- Satu dokumen hanya boleh punya satu pengajuan yang sedang berjalan.
create unique index approval_instance_open_uk
  on workflow.approval_instance (organization_id, doc_type, doc_id) where status = 'PENDING';

create table workflow.approval_step (
  id              uuid not null default uuidv7(),
  organization_id uuid not null,
  instance_id     uuid not null,
  level           integer not null,
  role_code       text not null,
  -- Diisi bila hanya orang ini (atau penggantinya) yang boleh memutuskan.
  assignee_id     uuid,
  status          text not null,
  acted_by        uuid,
  on_behalf_of    uuid,
  acted_at        timestamptz(6),
  note            text,
  constraint approval_step_pkey primary key (id),
  constraint approval_step_instance_fk foreign key (organization_id, instance_id)
    references workflow.approval_instance (organization_id, id)
    on delete restrict on update restrict,
  constraint approval_step_assignee_fk foreign key (organization_id, assignee_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint approval_step_acted_by_fk foreign key (organization_id, acted_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint approval_step_on_behalf_of_fk foreign key (organization_id, on_behalf_of)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint approval_step_level_ck check (level > 0),
  constraint approval_step_status_ck
    check (status in ('WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'SKIPPED')),
  constraint approval_step_acted_ck
    check ((status in ('APPROVED', 'REJECTED')) = (acted_by is not null and acted_at is not null)),
  constraint approval_step_reason_ck check (status <> 'REJECTED' or btrim(note) <> '')
);
create unique index approval_step_level_uk
  on workflow.approval_step (organization_id, instance_id, level);
create index approval_step_pending_ix
  on workflow.approval_step (organization_id, role_code) where status = 'PENDING';

create table workflow.approval_delegation (
  id              uuid not null default uuidv7(),
  organization_id uuid not null,
  delegator_id    uuid not null,
  delegate_id     uuid not null,
  starts_on       date not null,
  ends_on         date not null,
  created_at      timestamptz(6) not null default current_timestamp,
  revoked_at      timestamptz(6),
  constraint approval_delegation_pkey primary key (id),
  constraint approval_delegation_delegator_fk foreign key (organization_id, delegator_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint approval_delegation_delegate_fk foreign key (organization_id, delegate_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint approval_delegation_period_ck check (ends_on >= starts_on),
  constraint approval_delegation_self_ck check (delegator_id <> delegate_id)
);
create index approval_delegation_delegator_ix
  on workflow.approval_delegation (organization_id, delegator_id);
create index approval_delegation_delegate_ix
  on workflow.approval_delegation (organization_id, delegate_id);

-- Keputusan yang sudah diambil tidak bisa diubah, juga oleh kode aplikasi.
create function workflow.reject_decided_change() returns trigger
language plpgsql
as $$
begin
  raise exception 'APPROVAL_IMMUTABLE: % sudah %', tg_table_name, old.status;
end;
$$;
create trigger approval_instance_immutable before update on workflow.approval_instance
  for each row when (old.status <> 'PENDING') execute function workflow.reject_decided_change();
create trigger approval_step_immutable before update on workflow.approval_step
  for each row when (old.status not in ('WAITING', 'PENDING'))
  execute function workflow.reject_decided_change();

call core.enable_organization_rls('workflow.approval_instance');
call core.enable_organization_rls('workflow.approval_step');
call core.enable_organization_rls('workflow.approval_delegation');

grant select, insert, update
  on workflow.approval_instance, workflow.approval_step, workflow.approval_delegation to mbms_app;
