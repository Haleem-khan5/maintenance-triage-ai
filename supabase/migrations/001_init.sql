-- HOA maintenance triage: normalized schema.
-- Money is integer cents. NULL means "unknown" and is never coerced to 0.

create table associations (
  code                 text primary key,
  name                 text not null,
  city                 text,
  unit_count           integer check (unit_count > 0),
  manager_limit_cents  bigint  check (manager_limit_cents >= 0)
);

create table association_streets (
  association_code text not null references associations(code) on delete cascade,
  street_key       text not null,
  primary key (association_code, street_key)
);

create table vendors (
  id                   text primary key,
  name                 text not null,
  phone                text,
  email                text,
  insurance_expires    date,
  insurance_status     text not null
    check (insurance_status in ('known','missing','conflicting')),
  check ((insurance_status = 'known') = (insurance_expires is not null))
);

create table vendor_trades (
  vendor_id text not null references vendors(id) on delete cascade,
  trade     text not null,
  primary key (vendor_id, trade)
);

create table vendor_cities (
  vendor_id text not null references vendors(id) on delete cascade,
  city      text not null,
  primary key (vendor_id, city)
);

-- Lineage: every raw vendor row and which canonical vendor it was merged into.
create table vendor_source_rows (
  source_row integer primary key,
  vendor_id  text not null references vendors(id) on delete cascade,
  raw        jsonb not null
);

create table requests (
  id                    text primary key,
  source_row            integer not null,
  received_at           timestamptz,
  channel               text,
  sender_name           text,
  sender_email          text,
  sender_phone          text,
  association_code      text references associations(code),
  association_code_raw  text,
  address               text,
  message               text not null default '',
  raw                   jsonb not null
);

create table estimates (
  id               text primary key,
  request_id       text references requests(id),
  request_ref_raw  text,
  vendor_id        text references vendors(id),
  vendor_name_raw  text,
  amount_cents     bigint check (amount_cents >= 0),
  estimate_date    date,
  description      text,
  raw              jsonb not null
);

create table data_issues (
  id          bigserial primary key,
  source_file text not null,
  source_row  integer not null,          -- 0 = file level
  field       text not null,
  raw_value   text not null default '',
  problem     text not null,
  resolution  text not null,
  unique (source_file, source_row, field, problem, raw_value)
);

-- Validated model output, keyed by a hash of (model, prompt version, input).
create table llm_cache (
  input_hash text primary key,
  model      text not null,
  output     jsonb not null,
  created_at timestamptz not null default now()
);

create table work_items (
  id                text primary key,
  kind              text not null check (kind in ('maintenance','routing_review')),
  facts             jsonb not null,      -- engine facts; manager overrides are replayed on top
  -- Current effective decision (derived from facts + work_item_actions).
  association_code  text references associations(code),
  category          text not null,
  urgency           text not null check (urgency in ('emergency','high','normal','low')),
  responsibility    text not null
    check (responsibility in ('association','owner','unclear','not_applicable')),
  approval_path     text not null
    check (approval_path in ('manager','board','emergency_dispatch','needs_human_review','none')),
  status            text not null check (status in ('open','needs_review','approved','closed')),
  decision          jsonb not null,
  opened_at         timestamptz,
  in_latest_run     boolean not null default true,
  updated_at        timestamptz not null default now()
);

create index work_items_queue on work_items (status, urgency, association_code);

create table request_triage (
  request_id    text primary key references requests(id) on delete cascade,
  work_item_id  text references work_items(id) on delete set null,
  link_type     text not null
    check (link_type in ('new','duplicate','follow_up','closure','none')),
  decision      jsonb not null,
  extraction    jsonb not null,          -- what the model / rules read, kept for audit
  extraction_source text not null check (extraction_source in ('llm','rules_fallback'))
);

-- Append-only audit log of everything a person did.
create table work_item_actions (
  id                bigserial primary key,
  work_item_id      text not null references work_items(id),
  action            text not null check (action in ('approve','override','close','reopen')),
  actor             text not null check (length(btrim(actor)) >= 2),
  note              text,
  field             text,
  old_value         text,
  new_value         text,
  vendor_id         text references vendors(id),
  board_reference   text,
  decision_signature text,
  created_at        timestamptz not null default now(),
  check (action <> 'override' or (field is not null and new_value is not null
         and length(btrim(coalesce(note,''))) > 0))
);

create function forbid_action_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'work_item_actions is append-only';
end $$;

create trigger work_item_actions_append_only
  before update or delete on work_item_actions
  for each row execute function forbid_action_mutation();

-- Supabase exposes the public schema over its REST API. RLS with no policies denies
-- anon/authenticated; the app and scripts connect as the database owner instead.
do $$
declare t text;
begin
  foreach t in array array['associations','association_streets','vendors','vendor_trades',
    'vendor_cities','vendor_source_rows','requests','estimates','data_issues','llm_cache',
    'work_items','request_triage','work_item_actions','schema_migrations']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
