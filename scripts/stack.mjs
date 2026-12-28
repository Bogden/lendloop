// Small helpers shared by the demo, the live tests and `npm run flow`.
import { execFile, execFileSync, spawn } from "node:child_process";
import { promisify } from "node:util";

export const project = "lendloop-demo";
const prefix = ["compose", "-p", project];

export function docker(...args) {
  return execFileSync("docker", [...prefix, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

// n8n has no port on this machine. Speak to it the way Convex does: from
// inside the private network. Returns the HTTP status.
export async function toN8n(path, headers, body) {
  const flags = Object.entries({
    "content-type": "application/json",
    ...headers,
  }).flatMap(([name, value]) => ["-H", name + ": " + value]);
  const { stdout } = await promisify(execFile)("docker", [
    ...prefix,
    "exec",
    "-T",
    "convex",
    "curl",
    "-sS",
    "-o",
    "/dev/null",
    "-w",
    "%{http_code}",
    "-m",
    "25",
    ...flags,
    "--data-raw",
    body,
    "http://n8n:5678" + path,
  ]);
  return Number(stdout);
}

export function run(bin, args, { env = {}, quiet = true, cwd } = {}) {
  return new Promise((done, fail) => {
    const child = spawn(bin, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", quiet ? "pipe" : "inherit", quiet ? "pipe" : "inherit"],
    });
    let output = "";
    child.stdout?.on("data", (part) => (output += part));
    child.stderr?.on("data", (part) => (output += part));
    child.once("error", fail);
    child.once("exit", (code) =>
      code === 0
        ? done(output)
        : fail(
            Error(
              [bin, ...args.slice(0, 3)].join(" ") +
                " failed.\n" +
                output.slice(-1500),
            ),
          ),
    );
  });
}
