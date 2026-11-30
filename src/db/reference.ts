/** Associations, vendors and estimates, shaped for the business rules. */
import type { EstimateFact, Reference } from "../domain/work-item";
import type { Db } from "./types";

export async function loadReference(db: Db): Promise<Reference> {
  const associations = await db.query(
    `select a.code, a.name, a.city, a.manager_limit_cents as "managerLimitCents",
       coalesce(array_agg(s.street_key) filter (where s.street_key is not null), '{}') as streets
     from associations a left join association_streets s on s.association_code = a.code group by a.code order by a.code`,
  );
  const vendors = await db.query(
    `select v.id, v.name, v.insurance_expires as "insuranceExpires", v.insurance_status as "insuranceStatus",
       array(select trade from vendor_trades t where t.vendor_id = v.id order by 1) as trades,
       array(select city from vendor_cities c where c.vendor_id = v.id order by 1) as cities
     from vendors v order by v.id`,
  );
  return { associations: associations.rows, vendors: vendors.rows };
}

export async function loadEstimates(db: Db): Promise<(EstimateFact & { requestId: string | null })[]> {
  const { rows } = await db.query(
    `select e.id, e.request_id as "requestId", e.amount_cents as "amountCents", e.vendor_id as "vendorId",
       coalesce(v.name, e.vendor_name_raw) as "vendorName"
     from estimates e left join vendors v on v.id = e.vendor_id order by e.id`,
  );
  return rows;
}
