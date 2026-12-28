import { usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../convex/_generated/api";
import { ago, PageEnd } from "./common";

type Line = FunctionReturnType<typeof api.audit.list>["page"][number];

function sentence({ actor, action, tool, member, fields }: Line) {
  const who = { system: "LendLoop", operator: "The operator" }[actor] ?? actor;
  switch (action) {
    case "requested":
      return who + " asked to borrow " + tool + " from " + member;
    case "approved":
    case "declined":
      return who + " " + action + " " + member + "’s request for " + tool;
    case "withdrawn":
      return who + " withdrew a request for " + tool;
    case "cancelled":
      return who + " cancelled a loan of " + tool + ", " + member + " was told";
    case "expired":
      return who + " closed " + member + "’s unanswered request for " + tool;
    case "returned":
      return who + " recorded that " + member + " returned " + tool;
    case "listed":
      return who + " listed " + tool;
    case "edited":
      return who + " changed " + fields.join(" and ") + " of " + tool;
    case "removed":
      return (
        who + " removed " + (member === actor ? "" : member + "’s ") + tool
      );
    case "trusted":
      return who + " marked " + member + " as a Trusted Lender";
    case "untrusted":
      return who + " took the Trusted Lender mark from " + member;
    case "made admin":
    case "made user":
      return who + " " + action.replace("made ", "made " + member + " ");
    case "retried a notice":
      return who + " sent a notice to " + member + " again";
    case "ran the daily check":
      return who + " " + action;
  }
}

export function AuditLog({ now }: { now: number }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.audit.list,
    {},
    { initialNumItems: 40 },
  );
  return (
    <>
      <p className="hint">
        Every change, newest first. Lines are added with the change itself and
        nothing in the app can edit them.
      </p>
      <ol className="audit">
        {results.map((line) => (
          <li key={line.id}>
            <time dateTime={new Date(line.at).toISOString()}>
              {ago(line.at, now)}
            </time>
            <span>{sentence(line)}</span>
          </li>
        ))}
      </ol>
      <PageEnd status={status} loadMore={loadMore} empty={!results.length}>
        Nothing has happened yet.
      </PageEnd>
    </>
  );
}
