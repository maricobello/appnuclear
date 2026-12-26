import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/Link.tsx"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "next/link", message: "Use @/components/Link: sem pré-carregamento inútil e com barra de progresso." }] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // artefatos do OpenNext/wrangler (npm run cf:build / cf:preview)
    ".open-next/**",
    ".wrangler/**",
    // relatórios do Playwright (npm run test:e2e / test:live) e da cobertura (npm run test:coverage)
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "blob-report/**",
    "e2e/.tmp/**",
    // ABIs gerados por contracts/scripts/export-abi.ts
    "src/lib/web3/abi.ts",
  ]),
]);

export default eslintConfig;
