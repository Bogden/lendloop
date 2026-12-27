// Run only in the dedicated Compose service. Shares the same offline CLI
// provisioning and environment allowlist as the account-free review.
import { spawn, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { provision, n8nSettings } from "./automation.mjs";

const {
  EVENT_SECRET: events,
  CALLBACK_SECRET: callbacks,
  N8N_ENCRYPTION_KEY: key,
  CONVEX_SITE_URL: origin,
} = process.env;
if (
  [events, callbacks, key].some((v) => !v || v.length < 32) ||
  new Set([events, callbacks, key]).size !== 3
)
  throw Error("Provide three independent secrets of at least 32 characters.");
const url = new URL(origin);
if (
  url.origin !== origin ||
  (url.protocol !== "https:" && origin !== "http://127.0.0.1:3211")
)
  throw Error(
    "CONVEX_SITE_URL must be an HTTPS origin or local Convex site, with no trailing slash.",
  );

const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  ...n8nSettings(process.env.HOME, key),
};
await provision(
  (args) => execFileSync("n8n", args, { env, stdio: "inherit" }),
  tmpdir(),
  { events, callbacks },
  origin,
);
const server = spawn("n8n", ["start"], { env, stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => server.kill(sig));
server.on("exit", (code) => process.exit(code ?? 1));
