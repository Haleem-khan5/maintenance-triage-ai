import type { ColumnSpec } from "./table";

// Header aliases, matched after lowercasing and replacing punctuation with "_".
export const ASSOCIATION_COLUMNS: ColumnSpec = {
  code: {
    aliases: ["association_code", "assoc_code", "code", "hoa_code", "association_id", "assoc_id", "hoa_id"],
    required: true,
  },
  name: { aliases: ["association_name", "name", "assoc_name", "hoa_name", "community_name"], required: true },
  city: { aliases: ["city", "association_city", "town"], required: true },
  units: { aliases: ["unit_count", "units", "num_units", "number_of_units"] },
  streets: { aliases: ["streets", "street_names", "community_streets", "streets_in_community"], required: true },
  limit: {
    aliases: [
      "manager_approval_limit",
      "approval_limit",
      "manager_limit",
      "manager_spending_limit",
      "manager_approval_limit_usd",
      "spending_limit",
    ],
    required: true,
  },
};

export const VENDOR_COLUMNS: ColumnSpec = {
  name: { aliases: ["vendor_name", "name", "company", "company_name", "vendor"], required: true },
  trade: {
    aliases: ["trade", "trades", "service", "services", "service_type", "specialty", "category"],
    required: true,
  },
  phone: { aliases: ["phone", "phone_number", "contact_phone", "contact_number"] },
  email: { aliases: ["email", "contact_email", "email_address"] },
  cities: {
    aliases: [
      "cities_served",
      "service_cities",
      "cities",
      "service_area",
      "service_areas",
      "served_cities",
      "coverage_area",
    ],
    required: true,
  },
  insurance: {
    aliases: [
      "insurance_expiration_date",
      "insurance_expiration",
      "insurance_expires",
      "insurance_expiry",
      "insurance_exp",
      "insurance_exp_date",
      "coi_expiration",
      "coi_expires",
      "insurance_valid_until",
      "insured_until",
    ],
    required: true,
  },
};

export const REQUEST_COLUMNS: ColumnSpec = {
  id: {
    aliases: [
      "request_id",
      "id",
      "req_id",
      "message_id",
      "msg_id",
      "ticket_id",
      "reference",
      "request_number",
      "message_number",
      "msg_number",
      "ticket_number",
    ],
    required: true,
  },
  received: {
    aliases: ["received_at", "received", "received_time", "date_received", "timestamp", "datetime", "date"],
    required: true,
  },
  channel: { aliases: ["channel", "source"] },
  senderName: { aliases: ["sender_name", "sender", "from_name", "from", "name", "resident_name"] },
  senderEmail: { aliases: ["sender_email", "email", "from_email"] },
  senderPhone: { aliases: ["sender_phone", "phone", "from_phone"] },
  senderContact: { aliases: ["sender_contact", "contact", "contact_info"] },
  association: {
    aliases: ["association_code", "assoc_code", "association", "assoc", "hoa_code", "hoa"],
    required: true,
  },
  address: { aliases: ["address", "property_address", "unit_address", "street_address", "location"] },
  message: {
    aliases: [
      "message_text",
      "message",
      "body",
      "message_body",
      "text",
      "description",
      "content",
      "request_text",
      "details",
    ],
    required: true,
  },
};

export const ESTIMATE_COLUMNS: ColumnSpec = {
  id: { aliases: ["estimate_id", "id", "est_id"] },
  request: {
    aliases: ["request_id", "req_id", "request", "message_id", "msg_id", "related_request", "ticket_id"],
    required: true,
  },
  vendor: { aliases: ["vendor_name", "vendor", "company"], required: true },
  amount: { aliases: ["estimate_amount", "amount", "total", "cost", "estimate", "estimated_cost"], required: true },
  date: { aliases: ["estimate_date", "date", "received_at", "date_received", "submitted"] },
  description: { aliases: ["description", "scope", "notes", "details"] },
};
