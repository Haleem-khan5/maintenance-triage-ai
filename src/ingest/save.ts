/** Writes a parsed data set in one transaction. Upserts on natural keys, so re-running changes nothing. */
import type pg from "pg";
import { inTransaction } from "../db/client";
import type { AssociationRecord } from "./datasets/associations";
import type { EstimateRecord } from "./datasets/estimates";
import type { RequestRecord } from "./datasets/requests";
import type { VendorData } from "./datasets/vendors";
import { IngestError } from "./errors";
import type { Issue } from "./issue-log";
import type { MappedRow } from "./table";

const TIMEZONE = "America/Los_Angeles";

export type ParsedDataSet = {
  associations: AssociationRecord[];
  vendorData: VendorData;
  vendorFileRows: MappedRow[];
  requests: RequestRecord[];
  estimates: EstimateRecord[];
  issues: Issue[];
};

export async function save(pool: pg.Pool, data: ParsedDataSet) {
  await inTransaction(pool, async (c) => {
    await c.query("select pg_advisory_xact_lock(724002)");
    await refuseDifferentDataSet(c, data.associations);
    await saveAssociations(c, data.associations);
    await saveVendors(c, data.vendorData, data.vendorFileRows);
    await saveRequests(c, data.requests);
    await saveEstimates(c, data.estimates);
    await removeStaleRows(c, data);
    await replaceIssueLog(c, data.issues);
  });
}

/** Mixing two data sets would let leftover records change real decisions. */
async function refuseDifferentDataSet(c: pg.PoolClient, associations: AssociationRecord[]) {
  const codes = associations.map((a) => a.code);
  const foreign = await c.query("select code from associations where code <> all($1)", [codes]);
  if (!foreign.rowCount) return;
  const others = foreign.rows.map((r) => r.code).join(", ");
  throw new IngestError(
    `This database already holds a different data set (associations ${others} are not in these files). ` +
      "Use a separate database, or if this is a disposable local one, run: npm run db:reset -- --yes",
  );
}

async function saveAssociations(c: pg.PoolClient, associations: AssociationRecord[]) {
  for (const a of associations) {
    await c.query(
      `insert into associations values ($1,$2,$3,$4,$5)
       on conflict (code) do update set name=$2, city=$3, unit_count=$4, manager_limit_cents=$5`,
      [a.code, a.name, a.city, a.units, a.limit],
    );
    await c.query("delete from association_streets where association_code=$1", [a.code]);
    for (const street of a.streets) {
      await c.query("insert into association_streets values ($1,$2)", [a.code, street]);
    }
  }
}

async function saveVendors(c: pg.PoolClient, { vendors }: VendorData, fileRows: MappedRow[]) {
  await c.query("delete from vendor_source_rows");
  for (const v of vendors) {
    await c.query(
      `insert into vendors values ($1,$2,$3,$4,$5,$6)
       on conflict (id) do update set name=$2, phone=$3, email=$4, insurance_expires=$5, insurance_status=$6`,
      [v.id, v.name, v.phone, v.email, v.insuranceExpires, v.insuranceStatus],
    );
    await c.query("delete from vendor_trades where vendor_id=$1", [v.id]);
    await c.query("delete from vendor_cities where vendor_id=$1", [v.id]);
    for (const trade of v.trades) await c.query("insert into vendor_trades values ($1,$2)", [v.id, trade]);
    for (const city of v.cities) await c.query("insert into vendor_cities values ($1,$2)", [v.id, city]);
    for (const sourceRow of v.sourceRows) {
      const { raw } = fileRows.find((row) => row.sourceRow === sourceRow)!;
      await c.query("insert into vendor_source_rows values ($1,$2,$3)", [sourceRow, v.id, raw]);
    }
  }
}

async function saveRequests(c: pg.PoolClient, requests: RequestRecord[]) {
  for (const r of requests) {
    // The only interpolated text is one of two fixed SQL fragments.
    const received = r.hasOffset ? "$3::timestamptz" : `($3::timestamp at time zone '${TIMEZONE}')`;
    await c.query(
      `insert into requests (id, source_row, received_at, channel, sender_name, sender_email, sender_phone,
         association_code, association_code_raw, address, message, raw, received_note)
       values ($1,$2,${received},$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       on conflict (id) do update set source_row=$2, received_at=excluded.received_at, channel=$4, sender_name=$5,
         sender_email=$6, sender_phone=$7, association_code=$8, association_code_raw=$9, address=$10,
         message=$11, raw=$12, received_note=$13`,
      [
        r.id,
        r.sourceRow,
        r.receivedLocal,
        r.channel,
        r.name,
        r.email,
        r.phone,
        r.code,
        r.codeRaw,
        r.address,
        r.message,
        r.raw,
        r.receivedNote,
      ],
    );
  }
}

async function saveEstimates(c: pg.PoolClient, estimates: EstimateRecord[]) {
  for (const e of estimates) {
    await c.query(
      `insert into estimates values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       on conflict (id) do update set request_id=$2, request_ref_raw=$3, vendor_id=$4, vendor_name_raw=$5,
         amount_cents=$6, estimate_date=$7, description=$8, raw=$9`,
      [e.id, e.requestId, e.ref, e.vendorId, e.vendorRaw, e.amount, e.date, e.description, e.raw],
    );
  }
}

/** Rows that left the files must not keep influencing eligibility or approvals. */
async function removeStaleRows(c: pg.PoolClient, { estimates, vendorData }: ParsedDataSet) {
  await c.query("delete from estimates where id <> all($1)", [estimates.map((e) => e.id)]);
  await c.query(
    `delete from vendors v where v.id <> all($1)
       and not exists (select 1 from work_item_actions a where a.vendor_id = v.id)`,
    [vendorData.vendors.map((v) => v.id)],
  );
}

/** The log describes the current files, so each load replaces it. */
async function replaceIssueLog(c: pg.PoolClient, issues: Issue[]) {
  await c.query("delete from data_issues");
  for (const i of issues) {
    await c.query(
      `insert into data_issues (source_file, source_row, field, raw_value, problem, resolution)
       values ($1,$2,$3,$4,$5,$6) on conflict do nothing`,
      [i.file, i.row, i.field, i.raw, i.problem, i.resolution],
    );
  }
}
