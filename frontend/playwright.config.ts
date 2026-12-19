import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4178";

export default defineConfig({
  testDir: "./tests",
  use: { baseURL, serviceWorkers: "block", viewport: { width: 1280, height: 900 } },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4178 --strictPort",
    url: baseURL
  }
});
