// Railway Infrastructure as Code for the Mehamakor project (MEH-2955).
//
// One file for both environments. Every value below reproduces what each
// service's latest successful deploy ran with on 2026-12-07 (read from
// `railway deployment list --json` → meta.serviceManifest), which in turn came
// from railway.json / railway.backup-cron.json and the service settings.
//
// Variables are unmanaged: IaC never reads or writes them, so no secret lives here.
import { defineRailway, github, postgres, project, service, volume } from "railway/iac";

const REPO = "levismadar80-ship-it/FoodMamkor";

// railway.json (web) and railway.worker.json both use ON_FAILURE × 10.
const RESTART_ON_FAILURE = { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 10 } as const;

export default defineRailway((ctx) => {
  const isProduction = ctx.isEnvironment("production");
  const branch = isProduction ? "main" : "staging";

  const Postgres = postgres("Postgres", { region: "us-west2" });
  Postgres.networking = { privateNetworkEndpoint: "postgres", tcpProxies: { "5432": {} } };
  const postgresVolume = volume("postgres-volume", {
    alerts: { usage: { "100": {}, "80": {}, "95": {} } },
    allowOnlineResize: true,
    region: "us-west2",
    sizeMB: 500,
  });

  // Web backend — was railway.json.
  const FoodMamkor = service("FoodMamkor", {
    source: github(REPO, { branch, checkSuites: false, rootDirectory: "/" }),
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    // Staging holds an explicit empty start command; production has none. Keep each as it is.
    ...(isProduction ? {} : { start: "" }),
    healthcheck: "/health/readiness",
    healthcheckTimeout: 300,
    deploy: { ...RESTART_ON_FAILURE },
    replicas: { "us-west2": 1 },
    networking: { privateNetworkEndpoint: "foodmamkor" },
  });

  // Outbox worker — was railway.worker.json. No HTTP server (backend/app/worker.py),
  // so no healthcheck. The service has a different name in each environment.
  const outboxWorker = service(isProduction ? "outbox-worker-az6J" : "outbox-worker", {
    source: github(REPO, { branch, checkSuites: false, ...(isProduction ? { rootDirectory: "/" } : {}) }),
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    start: "python -u -m app.worker",
    deploy: { ...RESTART_ON_FAILURE },
    replicas: { "us-west2": 1 },
    ...(isProduction ? { networking: { privateNetworkEndpoint: "outbox-worker-az6j" } } : {}),
  });

  // Nightly DB backup — was railway.backup-cron.json. Production only.
  const backupCron = isProduction
    ? [
        service("backup-cron", {
          source: github(REPO, { branch, checkSuites: false }),
          build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile.cron" },
          deploy: { restartPolicyType: "NEVER", cronSchedule: "0 23 * * *" },
          replicas: { "us-west2": 1 },
        }),
      ]
    : [];

  return project("believable-tenderness", {
    variables: { managed: false },
    resources: [FoodMamkor, outboxWorker, ...backupCron, Postgres, postgresVolume],
  });
});
