// npm run demo          three fictional neighbors, no accounts
// npm run demo:clerk    the product itself, with the Clerk keys in .env.local
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { prepareReview } from "./identities.mjs";
import { docker, project, run } from "./stack.mjs";

const clerk = process.argv.includes("--clerk");
// Clerk's middleware rewrites to localhost. With any other hostname Next takes that
// for another server and proxies to itself until the request hangs.
const host = clerk ? "localhost" : "127.0.0.1";
const url = "http://" + host + ":3000";
const convexUrl = "http://127.0.0.1:3210";
const started = Date.now();
const say = (text) =>
  console.log("[" + Math.round((Date.now() - started) / 1000) + "s] " + text);
const secret = () => randomBytes(32).toString("hex");

process.umask(0o077);
const state = resolve(".review");
mkdirSync(state, { recursive: true });
let web, stopping;

async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  say("Stopping…");
  web?.kill("SIGTERM");
  // The project name belongs to this script, so are its volumes.
  await run("docker", [
    "compose",
    "-p",
    project,
    "down",
    "-v",
    "-t",
    "5",
  ]).catch(() => {});
  rmSync(resolve(state, "current.json"), { force: true });
  process.exit(code);
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => void stop());

async function requirements() {
  if (process.versions.node.split(".")[0] !== "24")
    throw Error("Use Node 24 (see .nvmrc). This is " + process.version + ".");
  await run("docker", ["info"]).catch(() => {
    throw Error("Docker is not running. Start Docker, then try again.");
  });
  await run("docker", ["compose", "-p", project, "down", "-v", "-t", "2"]);
  for (const port of [3000, 3210, 3211])
    await new Promise((done, fail) => {
      const probe = createServer();
      probe.once("error", () =>
        fail(Error("Port " + port + " is taken. Free it, then try again.")),
      );
      probe.listen(port, "127.0.0.1", () => probe.close(done));
    });
}

async function dependencies() {
  const lock = createHash("sha256")
    .update(readFileSync("package-lock.json"))
    .digest("hex");
  const stamp = resolve("node_modules", ".lendloop");
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === lock) return;
  say("Installing the app from its lockfile…");
  await run("npm", ["ci", "--no-fund", "--no-audit", "--loglevel=error"]);
  writeFileSync(stamp, lock);
}

async function ready(address, seconds = 60) {
  for (
    const end = Date.now() + seconds * 1000;
    Date.now() < end;
    await wait(300)
  )
    if (
      await fetch(address).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
  throw Error(
    address + " did not answer. Try: docker compose -p " + project + " logs",
  );
}

function clerkSettings() {
  const file = existsSync(".env.local")
    ? readFileSync(".env.local", "utf8")
    : "";
  const value = (name) =>
    file.match(new RegExp("^" + name + "=(.+)$", "m"))?.[1].trim();
  const issuer = value("CLERK_JWT_ISSUER_DOMAIN");
  if (
    !issuer ||
    !value("CLERK_SECRET_KEY") ||
    !value("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY")
  )
    throw Error(
      "Put the three Clerk values in .env.local first. The README says where they come from.",
    );
  return issuer;
}

async function main() {
  const issuer = clerk && clerkSettings();
  await requirements();
  const keys = { EVENT_SECRET: secret(), CALLBACK_SECRET: secret() };
  const env = { ...keys, N8N_ENCRYPTION_KEY: secret() };
  say(
    "Starting Convex and n8n in Docker. The first run downloads about 520 MB…",
  );
  await Promise.all([
    dependencies(),
    run("docker", ["compose", "-p", project, "up", "-d"], {
      env,
      quiet: false,
    }),
  ]);
  await ready(convexUrl + "/version");
  const admin = docker("exec", "-T", "convex", "./generate_admin_key.sh")
    .trim()
    .split("\n")
    .pop();
  const convex = (...args) =>
    run(resolve("node_modules/.bin/convex"), args, {
      cwd: resolve(clerk ? "." : "review"),
      env: {
        CONVEX_SELF_HOSTED_URL: convexUrl,
        CONVEX_SELF_HOSTED_ADMIN_KEY: admin,
      },
    });

  const tokens = clerk ? {} : prepareReview();
  const file = resolve(state, "settings.env");
  writeFileSync(
    file,
    Object.entries({
      ...keys,
      N8N_ORIGIN: "http://n8n:5678",
      ...(clerk && { CLERK_JWT_ISSUER_DOMAIN: issuer }),
    })
      .map(([name, value]) => name + "=" + value)
      .join("\n"),
  );
  say("Deploying the functions…");
  await convex("env", "set", "--from-file", file);
  rmSync(file);
  await convex("deploy", "--yes", "--typecheck", "disable");

  web = spawn(
    resolve("node_modules/.bin/next"),
    [
      "dev",
      ...(clerk ? [] : ["review"]),
      "--hostname",
      host,
      "--webpack",
    ],
    {
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1",
        NEXT_PUBLIC_CONVEX_URL: convexUrl,
        REVIEW_TOKENS: JSON.stringify(tokens),
      },
    },
  );
  web.once("exit", () => void stop(1));
  await ready(url);
  writeFileSync(
    resolve(state, "current.json"),
    JSON.stringify({ tokens, ...keys, admin }),
  );

  say("Waiting until n8n refuses an unsigned request…");
  await run("docker", ["compose", "-p", project, "up", "-d", "--wait"], {
    env,
  });
  if (!clerk) {
    await convex("run", "fixtures:load");
    await convex("run", "delivery:sweep");
  }
  say(
    "LendLoop is ready at " +
      url +
      (clerk ? "" : ". Choose Maya, Theo or Sam.") +
      " Ctrl+C stops and removes everything.",
  );
}
main().catch((error) => {
  console.error("\n" + error.message);
  void stop(1);
});
