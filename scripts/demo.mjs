import { spawn } from "node:child_process";
import { randomBytes, createHash } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { prepareReview } from "./identities.mjs";
import { n8nSettings, provision } from "./automation.mjs";
import { sweep } from "./sweep.mjs";

if (
  process.env.NODE_ENV === "production" ||
  process.versions.node.split(".")[0] !== "24"
)
  throw Error("Run this local review in development with Node 24.");
process.umask(0o077);
const started = Date.now();
const say = (message) =>
  console.log(
    "[" + Math.round((Date.now() - started) / 1000) + "s] " + message,
  );
const token = () => randomBytes(32).toString("hex");
const base = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  TMPDIR: process.env.TMPDIR,
  NEXT_TELEMETRY_DISABLED: "1",
  DO_NOT_TRACK: "1",
  NPM_CONFIG_USERCONFIG: "/dev/null",
  npm_config_update_notifier: "false",
};
const state = resolve(".review");
mkdirSync(state, { recursive: true });
const sessions = new Set();
const dir = mkdtempSync(resolve(state, "run-"));
const fd = openSync(resolve(state, "services.log"), "w", 0o600);
const current = resolve(state, "current.json");
let stopping = false,
  ownSession = false;
async function stop(signal = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of sessions) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {}
  }
  for (let i = 0; i < 50 && sessions.size; i++) await wait(100);
  for (const child of sessions) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {}
  }
  if (ownSession) rmSync(current, { force: true });
  rmSync(dir, { recursive: true, force: true });
  say("Review stopped.");
  process.exit(signal);
}
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"])
  process.on(sig, () => void stop());

function launch(
  bin,
  args,
  { cwd = process.cwd(), env = {}, service = false } = {},
) {
  const child = spawn(bin, args, {
    cwd,
    env: { ...base, ...env },
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  sessions.add(child);
  child.once("exit", () => {
    sessions.delete(child);
    if (service && !stopping && !child.killed) {
      console.error(
        bin.split("/").pop() + " stopped. Check .review/services.log",
      );
      void stop(1);
    }
  });
  return child;
}
function run(bin, args, options) {
  return new Promise((resolve, reject) => {
    const child = launch(bin, args, options);
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0
        ? resolve()
        : reject(
            Error(bin.split("/").pop() + " failed. Check .review/services.log"),
          ),
    );
  });
}
async function install(folder, name) {
  const cwd = resolve(folder);
  const digest = createHash("sha256")
    .update(readFileSync(resolve(cwd, "package-lock.json")))
    .digest("hex");
  const stamp = resolve(cwd, "node_modules", ".lendloop");
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === digest) return;
  say("Installing " + name + " from the lockfile…");
  await run("npm", ["ci", "--no-fund", "--no-audit", "--loglevel=error"], {
    cwd,
  });
  writeFileSync(stamp, digest);
}
async function ready(url) {
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(10000) })).ok) return;
    } catch {}
    await wait(350);
  }
  throw Error("Timed out waiting for " + url + ". Check .review/services.log");
}

async function main() {
  for (const port of [3000, 3210, 3211, 5678, 5679]) {
    await new Promise((done, reject) => {
      const probe = createServer();
      probe.once("error", () =>
        reject(Error("Free loopback port " + port + " and try again.")),
      );
      probe.listen(port, "127.0.0.1", () => probe.close(done));
    });
  }
  await install(".", "the app");
  await install("automation/runner", "n8n");
  say("Starting the local Convex database…");
  const { backend } = await import("./backend.mjs");
  const db = await backend(token());
  const keys = { events: token(), callbacks: token() };
  const tokens = prepareReview();
  launch(db.bin, db.args, { cwd: dir, service: true });
  await ready("http://127.0.0.1:3210/version");
  const file = resolve(dir, "settings.env");
  writeFileSync(
    file,
    [
      "EVENT_SECRET=" + keys.events,
      "CALLBACK_SECRET=" + keys.callbacks,
      "N8N_ORIGIN=http://127.0.0.1:5678",
      "ADMIN_SUBJECT=review-Sam",
    ].join("\n"),
  );
  const convex = (args) =>
    run(resolve("node_modules/.bin/convex"), args, {
      cwd: resolve("review"),
      env: db.env,
    });
  await convex(["env", "set", "--from-file", file]);
  rmSync(file);
  await convex(["deploy", "--yes", "--typecheck", "disable"]);
  say("Loading signed workflows into local n8n…");
  const n8n = resolve("automation/runner/node_modules/.bin/n8n");
  const options = { env: n8nSettings(dir, token()) };
  await provision((args) => run(n8n, args, options), dir, keys);
  const paused = resolve(dir, "pause");
  let worker;
  async function startWorker() {
    // A workflow process crash must not take the board or its outbox down.
    const child = launch(n8n, ["start"], options);
    worker = child;
    child.once("exit", () => {
      if (stopping || child.killed) return;
      worker = null;
      writeFileSync(paused, "");
      say("n8n stopped unexpectedly. Check .review/services.log, then run npm run flow -- resume.");
    });
    await ready("http://127.0.0.1:5678/healthz/readiness");
    let test;
    // Readiness can precede registration of webhook routes.
    for (let i = 0; i < 40; i++) {
      test = await fetch("http://127.0.0.1:5678/webhook/lendloop-events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"payload":"{}"}',
      });
      if (test.status !== 404) break;
      await wait(350);
    }
    if (test.status !== 401)
      throw Error(
        "The webhook did not reject an unsigned probe. Check .review/services.log",
      );
    say("n8n is ready. Unsigned probe rejected (401).");
  }
  await startWorker();
  await convex(["run", "fixtures:load"]);
  await sweep(keys.events);
  say("Warming the board…");
  launch(
    resolve("node_modules/.bin/next"),
    ["dev", "review", "--hostname", "127.0.0.1", "--port", "3000", "--webpack"],
    { env: { REVIEW_TOKENS: JSON.stringify(tokens) }, service: true },
  );
  const url = "http://127.0.0.1:3000";
  await ready(url);
  ownSession = true;
  writeFileSync(current, JSON.stringify({ tokens, ...keys, dir }));
  say(
    "LendLoop is ready at " +
      url +
      " — choose Maya, Theo or Sam. Ctrl+C stops all three services.",
  );
  // Local filesystem switch for the outage drill. Never expose process controls over HTTP.
  while (!stopping) {
    await wait(300);
    if (existsSync(paused) && worker) {
      worker.kill("SIGTERM");
      await new Promise((done) => worker.once("exit", done));
      worker = null;
      say("n8n is offline.");
    } else if (!existsSync(paused) && !worker && !stopping) await startWorker();
  }
}
main().catch((error) => {
  if (!stopping) {
    console.error(error.message);
    void stop(1);
  }
});
