/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The browser calls /api/payments/* and /api/webhooks/*; the dev server (and nginx in the
// container) forwards them, so the APIs need no CORS setup and no URL is baked into the build.
const paymentsApi = process.env.PAYMENTS_API_URL ?? "http://localhost:8000";
const webhookService = process.env.WEBHOOK_SERVICE_URL ?? "http://localhost:8001";

const proxy = {
  "/api/payments": {
    target: paymentsApi,
    rewrite: (path: string) => path.replace(/^\/api\/payments/, ""),
  },
  "/api/webhooks": {
    target: webhookService,
    rewrite: (path: string) => path.replace(/^\/api\/webhooks/, ""),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
