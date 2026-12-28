import { clerkMiddleware } from "@clerk/nextjs/server";

const convex = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";

export default clerkMiddleware({
  // Only scripts with this page's nonce run, and only Convex and Clerk can be called.
  contentSecurityPolicy: {
    strict: true,
    directives: {
      "connect-src": [convex, convex.replace(/^http/, "ws")],
      "img-src": ["data:"],
      "base-uri": ["none"],
      "object-src": ["none"],
      "frame-ancestors": ["none"],
    },
  },
});
export const config = { matcher: ["/", "/api/:path*", "/__clerk/:path*"] };
