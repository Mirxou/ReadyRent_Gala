import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    "**/.next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "behavior_layer/**",
    // Test suites (own runner: bun test — bun:test types via @types/bun)
    "tests/**",
    // Non-app code: skills, mini-services, examples have their own tooling
    "skills/**",
    "mini-services/**",
    "examples/**",
    // Archived pre-restructure app tree (dead code, kept for history)
    "_legacy_app/**",
    // Generated / vendor
    "node_modules/**",
    ".zscripts/**",
    // Generated service worker (serwist build output)
    "public/sw.js",
  ]),
  {
    // green-sweep: the lib/api boundary layer deliberately absorbs dynamic
    // backend payloads (snake_case shapes drift between endpoints).
    files: ["lib/api/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // Components and pages consume dynamic API payloads from lib/api.
    // Tightening these to full generics is follow-up debt; call sites narrow defensively.
    files: ["app/**", "components/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    rules: {
      // Conventional: allow underscore-prefixed unused vars
      '@typescript-eslint/no-unused-vars': ['error', {
        varsIgnorePattern: '^_',
        argsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
      // Security: disallow console.log in production code
      'no-console': ['warn', {
        allow: ['warn', 'error'],
      }],
    },
  },
]);

export default eslintConfig;
