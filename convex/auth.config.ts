import type { AuthConfig } from "convex/server";

// The product trusts one Clerk issuer and only the convex audience.
const domain = process.env.CLERK_JWT_ISSUER_DOMAIN;
if (!domain?.startsWith("https://"))
  throw Error("Set CLERK_JWT_ISSUER_DOMAIN to your Clerk issuer.");
export default {
  providers: [{ domain, applicationID: "convex" }],
} satisfies AuthConfig;
