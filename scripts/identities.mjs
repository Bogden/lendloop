import { generateKeyPairSync, sign } from "node:crypto";
import { cpSync, copyFileSync, writeFileSync } from "node:fs";

export function prepareReview() {
  // Never add a second provider to the product. Give a temporary copy its own
  // public key. The private half dies here, before either server starts.
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const issuer = "https://review.lendloop.invalid";
  const header = { alg: "RS256", typ: "JWT", kid: "review" };
  const keys = [
    {
      ...publicKey.export({ format: "jwk" }),
      alg: header.alg,
      kid: header.kid,
      use: "sig",
    },
  ];
  const provider = {
    type: "customJwt",
    issuer,
    applicationID: "convex",
    algorithm: "RS256",
    jwks:
      "data:text/plain;charset=utf-8;base64," +
      Buffer.from(JSON.stringify({ keys })).toString("base64"),
  };
  cpSync("convex", "review/convex", { recursive: true });
  cpSync("lib", "review/lib", { recursive: true });
  copyFileSync("review/fixtures.ts", "review/convex/fixtures.ts");
  writeFileSync(
    "review/convex/auth.config.ts",
    "export default " + JSON.stringify({ providers: [provider] }) + ";\n",
  );
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const iat = Math.floor(Date.now() / 1000);
  return Object.fromEntries(
    ["Maya", "Theo", "Sam"].map((alias) => {
      const claims = {
        iat,
        exp: iat + 43200,
        iss: issuer,
        aud: "convex",
        sub: "review-" + alias,
        given_name: alias,
      };
      const data = encode(header) + "." + encode(claims);
      return [
        alias,
        data +
          "." +
          sign("RSA-SHA256", Buffer.from(data), privateKey).toString(
            "base64url",
          ),
      ];
    }),
  );
}
