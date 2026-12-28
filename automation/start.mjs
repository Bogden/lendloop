// Entry point of the n8n container. Puts the two signing keys into n8n's
// encrypted credentials and loads the three workflows. The server itself runs
// with an environment that never held the keys.
import { execFile, spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { inbound, outbound, site } from "./export.mjs";

const {
  EVENT_SECRET: events,
  CALLBACK_SECRET: callbacks,
  N8N_ENCRYPTION_KEY: storage,
  CONVEX_SITE_URL: origin,
} = process.env;
const keys = [events, callbacks, storage];
if (keys.some((k) => !k || k.length < 32) || new Set(keys).size !== 3)
  throw Error(
    "Set EVENT_SECRET, CALLBACK_SECRET and N8N_ENCRYPTION_KEY to three different values of 32 characters or more.",
  );
if (
  new URL(origin).origin !== origin ||
  !(origin === site || origin.startsWith("https://"))
)
  throw Error(
    "CONVEX_SITE_URL must be " +
      site +
      " or an https origin without a trailing slash.",
  );

const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  NODE_PATH: process.env.NODE_PATH,
  N8N_ENCRYPTION_KEY: storage,
  N8N_DISABLE_UI: process.env.N8N_DISABLE_UI,
  N8N_SECURE_COOKIE: process.env.N8N_SECURE_COOKIE ?? "true",
  GENERIC_TIMEZONE: "UTC",
  // A Code node gets one built-in module and no environment.
  N8N_BLOCK_ENV_ACCESS_IN_NODE: "true",
  NODE_FUNCTION_ALLOW_BUILTIN: "crypto",
  // Nothing to install, nothing to call home to, no second API.
  N8N_COMMUNITY_PACKAGES_ENABLED: "false",
  N8N_PUBLIC_API_DISABLED: "true",
  N8N_DIAGNOSTICS_ENABLED: "false",
  N8N_TEMPLATES_ENABLED: "false",
  N8N_VERSION_NOTIFICATIONS_ENABLED: "false",
  N8N_PERSONALIZATION_ENABLED: "false",
  // Payloads are not kept. A failed run is reported to Convex instead.
  EXECUTIONS_DATA_SAVE_ON_SUCCESS: "none",
  EXECUTIONS_DATA_SAVE_ON_ERROR: "none",
  EXECUTIONS_DATA_SAVE_MANUAL_EXECUTIONS: "false",
};
const run = promisify(execFile);
const n8n = async (...args) =>
  console.log((await run("n8n", args, { env })).stdout.trim());

const folder = new URL("./workflows/", import.meta.url);
const flows = readdirSync(folder).map((name) => {
  const text = readFileSync(new URL(name, folder), "utf8");
  return [name, text.replaceAll(site + "/", origin + "/")];
});
// Load again only if a key, an address or a workflow changed.
const stamp = join(process.env.HOME, ".n8n", "lendloop.stamp");
const state = createHmac("sha256", storage)
  .update(JSON.stringify([events, callbacks, flows]))
  .digest("hex");
const current = existsSync(stamp) ? readFileSync(stamp, "utf8") : "";

const server = spawn("n8n", ["start"], { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => server.kill(signal));
let failed = false;
server.on("exit", (code) => process.exit(failed ? 1 : (code ?? 1)));

if (current !== state)
  await load().catch((error) => {
    console.error("Loading the workflows failed.", error.stdout, error);
    failed = true;
    server.kill("SIGTERM");
  });

// n8n 3 creates the key that encrypts credentials when its server first runs,
// so this waits for the server and then loads into it.
async function load() {
  const up = () =>
    fetch("http://127.0.0.1:5678/healthz/readiness").then(
      (response) => response.ok,
      () => false,
    );
  while (!(await up())) await wait(250);
  const tmp = mkdtempSync("/tmp/import-"); // a tmpfs, never the volume
  try {
    const credential = (slot, hmacSecret) => ({
      ...slot,
      type: "crypto",
      data: { hmacSecret },
    });
    const file = join(tmp, "credentials");
    writeFileSync(
      file,
      JSON.stringify([
        credential(inbound, events),
        credential(outbound, callbacks),
      ]),
      { mode: 0o600 },
    );
    await n8n("import:credentials", "--input=" + file);
    rmSync(file);
    for (const [name, text] of flows) writeFileSync(join(tmp, name), text);
    await n8n("import:workflow", "--separate", "--input=" + tmp);
    await Promise.all(
      flows.map(([, text]) =>
        n8n("publish:workflow", "--id=" + JSON.parse(text).id),
      ),
    );
    writeFileSync(stamp, state, { mode: 0o600 });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
