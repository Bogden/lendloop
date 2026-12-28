import { usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../convex/_generated/api";
import { ago, PageEnd } from "./common";

type Line = FunctionReturnType<typeof api.audit.list>["page"][number];

function sentence({ actor, action, tool, member, own, fields }: Line) {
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
      return who + " removed " + (own ? "" : member + "’s ") + tool;
    case "trusted":
      return who + " marked " + member + " as a Trusted Lender";
    case "untrusted":
      return who + " took the Trusted Lender mark from " + member;
    case "made admin":
    case "made user":
      return who + " " + action.replace("made ", "made " + member + " ");
    case "retried a notice":
      return who + " sent a notice to " + member + " again";
    case "joined":
    case "asked for the daily check":
      return who + " " + action;
    case "renamed":
      return who + " is now called " + member;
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
        nothing in the app can edit them. The codes on the right tell two people
        with the same name apart.
      </p>
      <ol className="audit">
        {results.map((line) => (
          <li key={line.id}>
            <time dateTime={new Date(line.at).toISOString()}>
              {ago(line.at, now)}
            </time>
            <span>{sentence(line)}</span>
            <small>
              {[...new Set(line.codes)].filter(Boolean).join(" · ")}
            </small>
          </li>
        ))}
      </ol>
      <PageEnd status={status} loadMore={loadMore} empty={!results.length}>
        Nothing has happened yet.
      </PageEnd>
    </>
  );
}
