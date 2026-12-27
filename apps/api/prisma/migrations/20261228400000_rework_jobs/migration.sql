alter table production.job add column origin_job_id uuid, add column rework_lot_id uuid,
  add constraint job_origin_job_fk foreign key (organization_id, origin_job_id)
    references production.job (organization_id, id) on delete restrict on update restrict,
  add constraint job_rework_lot_fk foreign key (organization_id, rework_lot_id)
    references inventory.item_lot (organization_id, id) on delete restrict on update restrict,
  add constraint job_rework_ck check (
    (type = 'REWORK') = (rework_lot_id is not null)
    and (rework_lot_id is null) = (origin_job_id is null));
create index job_origin_job_ix on production.job (organization_id, origin_job_id);
create index job_rework_lot_ix on production.job (organization_id, rework_lot_id);
-- Satu lot dikerjakan ulang oleh satu Job pada satu waktu.
create unique index job_rework_open_uk on production.job (organization_id, rework_lot_id)
  where status not in ('COMPLETED', 'CLOSED', 'CANCELLED');
