// Lint rules for the app (browser ES modules) and its Node tooling/tests.
// Kept to rules that catch real bugs; formatting is Prettier's job.
import js from "@eslint/js";
import nounsanitized from "eslint-plugin-no-unsanitized";
import globals from "globals";

export default [
  { ignores: ["node_modules/**", "coverage/**", "data/**"] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: "module" },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-var": "error",
      "prefer-const": "error",
      "no-shadow": "error",
      "no-param-reassign": ["error", { props: false }],
      "no-implicit-coercion": "error",
      "no-return-assign": "error",
      "no-throw-literal": "error",
      "no-promise-executor-return": "error",
      "no-await-in-loop": "error",
      "require-atomic-updates": "error",
      "consistent-return": "error",
      "default-param-last": "error",
      "no-console": ["error", { allow: ["error", "warn"] }],
    },
  },
  {
    // Shipped to the browser: no Node globals, and no unsanitized HTML
    // sinks (innerHTML, insertAdjacentHTML, document.write…).
    files: ["src/**/*.js", "evals.js"],
    languageOptions: { globals: globals.browser },
    plugins: { "no-unsanitized": nounsanitized },
    rules: {
      "no-unsanitized/method": "error",
      "no-unsanitized/property": "error",
    },
  },
  {
    files: ["test/**/*.js", "scripts/**/*.{js,mjs}", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node } },
    rules: { "no-console": "off", "no-await-in-loop": "off" },
  },
];
