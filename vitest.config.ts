import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// T001 skeleton only: test runner wiring for the skeleton smoke test.
// Golden tests (tests/golden) and E2E (playwright) are owned by later tasks.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
  },
});
