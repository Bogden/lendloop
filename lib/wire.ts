// MAC the exact UTF-8 payload. The webhook carries it as a string so n8n's
// JSON parser can't change whitespace, key order or escaping under our feet.
const bytes = new TextEncoder();

function input(path: string, time: string, payload: string) {
  return bytes.encode(["v1", "POST", path, time, payload].join("\n"));
}

function key(secret: string, use: KeyUsage) {
  if (secret.length < 32) throw Error("Missing or short integration key");
  return crypto.subtle.importKey(
    "raw",
    bytes.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [use],
  );
}

export async function sign(
  secret: string,
  path: string,
  payload: string,
  now = Date.now(),
) {
  const time = String(Math.floor(now / 1000));
  const mac = await crypto.subtle.sign(
    "HMAC",
    await key(secret, "sign"),
    input(path, time, payload),
  );
  const signature = [...new Uint8Array(mac)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return { "x-loop-time": time, "x-loop-signature": signature };
}

export async function verify(
  secret: string,
  path: string,
  payload: string,
  headers: Headers,
  now = Date.now(),
) {
  const time = headers.get("x-loop-time") ?? "";
  const hex = headers.get("x-loop-signature") ?? "";
  if (
    !/^\d{10}$/.test(time) ||
    !/^[a-f0-9]{64}$/.test(hex) ||
    Math.abs(Math.floor(now / 1000) - Number(time)) > 300
  )
    return false;
  const signature = new Uint8Array(
    hex.match(/../g)!.map((pair) => parseInt(pair, 16)),
  );
  return crypto.subtle.verify(
    "HMAC",
    await key(secret, "verify"),
    signature,
    input(path, time, payload),
  );
}
