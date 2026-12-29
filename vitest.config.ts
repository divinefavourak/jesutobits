import { configDefaults, defineConfig } from "vitest/config";

// Checks the 2 s startup limit (NFR-002), so it must not compete with other tests for the CPU.
const STARTUP_TEST = "packages/runtime/test/stdio.test.ts";

export default defineConfig({
  plugins: [
    {
      // Migrations are .sql files imported as text, as esbuild does for the runtime bundle.
      name: "sql-as-text",
      transform(code, id) {
        if (id.endsWith(".sql"))
          return { code: `export default ${JSON.stringify(code)};`, map: null };
      },
    },
  ],
  test: {
    // Runtime integration tests spawn processes; keep their failures readable.
    testTimeout: 10_000,
    // Vitest empties CSS imports, `?raw` included; the Tailwind theme test reads this one.
    css: { include: [/styles[\\/]theme\.css/] },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: [
            "packages/*/src/**/*.test.ts",
            "packages/*/test/**/*.test.ts",
            "apps/*/src/**/*.test.ts",
            "apps/*/webview/src/**/*.test.ts",
            "scripts/**/*.test.mjs",
          ],
          exclude: [...configDefaults.exclude, STARTUP_TEST],
        },
      },
      {
        // Runs alone, after the other projects have finished.
        extends: true,
        test: { name: "startup", include: [STARTUP_TEST], sequence: { groupOrder: 1 } },
      },
      {
        // Agent panel components with Testing Library (TESTING_STRATEGY.md section 2).
        extends: true,
        test: {
          name: "components",
          include: ["apps/*/webview/src/**/*.test.tsx"],
          environment: "jsdom",
          setupFiles: ["apps/vscode-extension/webview/src/test/setup-components.ts"],
        },
      },
    ],
  },
});
