import type { NextConfig } from "next";
import { headers } from "./lib/headers";

export default {
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  headers,
} satisfies NextConfig;
