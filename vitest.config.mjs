import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.{ts,mjs,js}", "tests/functions/**/*.test.{ts,mjs,js}"],
    passWithNoTests: true,
  },
});
