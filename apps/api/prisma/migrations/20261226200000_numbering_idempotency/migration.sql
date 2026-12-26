create table core.doc_sequence (
  organization_id uuid not null,
  bu_code         text not null,
  doc_type        text not null,
  period          text not null,
  last_no         integer not null,
  constraint doc_sequence_pkey primary key (organization_id, bu_code, doc_type, period),
  constraint doc_sequence_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint doc_sequence_period_ck check (period ~ '^[0-9]{4}$'),
  constraint doc_sequence_last_no_ck check (last_no > 0)
);

create table integration.idempotency_key (
  organization_id uuid not null,
  user_id         uuid not null,
  operation       text not null,
  key             text not null,
  request_hash    bytea not null,
  -- Null hanya selama transaksi pertama berjalan; tidak pernah terlihat transaksi lain.
  response        jsonb,
  created_at      timestamptz(6) not null default current_timestamp,
  constraint idempotency_key_pkey primary key (organization_id, user_id, operation, key),
  constraint idempotency_key_user_fk foreign key (organization_id, user_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint idempotency_key_hash_ck check (octet_length(request_hash) = 32)
);

call core.enable_organization_rls('core.doc_sequence');
call core.enable_organization_rls('integration.idempotency_key');

grant select, insert, update on core.doc_sequence, integration.idempotency_key to mbms_app;
