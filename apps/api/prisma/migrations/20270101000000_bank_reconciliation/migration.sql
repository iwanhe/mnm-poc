create table finance.bank_statement_import (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  bank_account_id uuid not null,
  file_name text not null,
  imported_rows integer not null,
  skipped_rows integer not null,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint bank_statement_import_pkey primary key (id),
  constraint bank_statement_import_organization_id_uk unique (organization_id, id),
  constraint bank_statement_import_bank_account_fk foreign key (organization_id, bank_account_id)
    references finance.bank_account (organization_id, id) on delete restrict on update restrict,
  constraint bank_statement_import_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict
);
create index bank_statement_import_bank_account_ix on finance.bank_statement_import (organization_id, bank_account_id);
create index bank_statement_import_created_by_ix on finance.bank_statement_import (organization_id, created_by);
call core.enable_organization_rls('finance.bank_statement_import');
grant select, insert on finance.bank_statement_import to mbms_app;

create table finance.bank_statement_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  bank_account_id uuid not null,
  bank_statement_import_id uuid not null,
  line_no integer not null,
  txn_date date not null,
  description text not null,
  reference text,
  -- Positif uang masuk, negatif uang keluar.
  amount numeric(18, 2) not null,
  balance numeric(18, 2),
  row_key text not null,
  constraint bank_statement_line_pkey primary key (id),
  constraint bank_statement_line_organization_id_uk unique (organization_id, id),
  constraint bank_statement_line_bank_account_fk foreign key (organization_id, bank_account_id)
    references finance.bank_account (organization_id, id) on delete restrict on update restrict,
  constraint bank_statement_line_bank_statement_import_fk foreign key (organization_id, bank_statement_import_id)
    references finance.bank_statement_import (organization_id, id) on delete restrict on update restrict,
  constraint bank_statement_line_amount_ck check (amount <> 0)
);
create unique index bank_statement_line_row_key_uk on finance.bank_statement_line (organization_id, bank_account_id, row_key);
create index bank_statement_line_bank_statement_import_ix on finance.bank_statement_line (organization_id, bank_statement_import_id);
create index bank_statement_line_txn_date_ix on finance.bank_statement_line (organization_id, bank_account_id, txn_date);
call core.enable_organization_rls('finance.bank_statement_line');
grant select, insert on finance.bank_statement_line to mbms_app;

create table finance.bank_match (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  bank_account_id uuid not null,
  automatic boolean not null default false,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint bank_match_pkey primary key (id),
  constraint bank_match_organization_id_uk unique (organization_id, id),
  constraint bank_match_bank_account_fk foreign key (organization_id, bank_account_id)
    references finance.bank_account (organization_id, id) on delete restrict on update restrict,
  constraint bank_match_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict
);
create index bank_match_bank_account_ix on finance.bank_match (organization_id, bank_account_id);
create index bank_match_created_by_ix on finance.bank_match (organization_id, created_by);
call core.enable_organization_rls('finance.bank_match');
grant select, insert, delete on finance.bank_match to mbms_app;

create table finance.bank_match_item (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  bank_match_id uuid not null,
  bank_statement_line_id uuid,
  journal_line_id uuid,
  constraint bank_match_item_pkey primary key (id),
  constraint bank_match_item_organization_id_uk unique (organization_id, id),
  constraint bank_match_item_bank_match_fk foreign key (organization_id, bank_match_id)
    references finance.bank_match (organization_id, id) on delete restrict on update restrict,
  constraint bank_match_item_bank_statement_line_fk foreign key (organization_id, bank_statement_line_id)
    references finance.bank_statement_line (organization_id, id) on delete restrict on update restrict,
  constraint bank_match_item_journal_line_fk foreign key (organization_id, journal_line_id)
    references finance.journal_line (organization_id, id) on delete restrict on update restrict,
  constraint bank_match_item_side_ck check (num_nonnulls(bank_statement_line_id, journal_line_id) = 1)
);
create unique index bank_match_item_statement_line_uk on finance.bank_match_item (organization_id, bank_statement_line_id);
create unique index bank_match_item_journal_line_uk on finance.bank_match_item (organization_id, journal_line_id);
create index bank_match_item_bank_match_ix on finance.bank_match_item (organization_id, bank_match_id);
call core.enable_organization_rls('finance.bank_match_item');
grant select, insert, delete on finance.bank_match_item to mbms_app;
