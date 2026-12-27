-- Berat timbang aval boleh lebih dari catatan stoknya (REQ-23.6). Untuk barang lain, yang diterima
-- tetap tidak bisa melebihi kiriman, karena stoknya tidak akan cukup.
alter table sales.delivery_line drop constraint delivery_line_qty_ck;
alter table sales.delivery_line add constraint delivery_line_qty_ck check (qty > 0 and qty_accepted >= 0);
