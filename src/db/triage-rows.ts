/** Per-message decisions, stored as constrained columns. */
import type { Analysis } from "../domain/extraction";
import type { RequestDecision } from "../domain/triage/types";
import type { Db } from "./types";

const VENDOR_RESULTS: Record<string, string> = {
  "no eligible vendor": "none_eligible",
  "not determined": "not_determined",
  "not applicable": "not_applicable",
};

export async function saveTriageRow(db: Db, row: RequestDecision, analysis: Analysis) {
  const vendorResult = VENDOR_RESULTS[row.vendor] ?? "eligible";
  await db.query(
    `insert into request_triage (request_id, work_item_id, link_type, extraction, extraction_source, association_code,
       association_reason, request_type, type_reason, route_to, category, category_reason, urgency, urgency_reason,
       responsibility, responsibility_reason, link_reason, vendor_result, vendor_reason, approval_path, approval_reason,
       needs_human_review, review_reasons, owner_reply)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
    [
      row.requestId,
      row.workItemId,
      row.linkType,
      JSON.stringify(analysis),
      row.extractionSource,
      row.associationCode,
      row.associationReason,
      row.requestType,
      row.typeReason,
      row.routeTo,
      row.category,
      row.categoryReason,
      row.urgency,
      row.urgencyReason,
      row.responsibility,
      row.responsibilityReason,
      row.linkReason,
      vendorResult,
      row.vendorReason,
      row.approvalPath,
      row.approvalReason,
      row.needsHumanReview,
      row.reviewReasons,
      row.ownerReply,
    ],
  );
  if (vendorResult === "eligible") {
    const inserted = await db.query(
      "insert into request_triage_vendors select $1, id from vendors where name = any($2)",
      [row.requestId, row.vendor.split("; ")],
    );
    if (inserted.rowCount !== row.vendor.split("; ").length)
      throw new Error(`Could not match the vendors listed for ${row.requestId}`);
  }
}

/** Rebuilds the per-message decision from its columns. */
export async function loadTriageRows(
  db: Db,
  requestIds: string[] | null = null,
): Promise<(RequestDecision & { extraction: Analysis })[]> {
  const { rows } = await db.query(
    `select t.request_id as "requestId", t.association_code as "associationCode", t.association_reason as "associationReason",
       t.request_type as "requestType", t.type_reason as "typeReason", t.route_to as "routeTo", t.category,
       t.category_reason as "categoryReason", t.urgency, t.urgency_reason as "urgencyReason", t.responsibility,
       t.responsibility_reason as "responsibilityReason", t.work_item_id as "workItemId", t.link_type as "linkType",
       t.link_reason as "linkReason",
       case t.vendor_result when 'none_eligible' then 'no eligible vendor' when 'not_determined' then 'not determined'
         when 'not_applicable' then 'not applicable'
         else (select string_agg(v.name, '; ' order by v.name) from request_triage_vendors x join vendors v on v.id = x.vendor_id
               where x.request_id = t.request_id) end as vendor,
       t.vendor_reason as "vendorReason", t.approval_path as "approvalPath", t.approval_reason as "approvalReason",
       t.needs_human_review as "needsHumanReview", t.review_reasons as "reviewReasons", t.owner_reply as "ownerReply",
       t.extraction_source as "extractionSource", t.extraction
     from request_triage t where $1::text[] is null or t.request_id = any($1) order by t.request_id`,
    [requestIds],
  );
  return rows;
}

/** The saved readings, so the rules can be re-run without calling a model. */
export async function storedAnalyses(db: Db): Promise<Map<string, Analysis>> {
  const { rows } = await db.query("select request_id, extraction from request_triage");
  return new Map(rows.map((r) => [r.request_id, r.extraction]));
}
