-- Decisions move from JSON blobs into constrained columns and tables; adds manager corrections and
-- a record of replies and notifications. Safe on an empty database and on one filled by 001.

-- ---------- per-message decisions ----------
alter table request_triage
  add column association_code      text references associations(code),
  add column association_reason    text,
  add column request_type          text,
  add column type_reason           text,
  add column route_to              text,
  add column category              text,
  add column category_reason       text,
  add column urgency               text,
  add column urgency_reason        text,
  add column responsibility        text,
  add column responsibility_reason text,
  add column link_reason           text,
  add column vendor_result         text,
  add column vendor_reason         text,
  add column approval_path         text,
  add column approval_reason       text,
  add column needs_human_review    boolean,
  add column review_reasons        text[],
  add column owner_reply           text;

update request_triage set
  association_code      = decision->>'associationCode',
  association_reason    = decision->>'associationReason',
  request_type          = decision->>'requestType',
  type_reason           = decision->>'typeReason',
  route_to              = decision->>'routeTo',
  category              = decision->>'category',
  category_reason       = decision->>'categoryReason',
  urgency               = decision->>'urgency',
  urgency_reason        = decision->>'urgencyReason',
  responsibility        = decision->>'responsibility',
  responsibility_reason = decision->>'responsibilityReason',
  link_reason           = decision->>'linkReason',
  vendor_result         = case decision->>'vendor'
                            when 'no eligible vendor' then 'none_eligible'
                            when 'not determined' then 'not_determined'
                            when 'not applicable' then 'not_applicable'
                            else 'eligible' end,
  vendor_reason         = decision->>'vendorReason',
  approval_path         = decision->>'approvalPath',
  approval_reason       = decision->>'approvalReason',
  needs_human_review    = (decision->>'needsHumanReview')::boolean,
  review_reasons        = array(select jsonb_array_elements_text(decision->'reviewReasons')),
  owner_reply           = decision->>'ownerReply';

create table request_triage_vendors (
  request_id text not null references request_triage(request_id) on delete cascade,
  vendor_id  text not null references vendors(id) on delete cascade,
  primary key (request_id, vendor_id)
);

insert into request_triage_vendors
select t.request_id, v.id
from request_triage t
join vendors v on v.name = any(string_to_array(t.decision->>'vendor', '; '));

alter table request_triage
  drop column decision,
  alter column association_reason set not null,
  alter column request_type set not null,
  alter column type_reason set not null,
  alter column route_to set not null,
  alter column category set not null,
  alter column category_reason set not null,
  alter column urgency set not null,
  alter column urgency_reason set not null,
  alter column responsibility set not null,
  alter column responsibility_reason set not null,
  alter column link_reason set not null,
  alter column vendor_result set not null,
  alter column vendor_reason set not null,
  alter column approval_path set not null,
  alter column approval_reason set not null,
  alter column needs_human_review set not null,
  alter column review_reasons set not null,
  add constraint triage_type check (request_type in
    ('maintenance','billing','architectural','rule_complaint','document_request','vendor_invoice','other')),
  add constraint triage_route_matches_type check (route_to = case request_type
    when 'maintenance' then 'maintenance_queue' when 'billing' then 'accounting'
    when 'architectural' then 'architectural_review' when 'rule_complaint' then 'compliance'
    when 'document_request' then 'records' when 'vendor_invoice' then 'accounts_payable'
    else 'manager_inbox' end),
  add constraint triage_urgency check (urgency in ('emergency','high','normal','low')),
  add constraint triage_responsibility check (responsibility in ('association','owner','unclear','not_applicable')),
  add constraint triage_vendor_result check (vendor_result in ('eligible','none_eligible','not_determined','not_applicable')),
  add constraint triage_approval check (approval_path in ('manager','board','emergency_dispatch','needs_human_review','none')),
  add constraint triage_flag_has_reason check (not needs_human_review or cardinality(review_reasons) > 0),
  add constraint triage_reasons_present check (
    btrim(association_reason) <> '' and btrim(type_reason) <> '' and btrim(category_reason) <> '' and
    btrim(urgency_reason) <> '' and btrim(responsibility_reason) <> '' and btrim(link_reason) <> '' and
    btrim(vendor_reason) <> '' and btrim(approval_reason) <> ''),
  add constraint triage_link_has_item check ((link_type = 'none') = (work_item_id is null));

-- ---------- current work-item decision ----------
alter table work_items add column estimate_cents bigint check (estimate_cents >= 0);
update work_items set estimate_cents = (decision->>'estimateCents')::bigint;

alter table work_items
  add constraint approval_needs_estimate check (approval_path not in ('manager','board') or estimate_cents is not null),
  add constraint emergency_dispatch_rule check
    (approval_path <> 'emergency_dispatch' or (urgency = 'emergency' and responsibility = 'association')),
  add constraint owner_never_dispatched check (responsibility <> 'owner' or approval_path = 'none');

create table work_item_vendors (
  work_item_id text not null references work_items(id) on delete cascade,
  vendor_id    text not null references vendors(id) on delete cascade,
  eligible     boolean not null,
  reason       text not null,
  primary key (work_item_id, vendor_id)
);

insert into work_item_vendors
select w.id, v.id, true, 'Trade matches, serves the city, insurance valid.'
from work_items w cross join lateral jsonb_array_elements(w.decision->'eligible') e
join vendors v on v.id = e->>'id';
insert into work_item_vendors
select w.id, v.id, false, r->>'why'
from work_items w cross join lateral jsonb_array_elements(w.decision->'rejected') r
join vendors v on v.name = r->>'name'
on conflict do nothing;

-- Business rule 4, enforced by the database itself. Created after the backfill, which only copies.
create function require_eligible_vendor() returns trigger language plpgsql as $$
begin
  if new.eligible and not exists (
    select 1
    from work_items w
    join associations a on a.code = w.association_code
    join vendors v on v.id = new.vendor_id
    join vendor_trades t on t.vendor_id = v.id and t.trade = w.category
    where w.id = new.work_item_id
      and w.responsibility = 'association'
      and v.insurance_status = 'known' and v.insurance_expires >= date '2026-11-01'
      and exists (select 1 from vendor_cities c
                  where c.vendor_id = v.id and (c.city = '*' or lower(c.city) = lower(a.city)))
  ) then
    raise exception 'vendor % is not eligible for work item %', new.vendor_id, new.work_item_id;
  end if;
  return new;
end $$;

create trigger work_item_vendors_eligibility before insert or update on work_item_vendors
  for each row execute function require_eligible_vendor();

create function require_approved_vendor_eligible() returns trigger language plpgsql as $$
begin
  if new.action = 'approve' and new.vendor_id is not null and not exists (
    select 1 from work_item_vendors
    where work_item_id = new.work_item_id and vendor_id = new.vendor_id and eligible
  ) then
    raise exception 'cannot approve ineligible vendor % on %', new.vendor_id, new.work_item_id;
  end if;
  return new;
end $$;

create trigger work_item_actions_vendor before insert on work_item_actions
  for each row execute function require_approved_vendor_eligible();

create table work_item_flags (
  work_item_id text not null references work_items(id) on delete cascade,
  severity     text not null check (severity in ('blocker','review')),
  position     integer not null,
  code         text,
  message      text not null check (btrim(message) <> ''),
  primary key (work_item_id, severity, position)
);

insert into work_item_flags
select w.id, 'blocker', b.n, null, b.message
from work_items w cross join lateral jsonb_array_elements_text(w.decision->'blockers') with ordinality b(message, n);
insert into work_item_flags
select w.id, 'review', f.n, f.value->>'code', f.value->>'message'
from work_items w cross join lateral jsonb_array_elements(w.decision->'flags') with ordinality f(value, n);

comment on column work_items.facts is 'Engine input for this item; manager overrides are replayed on top of it.';
comment on column work_items.decision is
  'Rendering snapshot, written in the same transaction as the columns, work_item_vendors and work_item_flags.';

-- ---------- manager corrections to individual messages ----------
create function forbid_mutation() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name;
end $$;

create table request_corrections (
  id         bigserial primary key,
  request_id text not null references requests(id),
  kind       text not null check (kind in ('set_type','link','split')),
  value      text,      -- set_type: the type; link: first message of the item it belongs to
  made_on    text not null,  -- work item the person was looking at (it may no longer exist, so no foreign key)
  actor      text not null check (length(btrim(actor)) >= 2),
  note       text not null check (btrim(note) <> ''),
  created_at timestamptz not null default now(),
  check ((kind = 'split') = (value is null)),
  check (kind <> 'set_type' or value in
    ('maintenance','billing','architectural','rule_complaint','document_request','vendor_invoice','other'))
);

create trigger request_corrections_append_only before update or delete on request_corrections
  for each row execute function forbid_mutation();

-- ---------- owner replies and manager notifications (recorded, never sent by this app) ----------
create table notifications (
  id         bigserial primary key,
  kind       text not null check (kind in ('owner_reply','manager_emergency')),
  request_id text not null references requests(id),
  recipient  text,                -- NULL: no contact on record
  body       text not null check (btrim(body) <> ''),
  status     text not null default 'not_sent' check (status in ('not_sent','sent_outside_app','withdrawn')),
  sent_by    text,
  sent_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (kind, request_id),
  check ((status = 'sent_outside_app') = (sent_by is not null and sent_at is not null))
);

do $$
declare t text;
begin
  foreach t in array array['request_triage_vendors','work_item_vendors','work_item_flags','request_corrections','notifications']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
