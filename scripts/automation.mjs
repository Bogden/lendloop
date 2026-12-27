import { resolve } from "node:path";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { inbound, outbound, site } from "../automation/export.mjs";

export function n8nSettings(home, encryptionKey) {
  return {
    N8N_USER_FOLDER: home,
    N8N_ENCRYPTION_KEY: encryptionKey,
    N8N_LISTEN_ADDRESS: "127.0.0.1",
    N8N_HOST: "127.0.0.1",
    N8N_PORT: "5678",
    N8N_PROTOCOL: "http",
    N8N_RUNNERS_BROKER_LISTEN_ADDRESS: "127.0.0.1",
    N8N_RUNNERS_BROKER_PORT: "5679",
    N8N_DIAGNOSTICS_ENABLED: "false",
    N8N_TEMPLATES_ENABLED: "false",
    N8N_VERSION_NOTIFICATIONS_ENABLED: "false",
    N8N_PERSONALIZATION_ENABLED: "false",
    N8N_BLOCK_ENV_ACCESS_IN_NODE: "true",
    NODE_FUNCTION_ALLOW_BUILTIN: "crypto",
    GENERIC_TIMEZONE: "UTC",
    N8N_COMMUNITY_PACKAGES_ENABLED: "false",
    N8N_PUBLIC_API_DISABLED: "true",
    N8N_DISABLE_UI: "true",
    N8N_LOG_LEVEL: "info",
    EXECUTIONS_DATA_SAVE_ON_SUCCESS: "none",
    EXECUTIONS_DATA_SAVE_ON_ERROR: "none",
    EXECUTIONS_DATA_SAVE_MANUAL_EXECUTIONS: "false",
  };
}

// Temporary files are private, never checked in or copied to proof.
export async function provision(
  run,
  dir,
  { events, callbacks },
  origin = site,
) {
  const tmp = mkdtempSync(resolve(dir, "import-"));
  try {
    const credentials = [
      [inbound, events],
      [outbound, callbacks],
    ].map(([ref, hmacSecret]) => ({
      ...ref,
      type: "crypto",
      data: { hmacSecret },
    }));
    const file = resolve(tmp, "credentials.json");
    writeFileSync(file, JSON.stringify(credentials), { mode: 0o600 });
    const folder = resolve(tmp, "flows");
    mkdirSync(folder);
    for (const name of readdirSync("automation/workflows").filter((name) =>
      name.endsWith(".json"),
    )) {
      const flow = readFileSync(resolve("automation/workflows", name), "utf8");
      writeFileSync(
        resolve(folder, name),
        flow.replaceAll(site + "/automation/", origin + "/automation/"),
      );
    }
    await run(["import:credentials", "--input=" + file]);
    await run(["import:workflow", "--separate", "--input=" + folder]);
    for (const id of [
      "llErrors00000001",
      "llEvents00000001",
      "llOverdue0000001",
    ])
      await run(["publish:workflow", "--id=" + id]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
