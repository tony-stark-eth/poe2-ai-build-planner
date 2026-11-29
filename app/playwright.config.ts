import { defineConfig } from "@playwright/test";

// Runs against the built dist/ served by `vite preview`. Build first (build.sh e2e does).
// Fixed specs:  playwright test --grep-invert @live
// Live specs:   playwright test --grep @live --retries=2
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 30_000 },
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    browserName: "chromium",
    // headless Chromium has no GPU; PixiJS falls back to software rendering
    // api.github.com (the update check) is unreachable unless a spec routes it itself: no spec reaches GitHub for it
    launchOptions: {
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--host-resolver-rules=MAP api.github.com 127.0.0.1:9",
      ],
    },
  },
  webServer: {
    command: "npm run preview",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
  },
});
