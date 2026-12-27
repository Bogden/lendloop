// The CLI's default local process binds 0.0.0.0. Run the same upstream
// release directly so both Convex ports stay on loopback.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import AdmZip from "adm-zip";

const version = "precompiled-2026-12-21-26984c6";
const digests = {
  "x86_64-unknown-linux-gnu":
    "8020335d94d53b349d02deacf1e1e40e8789609f8daf8454822f5e5cfd61773e",
  "aarch64-unknown-linux-gnu":
    "bb228c5c4645cc82b5ef0a59edb7ff3fd3649f23c8cbf0d18a27093f2bbd6b24",
  "x86_64-apple-darwin":
    "4935aa60628ed4dbb14456b1921f56589eb70adfe1e8c332c92ad74e27c52caf",
  "aarch64-apple-darwin":
    "8cd3d17bde397cea7fdd1e44e9ddba552c361b54491cdbd87f546044a6009f0a",
};

export async function backend(secret) {
  const arch = { arm64: "aarch64", x64: "x86_64" }[process.arch];
  const os = { linux: "unknown-linux-gnu", darwin: "apple-darwin" }[
    process.platform
  ];
  const platform = arch + "-" + os;
  if (!digests[platform])
    throw Error("Use Linux (glibc) or macOS, on x64 or arm64.");
  const file = "convex-local-backend-" + platform + ".zip";
  const archive = resolve(".review", version + "-" + file);
  const bin = resolve(".review", "convex-local-backend");
  if (!existsSync(archive)) {
    const response = await fetch(
      "https://github.com/convex/convex-backend/releases/download/" +
        version +
        "/" +
        file,
    );
    if (!response.ok)
      throw Error("Convex download failed with HTTP " + response.status);
    writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  }
  const bytes = readFileSync(archive);
  if (createHash("sha256").update(bytes).digest("hex") !== digests[platform])
    throw Error(
      "Convex archive failed integrity check. Remove " +
        archive +
        " before retrying.",
    );
  const binary = new AdmZip(bytes).readFile("convex-local-backend");
  if (!binary) throw Error("Missing Convex binary");
  writeFileSync(bin, binary, { mode: 0o700 });
  const identity = ["--instance-name", "lendloop", "--instance-secret", secret];
  const admin = execFileSync(bin, ["keygen", "admin-key", ...identity], {
    encoding: "utf8",
  }).trim();
  return {
    bin,
    args: [
      ...identity,
      "--interface",
      "127.0.0.1",
      "--port",
      "3210",
      "--site-proxy-port",
      "3211",
      "--disable-beacon",
    ],
    env: {
      CONVEX_AGENT_MODE: "anonymous",
      CONVEX_SELF_HOSTED_URL: "http://127.0.0.1:3210",
      CONVEX_SELF_HOSTED_ADMIN_KEY: admin,
    },
  };
}
