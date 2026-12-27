import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { sweep } from "./sweep.mjs";
const { events, dir } = JSON.parse(
  readFileSync(".review/current.json", "utf8"),
);
if (!dir.startsWith(resolve(".review") + "/run-"))
  throw Error("Run from the review checkout.");
const file = resolve(dir, "pause");
switch (process.argv[2]) {
  case "pause":
    writeFileSync(file, "");
    console.log("Stopping n8n. Watch the demo terminal.");
    break;
  case "resume":
    rmSync(file, { force: true });
    console.log("Starting n8n. Watch the demo terminal.");
    break;
  case "sweep":
    await sweep(events);
    console.log("Sweep accepted. Check All loans for completion.");
    break;
  default:
    throw Error("Choose pause, resume or sweep.");
}
