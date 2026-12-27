alter table finance.fiscal_period add column reopen_reason text;

-- Baris buku besar beserta tanggalnya. Laba rugi dan biaya dibaca tanpa jurnal penutup tahunan,
-- supaya angkanya tidak menjadi nol setelah tahunnya ditutup.
create view finance.ledger_line with (security_invoker = true) as
select l.organization_id, l.id, l.journal_id, j.fiscal_period_id, j.journal_date,
       l.account_id, l.business_unit_id, l.department_id, l.wbs_id, l.debit, l.credit,
       l.debit - l.credit as amount,
       coalesce(o.source_type, j.source_type) = 'YEAR_CLOSING' as year_closing
  from finance.journal_line l
  join finance.journal j on j.id = l.journal_id
  left join finance.journal o on o.id = j.reversed_journal_id;
grant select on finance.ledger_line to mbms_app;
