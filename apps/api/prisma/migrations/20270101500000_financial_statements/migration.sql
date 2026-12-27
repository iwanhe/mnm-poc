-- Kelompok arus kas akun neraca. Kosong berarti menurut jenisnya: ekuitas pendanaan, selain itu operasi.
alter table finance.account add column cash_flow text;
alter table finance.account add constraint account_cash_flow_ck check (cash_flow is null
  or (type in ('ASSET', 'LIABILITY', 'EQUITY') and cash_flow in ('OPERATING', 'INVESTING', 'FINANCING')));
