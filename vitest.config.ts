import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The tests render the popup in jsdom; the stylesheet is not needed there, so Tailwind stays out.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
