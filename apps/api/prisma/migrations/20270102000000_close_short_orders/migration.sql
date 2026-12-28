-- Alasan minta ditutup walau kirimannya kurang dari toleransi. Terisi selama menunggu Direktur, dan
-- tetap tersimpan setelah disetujui.
alter table sales.sales_order add column close_reason text;
alter table sales.sales_order add constraint sales_order_close_reason_ck
  check (close_reason is null or status in ('CONFIRMED', 'CLOSED'));
