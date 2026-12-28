import { useState, type FormEvent } from "react";
import { useMutation, usePaginatedQuery } from "convex/react";
import {
  BadgeCheck,
  ChevronDown,
  Pencil,
  SlidersHorizontal,
  Trash2,
  ShieldCheck,
} from "lucide-react";
import { api } from "../convex/_generated/api";
import {
  categories,
  conditions,
  offset,
  type Category,
  type Condition,
} from "../lib/board";
import { Dialog } from "./Dialog";
import {
  dateLabel,
  PageEnd,
  rangeLabel,
  SymbolTile,
  useTask,
  type Tool,
} from "./common";

export type Panel =
  | { kind: "new" }
  | { kind: "edit" | "remove" | "request" | "trust"; tool: Tool };
type ListProps = {
  mine: boolean;
  admin: boolean;
  today: string;
  open: (panel: Panel) => void;
};
function Availability({ tool }: { tool: Tool }) {
  const { availability, booking } = tool;
  return (
    <div className="availability">
      <span className={"status " + availability}>
        {availability === "overdue"
          ? "Awaiting return"
          : availability === "out"
            ? "On loan"
            : "Available"}
      </span>
      {booking && (
        <small>
          {availability === "out"
            ? "Due " + dateLabel(booking.end)
            : "Booked " + rangeLabel(booking)}
        </small>
      )}
    </div>
  );
}

export function Listings({ mine, admin, today, open }: ListProps) {
  const [category, setCategory] = useState<Category | "">("");
  const { results, status, loadMore } = usePaginatedQuery(
    api.tools.list,
    { mine, category: category || undefined, refreshDay: today },
    { initialNumItems: 24 },
  );
  return (
    <>
      {!mine && (
        <div className="filter">
          <label>
            <SlidersHorizontal size={17} aria-hidden />
            <select
              aria-label="Filter by category"
              value={category}
              onChange={(e) => setCategory(e.target.value as Category | "")}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <ChevronDown size={16} aria-hidden />
          </label>
          {category && (
            <button className="plain" onClick={() => setCategory("")}>
              Clear filter
            </button>
          )}
        </div>
      )}
      <ul className="rows">
        {results.map((tool) => (
          <li key={tool.id} className="listing">
            <SymbolTile category={tool.category} />
            <div className="details">
              <h2>{tool.name}</h2>
              <div className="meta">
                <span>{tool.category}</span>
                <span>{tool.condition}</span>
                <span>{tool.mine ? "Yours" : tool.alias}</span>
                {tool.trusted && (
                  <span className="trusted">
                    <BadgeCheck size={15} />
                    Trusted Lender
                  </span>
                )}
              </div>
              <p>{tool.description}</p>
            </div>
            <Availability tool={tool} />
            <div className="actions">
              {tool.mine ? (
                <button
                  className="subtle"
                  onClick={() => open({ kind: "edit", tool })}
                >
                  <Pencil size={15} />
                  Edit
                </button>
              ) : (
                <button
                  className="secondary"
                  disabled={tool.availability === "overdue"}
                  onClick={() => open({ kind: "request", tool })}
                >
                  Request
                </button>
              )}
              {admin && !tool.mine && (
                <button
                  className="icon"
                  aria-label={"Manage trust for " + tool.alias}
                  title="Manage trusted lender"
                  onClick={() => open({ kind: "trust", tool })}
                >
                  <ShieldCheck size={19} />
                </button>
              )}
              {(tool.mine || admin) && (
                <button
                  className="icon danger"
                  aria-label={"Remove " + tool.name}
                  onClick={() => open({ kind: "remove", tool })}
                >
                  <Trash2 size={18} />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <PageEnd status={status} loadMore={loadMore} empty={!results.length}>
        {mine
          ? "Your shelf is empty. List a tool to share it with your neighbors."
          : category
            ? "No tools in this category. Try another one."
            : "No tools yet. List one to get things started."}
      </PageEnd>
    </>
  );
}

type DialogProps = {
  panel: Panel;
  today: string;
  close: () => void;
  report: (message: string) => void;
};
export function ToolDialog({ panel, today, close, report }: DialogProps) {
  const { kind } = panel;
  const tool = "tool" in panel ? panel.tool : undefined;
  const create = useMutation(api.tools.create),
    edit = useMutation(api.tools.edit);
  const request = useMutation(api.loans.request),
    remove = useMutation(api.tools.remove),
    trust = useMutation(api.tools.trust);
  const [start, setStart] = useState(
    tool?.availability === "out" && tool.booking
      ? offset(tool.booking.end, 1)
      : today,
  );
  const [end, setEnd] = useState(start);
  const { run, busy, error } = useTask();
  const actions = {
    new: ["List a tool", "List tool", "Tool listed."],
    edit: ["Edit listing", "Save changes", "Listing updated."],
    request: [
      "Request " + tool?.name,
      "Send request",
      "Request sent. See My requests for updates.",
    ],
    remove: [
      "Remove " + tool?.name + "?",
      "Remove listing",
      "Listing removed.",
    ],
    trust: tool?.trusted
      ? [
          "Remove trust for " + tool.alias + "?",
          "Remove badge",
          "Badge removed.",
        ]
      : [
          "Verify " + tool?.alias + "?",
          "Mark as trusted",
          "Lender marked as trusted.",
        ],
  };
  const [title, label, message] = actions[kind];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(
      async () => {
        if (panel.kind === "request")
          return request({ tool: panel.tool.id, start, end });
        if (panel.kind === "remove") return remove({ id: panel.tool.id });
        if (panel.kind === "trust")
          return trust({ id: panel.tool.id, trusted: !panel.tool.trusted });
        const input = {
          name: String(data.get("name")),
          category: data.get("category") as Category,
          condition: data.get("condition") as Condition,
          description: String(data.get("description")),
        };
        return panel.kind === "edit"
          ? edit({ ...input, id: panel.tool.id })
          : create(input);
      },
      () => {
        close();
        report(message);
      },
    );
  }
  return (
    <Dialog title={title} close={close}>
      <form onSubmit={submit}>
        {(kind === "new" || kind === "edit") && (
          <>
            <label>
              Name
              <input
                name="name"
                autoComplete="off"
                required
                maxLength={60}
                defaultValue={tool?.name}
                placeholder="e.g. Cordless drill"
              />
            </label>
            <div className="pair">
              <label>
                Category
                <select
                  required
                  name="category"
                  defaultValue={tool?.category ?? ""}
                >
                  <option value="" disabled>
                    Choose
                  </option>
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Condition
                <select
                  required
                  name="condition"
                  defaultValue={tool?.condition ?? ""}
                >
                  <option value="" disabled>
                    Choose
                  </option>
                  {conditions.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Short description
              <textarea
                rows={3}
                name="description"
                maxLength={240}
                required
                defaultValue={tool?.description}
                placeholder="What’s included? Any quirks?"
              />
            </label>
            <small>Keep contact details and addresses out of listings.</small>
          </>
        )}
        {kind === "request" && (
          <>
            <p>
              {tool!.alias} will review your dates. Both days count toward the
              30-day limit. The board uses UTC.
            </p>
            {tool!.booking && (
              <p className="caution">
                Already booked {rangeLabel(tool!.booking)}.
              </p>
            )}
            <div className="pair">
              <label>
                First day
                <input
                  type="date"
                  required
                  min={today}
                  max={offset(today, 365)}
                  value={start}
                  onChange={(e) => {
                    const value = e.target.value;
                    setStart(value);
                    if (value && (end < value || end > offset(value, 29)))
                      setEnd(value);
                  }}
                />
              </label>
              <label>
                Return by
                <input
                  type="date"
                  required
                  min={start || today}
                  max={start ? offset(start, 29) : undefined}
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
            </div>
          </>
        )}
        {kind === "remove" && (
          <p>
            This hides the listing, declines open requests and cancels bookings
            that have not started. A loan already running stays open until the
            tool is back.
          </p>
        )}
        {kind === "trust" && (
          <p>
            This changes the Trusted Lender badge on all of {tool!.alias}’s
            listings.
          </p>
        )}
        {error}
        <div className="form-actions">
          <button type="button" className="subtle" onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className={kind === "remove" ? "destructive" : "primary"}
          >
            {busy ? "Saving…" : label}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
