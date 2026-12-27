import { sign } from "../lib/wire.ts";
export async function sweep(secret) {
  const path = "/webhook/lendloop-sweep";
  const payload = "{}";
  const response = await fetch("http://127.0.0.1:5678" + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(await sign(secret, path, payload)),
    },
    body: JSON.stringify({ payload }),
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (response.status !== 202)
    throw Error(
      "Daily workflow rejected the trigger (HTTP " + response.status + ").",
    );
}
