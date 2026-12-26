create schema if not exists finance;
grant usage on schema finance to mbms_app;

create table finance.account (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  code text not null,
  name text not null,
  type text not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint account_pkey primary key (id),
  constraint account_organization_id_uk unique (organization_id, id),
  constraint account_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint account_code_ck check (code ~ '^[A-Z0-9][A-Z0-9.-]{0,19}$'),
  constraint account_name_ck check (btrim(name) <> ''),
  constraint account_type_ck check (type in ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'))
);
create unique index account_code_uk on finance.account (organization_id, code);
call core.enable_organization_rls('finance.account');
grant select, insert, update on finance.account to mbms_app;

-- Satu baris per bulan, berlaku untuk semua BU.
create table finance.fiscal_period (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  -- Tanggal 1 bulan itu.
  month date not null,
  status text not null default 'OPEN',
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint fiscal_period_pkey primary key (id),
  constraint fiscal_period_organization_id_uk unique (organization_id, id),
  constraint fiscal_period_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint fiscal_period_month_ck check (extract(day from month) = 1),
  constraint fiscal_period_status_ck check (status in ('OPEN', 'CLOSED'))
);
create unique index fiscal_period_month_uk on finance.fiscal_period (organization_id, month);
call core.enable_organization_rls('finance.fiscal_period');
grant select, insert, update on finance.fiscal_period to mbms_app;

create table finance.journal (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  journal_no text not null,
  journal_date date not null,
  fiscal_period_id uuid not null,
  -- BU pemilik dokumen sumber. Setiap baris tetap membawa BU sendiri.
  business_unit_id uuid not null,
  description text not null,
  source_type text not null,
  source_id uuid not null,
  reversed_journal_id uuid,
  -- Total ikut disimpan, supaya baris tidak bisa ditambahkan belakangan.
  total numeric(18, 2) not null,
  created_by uuid not null,
  created_at timestamptz(6) not null default current_timestamp,
  constraint journal_pkey primary key (id),
  constraint journal_organization_id_uk unique (organization_id, id),
  constraint journal_fiscal_period_fk foreign key (organization_id, fiscal_period_id)
    references finance.fiscal_period (organization_id, id) on delete restrict on update restrict,
  constraint journal_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint journal_reversed_journal_fk foreign key (organization_id, reversed_journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint journal_created_by_fk foreign key (organization_id, created_by)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint journal_source_type_ck check (source_type ~ '^[A-Z_]{1,40}$'),
  constraint journal_total_ck check (total > 0)
);
create unique index journal_journal_no_uk on finance.journal (organization_id, journal_no);
create unique index journal_source_uk on finance.journal (organization_id, source_type, source_id);
create unique index journal_reversed_journal_uk on finance.journal (organization_id, reversed_journal_id);
create index journal_fiscal_period_ix on finance.journal (organization_id, fiscal_period_id);
create index journal_business_unit_ix on finance.journal (organization_id, business_unit_id);
create index journal_created_by_ix on finance.journal (organization_id, created_by);
create index journal_date_ix on finance.journal (organization_id, journal_date);
call core.enable_organization_rls('finance.journal');
grant select, insert on finance.journal to mbms_app;

create table finance.journal_line (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  journal_id uuid not null,
  line_no integer not null,
  account_id uuid not null,
  business_unit_id uuid not null,
  -- Cost center. Proyek dan Job menyusul bersama modulnya.
  department_id uuid,
  debit numeric(18, 2) not null default 0,
  credit numeric(18, 2) not null default 0,
  constraint journal_line_pkey primary key (id),
  constraint journal_line_organization_id_uk unique (organization_id, id),
  constraint journal_line_journal_fk foreign key (organization_id, journal_id)
    references finance.journal (organization_id, id) on delete restrict on update restrict,
  constraint journal_line_account_fk foreign key (organization_id, account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint journal_line_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint journal_line_department_fk foreign key (organization_id, department_id)
    references mdm.department (organization_id, id) on delete restrict on update restrict,
  constraint journal_line_amount_ck check (debit >= 0 and credit >= 0 and (debit > 0) <> (credit > 0))
);
create unique index journal_line_line_no_uk on finance.journal_line (organization_id, journal_id, line_no);
create index journal_line_account_ix on finance.journal_line (organization_id, account_id);
create index journal_line_business_unit_ix on finance.journal_line (organization_id, business_unit_id);
create index journal_line_department_ix on finance.journal_line (organization_id, department_id);
call core.enable_organization_rls('finance.journal_line');
grant select, insert on finance.journal_line to mbms_app;

create table finance.posting_rule (
  id uuid not null default uuidv7(),
  organization_id uuid not null,
  purpose text not null,
  -- Kosong berarti berlaku untuk semua. Yang paling khusus didahulukan.
  reason_code_id uuid,
  item_category_id uuid,
  business_unit_id uuid,
  account_id uuid not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz(6) not null default current_timestamp,
  updated_at timestamptz(6) not null default current_timestamp,
  constraint posting_rule_pkey primary key (id),
  constraint posting_rule_organization_id_uk unique (organization_id, id),
  constraint posting_rule_reason_code_fk foreign key (organization_id, reason_code_id)
    references mdm.reason_code (organization_id, id) on delete restrict on update restrict,
  constraint posting_rule_item_category_fk foreign key (organization_id, item_category_id)
    references mdm.item_category (organization_id, id) on delete restrict on update restrict,
  constraint posting_rule_business_unit_fk foreign key (organization_id, business_unit_id)
    references core.business_unit (organization_id, id) on delete restrict on update restrict,
  constraint posting_rule_account_fk foreign key (organization_id, account_id)
    references finance.account (organization_id, id) on delete restrict on update restrict,
  constraint posting_rule_purpose_ck check (purpose ~ '^[A-Z_]{1,40}$')
);
create unique index posting_rule_key_uk on finance.posting_rule (organization_id, purpose, reason_code_id, item_category_id, business_unit_id) nulls not distinct;
create index posting_rule_reason_code_ix on finance.posting_rule (organization_id, reason_code_id);
create index posting_rule_item_category_ix on finance.posting_rule (organization_id, item_category_id);
create index posting_rule_business_unit_ix on finance.posting_rule (organization_id, business_unit_id);
create index posting_rule_account_ix on finance.posting_rule (organization_id, account_id);
call core.enable_organization_rls('finance.posting_rule');
grant select, insert, update on finance.posting_rule to mbms_app;

-- Lapis terakhir di database; pesan untuk user datang dari JournalService.
create function finance.check_journal_period() returns trigger
language plpgsql
as $$
begin
  -- Kunci ini membuat penutupan periode menunggu jurnal yang sedang ditulis, dan sebaliknya.
  perform 1 from finance.fiscal_period
    where organization_id = new.organization_id and id = new.fiscal_period_id
      and month = date_trunc('month', new.journal_date)::date and status = 'OPEN'
    for share;
  if not found then
    raise exception 'PERIOD_CLOSED: % tidak berada di periode terbuka', new.journal_date;
  end if;
  return new;
end;
$$;
create trigger journal_period before insert on finance.journal
  for each row execute function finance.check_journal_period();

-- Diperiksa saat commit, setelah semua baris ditulis.
create function finance.check_journal_balance() returns trigger
language plpgsql
as $$
declare
  target uuid := case tg_table_name when 'journal' then new.id
                 else (to_jsonb(new) ->> 'journal_id')::uuid end;
begin
  if not exists (
    select 1
      from finance.journal j
      join finance.journal_line l on l.organization_id = j.organization_id and l.journal_id = j.id
     where j.organization_id = new.organization_id and j.id = target
     group by j.id
    having sum(l.debit) = j.total and sum(l.credit) = j.total
  ) then
    raise exception 'JOURNAL_UNBALANCED: jurnal % tidak seimbang atau barisnya berubah', target;
  end if;
  return null;
end;
$$;
create constraint trigger journal_balance after insert on finance.journal
  deferrable initially deferred
  for each row execute function finance.check_journal_balance();
create constraint trigger journal_line_balance after insert on finance.journal_line
  deferrable initially deferred
  for each row execute function finance.check_journal_balance();

-- Berlaku juga untuk pemilik tabel, bukan hanya untuk aplikasi.
create function core.reject_change() returns trigger
language plpgsql
as $$
begin
  raise exception 'IMMUTABLE: % tidak bisa diubah atau dihapus', tg_table_name;
end;
$$;
create trigger journal_immutable before update or delete on finance.journal
  for each row execute function core.reject_change();
create trigger journal_line_immutable before update or delete on finance.journal_line
  for each row execute function core.reject_change();
