// Turn n8n off and on, run the daily check, or read the n8n log.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { docker, run } from "./stack.mjs";

const commands = {
  pause: () => docker("stop", "-t", "3", "n8n"),
  resume: () => docker("start", "n8n"),
  logs: () => docker("logs", "--tail", "60", "n8n"),
  sweep: () =>
    run(resolve("node_modules/.bin/convex"), ["run", "delivery:sweep"], {
      env: {
        CONVEX_SELF_HOSTED_URL: "http://127.0.0.1:3210",
        CONVEX_SELF_HOSTED_ADMIN_KEY: JSON.parse(
          readFileSync(".review/current.json", "utf8"),
        ).admin,
      },
    }),
};
const command = commands[process.argv[2]];
if (!command) throw Error("Choose pause, resume, sweep or logs.");
console.log((await command()) || "Done.");
