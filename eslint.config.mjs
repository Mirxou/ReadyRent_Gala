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
    // SEC-VICTORY hygiene: dead `lib/api/**` override removed (layer deleted
    // in the sovereign migration). Path globs corrected to actual src/ roots
    // so the intended no-explicit-any relaxation actually applies.
    files: ["src/app/**", "src/components/**", "src/views/**", "src/shared/**"],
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
