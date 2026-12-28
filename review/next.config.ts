import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import type { NextConfig } from "next";
import { headers } from "../lib/headers";
export default function config(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER)
    throw Error("This fixture only runs under next dev.");
  return {
    devIndicators: false,
    poweredByHeader: false,
    headers,
    agentRules: false,
    experimental: { agentUpgrade: false },
  };
}
