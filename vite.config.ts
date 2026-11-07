import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// T001 skeleton only: build entry wiring, no business logic, no UI components.
export default defineConfig({
  plugins: [react()],
});
