import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

/**
 * Layer rules. Dependencies point inwards, so the business rules in src/domain can be read and
 * tested with no database, model or web framework.
 *
 *   app -> web -> services -> db | reading -> domain
 */
const layer = (folder, forbidden, why) => ({
  files: [`${folder}/**/*.{ts,tsx}`],
  rules: {
    "no-restricted-imports": ["error", { patterns: [{ regex: forbidden, message: why }] }],
  },
});

const from = (...layers) => `(^|/)(${layers.join("|")})(/|$)`;

export default tseslint.config(
  { ignores: [".next/**", "node_modules/**", "out/**", "next-env.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { plugins: { "react-hooks": reactHooks }, rules: reactHooks.configs.recommended.rules },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      eqeqeq: ["error", "always", { null: "ignore" }],
    },
  },
  { files: ["**/*.mjs"], languageOptions: { globals: { process: "readonly" } } },
  layer(
    "src/domain",
    `${from("db", "services", "reading", "ingest", "web", "app")}|^(pg|next|react)`,
    "src/domain holds pure business rules: no I/O, model, database or web code.",
  ),
  layer("src/reading", from("db", "services", "ingest", "web", "app"), "Reading messages depends only on the domain."),
  layer("src/db", from("services", "web", "app", "ingest", "reading"), "The data layer depends only on the domain."),
  layer("src/ingest", from("services", "web", "app", "reading"), "Ingestion depends on the domain and the database."),
  layer("src/services", from("web", "app"), "Services must not depend on the web app."),
  prettier,
);
