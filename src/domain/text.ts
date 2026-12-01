const DESK_SENDER = /^(front ?desk|office|reception|staff)\b/i;

/** A note typed by the front desk, including labels such as "Front desk (call)". The desk is not the sender. */
export const isDeskSender = (name: string | null) => DESK_SENDER.test(name?.trim() ?? "");

/** Lowercases and strips accents, so Spanish and English text can be matched with the same patterns. */
export const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’‘]/g, "'");
