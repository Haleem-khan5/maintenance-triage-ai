/** Lowercases and strips accents, so Spanish and English text can be matched with the same patterns. */
export const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’‘]/g, "'");
