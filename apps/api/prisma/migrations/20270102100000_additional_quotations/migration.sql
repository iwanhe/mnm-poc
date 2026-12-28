-- Quotation tambahan untuk proyek yang sudah berjalan. Saat customer menerimanya, nilainya menambah
-- nilai kontrak proyek itu.
alter table sales.quotation add column additional_project_id uuid;
alter table sales.quotation add constraint quotation_additional_project_fk
  foreign key (organization_id, additional_project_id)
  references engineering.project (organization_id, id) on delete restrict on update restrict;
create index quotation_additional_project_ix
  on sales.quotation (organization_id, additional_project_id);

-- Setiap tambahan nilai kontrak beserta tanggalnya, supaya nilai kontrak pada suatu tanggal bisa
-- dihitung kembali.
create view engineering.contract_addition with (security_invoker = true) as
select q.additional_project_id as project_id, q.id as quotation_id, q.quotation_no,
       (q.responded_at at time zone 'Asia/Jakarta')::date as accepted_on,
       sum(round(i.qty * l.unit_price, 2)) as amount
  from sales.quotation q
  join sales.quotation_line l on l.quotation_id = q.id
  join sales.inquiry_line i on i.id = l.inquiry_line_id
 where q.additional_project_id is not null and q.status = 'ACCEPTED'
 group by q.id;
grant select on engineering.contract_addition to mbms_app;
