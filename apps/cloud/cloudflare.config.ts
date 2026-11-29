import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  accountId: "52ed3eb4e7e38e5b4114b0009536fb64",
  worker: defineWorker({
    name: "webintel-cloud",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-11-29",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      MYBROWSER: bindings.browser(),
      ARTIFACTS_R2: bindings.r2({ name: "webintel-store" }),
      DB: bindings.d1({
        id: "096cd281-d2c2-4074-ac99-c45f200c4c86",
        name: "webintel-db",
      }),
    },
  }),
});
