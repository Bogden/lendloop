import type { NextConfig } from "next";

export default {
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
} satisfies NextConfig;
