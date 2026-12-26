create table core.app_user (
  id                   uuid not null default uuidv7(),
  organization_id      uuid not null,
  username             text not null,
  display_name         text not null,
  password_hash        text not null,
  must_change_password boolean not null default true,
  active               boolean not null default true,
  failed_login_count   integer not null default 0,
  locked_until         timestamptz(6),
  version              integer not null default 1,
  created_at           timestamptz(6) not null default current_timestamp,
  updated_at           timestamptz(6) not null default current_timestamp,
  constraint app_user_pkey primary key (id),
  constraint app_user_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint app_user_username_ck check (username ~ '^[a-z0-9._-]{3,50}$'),
  constraint app_user_display_name_ck check (btrim(display_name) <> ''),
  constraint app_user_password_hash_ck check (password_hash like '$argon2id$%')
);
create unique index app_user_username_uk on core.app_user (organization_id, username);
create unique index app_user_organization_id_uk on core.app_user (organization_id, id);

create table core.session (
  id              uuid not null default uuidv7(),
  organization_id uuid not null,
  user_id         uuid not null,
  token_hash      bytea not null,
  created_at      timestamptz(6) not null default current_timestamp,
  last_seen_at    timestamptz(6) not null default current_timestamp,
  expires_at      timestamptz(6) not null,
  constraint session_pkey primary key (id),
  constraint session_user_fk foreign key (organization_id, user_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict,
  constraint session_token_hash_ck check (octet_length(token_hash) = 32)
);
create unique index session_token_hash_uk on core.session (token_hash);
create index session_user_ix on core.session (organization_id, user_id);

create table audit.event (
  id              uuid not null default uuidv7(),
  organization_id uuid not null,
  occurred_at     timestamptz(6) not null default current_timestamp,
  action          text not null,
  actor_user_id   uuid,
  entity_type     text,
  entity_id       uuid,
  details         jsonb not null default '{}',
  ip              inet,
  correlation_id  uuid not null,
  constraint event_pkey primary key (id),
  constraint event_organization_fk foreign key (organization_id)
    references core.organization (id) on delete restrict on update restrict,
  constraint event_actor_fk foreign key (organization_id, actor_user_id)
    references core.app_user (organization_id, id) on delete restrict on update restrict
);
create index event_occurred_ix on audit.event (organization_id, occurred_at);
-- Dipakai untuk menghitung login gagal per alamat IP.
create index event_action_ip_ix on audit.event (organization_id, action, ip, occurred_at);

call core.enable_organization_rls('core.app_user');
call core.enable_organization_rls('core.session');
call core.enable_organization_rls('audit.event');

grant select, insert, update on core.app_user to mbms_app;
grant select, insert, update, delete on core.session to mbms_app;
-- Audit hanya bisa ditambah, tidak bisa diubah atau dihapus.
grant select, insert on audit.event to mbms_app;
