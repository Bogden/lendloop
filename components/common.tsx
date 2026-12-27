import {
  Bolt,
  Drill,
  Flower2,
  ChefHat,
  TentTree,
  Wrench,
  Box,
  RefreshCw,
} from "lucide-react";
import { ConvexError } from "convex/values";
import { useState, type ReactNode } from "react";
import type { Category } from "../lib/board";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../convex/_generated/api";

export type Tool = FunctionReturnType<typeof api.tools.list>["page"][number];
export type Loan = FunctionReturnType<typeof api.loans.list>["page"][number];

const symbols = {
  Garden: Flower2,
  Kitchen: ChefHat,
  Camping: TentTree,
  "Power tools": Drill,
  "Hand tools": Wrench,
  Other: Box,
};
export function SymbolTile({ category }: { category: Category }) {
  const Symbol = symbols[category] ?? Bolt;
  return (
    <span aria-hidden="true" className="tile" data-category={category}>
      <Symbol size={25} strokeWidth={1.8} />
    </span>
  );
}

export function Brand() {
  return (
    <a className="brand" href="/" aria-label="LendLoop home">
      <svg
        width="41"
        height="38"
        viewBox="0 0 44 40"
        fill="none"
        aria-hidden="true"
        stroke="currentColor"
        strokeWidth="4.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M13 25 7 25Q1 22 5 14L13 6Q21 -1 28 7L32 11" />
        <path d="M24 12h9V3" />
        <path d="M31 15h6q6 3 2 11l-8 8q-8 7-15-1l-4-4" stroke="#338069" />
        <path d="M20 28h-9v9" stroke="#338069" />
        <path d="m17 23 10-8" />
      </svg>
      LendLoop
    </a>
  );
}

export const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...(iso.slice(0, 4) !== String(new Date().getUTCFullYear())
      ? { year: "numeric" }
      : {}),
  }).format(new Date(iso));
export function rangeLabel({ start, end }: { start: string; end: string }) {
  return dateLabel(start) + (start === end ? "" : " to " + dateLabel(end));
}
export function ago(ms: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - ms) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60)
    return minutes === 1 ? "1 minute ago" : minutes + " minutes ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : hours + " hours ago";
  return hours < 48 ? "yesterday" : Math.floor(hours / 24) + " days ago";
}
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(task: () => Promise<unknown>, after?: () => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
      after?.();
    } catch (e) {
      setError(
        e instanceof ConvexError && typeof e.data === "string"
          ? e.data
          : "Could not save this change. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return {
    run,
    busy,
    error: error ? (
      <p role="alert" className="error">
        {error}
      </p>
    ) : null,
  };
}
export function PageEnd({
  status,
  loadMore,
  empty,
  children,
}: {
  status: string;
  loadMore: (count: number) => void;
  empty: boolean;
  children: ReactNode;
}) {
  if (status.startsWith("Loading"))
    return (
      <p className="loading" role="status">
        <RefreshCw size={17} />
        Loading…
      </p>
    );
  if (status === "CanLoadMore")
    return (
      <button className="subtle more" onClick={() => loadMore(24)}>
        Show more
      </button>
    );
  return empty ? <div className="empty">{children}</div> : null;
}
