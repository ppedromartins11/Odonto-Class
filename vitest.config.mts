import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["{app,components,lib,scripts,tests}/**/*.{test,spec}.?(c|m)[jt]s?(x)"],
    exclude: ["tests/integration/**", "scripts/tmp/**", "node_modules/**", ".next/**"],
  },
});
