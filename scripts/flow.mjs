// Helpers for the running demo: turn n8n off and on, run the daily check, read
// the n8n log, or make a Clerk user an admin.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { docker, run } from "./stack.mjs";

const convex = (...args) =>
  run(resolve("node_modules/.bin/convex"), ["run", ...args], {
    env: {
      CONVEX_SELF_HOSTED_URL: "http://127.0.0.1:3210",
      CONVEX_SELF_HOSTED_ADMIN_KEY: JSON.parse(
        readFileSync(".review/current.json", "utf8"),
      ).admin,
    },
  });
const commands = {
  pause: () => docker("stop", "-t", "3", "n8n"),
  resume: () => docker("start", "n8n"),
  logs: () => docker("logs", "--tail", "60", "n8n"),
  sweep: () => convex("delivery:sweep"),
  admin: (user) => {
    if (!user?.startsWith("user_")) throw Error("Give the Clerk user ID.");
    return convex("members:setRole", JSON.stringify({ user, role: "admin" }));
  },
};
const command = commands[process.argv[2]];
if (!command) throw Error("Choose pause, resume, sweep, logs or admin.");
console.log((await command(process.argv[3])) || "Done.");
