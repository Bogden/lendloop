import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import {
  Activity,
  Bell,
  BellRing,
  CalendarDays,
  CheckCircle2,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { api } from "../convex/_generated/api";
import { day, type Status } from "../lib/board";
import {
  ago,
  rangeLabel,
  PageEnd,
  SymbolTile,
  useTask,
  type Loan,
} from "./common";

type View = "borrowing" | "incoming" | "all";
type Props = { view: View; now: number; report: (message: string) => void };
const labels: Record<Status, string> = {
  requested: "Pending",
  approved: "Approved",
  declined: "Declined",
  withdrawn: "Withdrawn",
  cancelled: "Cancelled",
  expired: "Expired",
  returned: "Returned",
};

function ActivityLog({ loan, now }: { loan: Loan; now: number }) {
  const latest = loan.notices[0];
  const pending = loan.events.find((event) => event.state !== "sent");
  return (
    <div className="activity">
      {pending && (
        <div className={pending.state === "failed" ? "error" : "caution"}>
          {pending.state === "failed"
            ? "Notification failed. An admin can retry."
            : pending.attempts
              ? "Notification delayed. Retrying automatically."
              : "Notification queued."}
        </div>
      )}
      {latest && (
        <details>
          <summary>
            <Bell size={15} />
            {latest.kind === "reminder"
              ? "Reminder"
              : "Notification"} logged {ago(latest.at, now)}
          </summary>
          <ul>
            {loan.notices.map((n) => (
              <li key={n.at}>
                <time dateTime={new Date(n.at).toISOString()}>
                  {ago(n.at, now)}
                </time>
                {n.message ??
                  (n.kind === "reminder"
                    ? "Reminder logged for borrower."
                    : "Notification logged for the other participant.")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function LoanRow({ loan, view, now, report }: Props & { loan: Loan }) {
  const act = useMutation(api.loans.act);
  const { busy, error, run } = useTask();
  const pending = loan.status === "requested";
  const today = day(now);
  const overdue = loan.status === "approved" && loan.end < today;
  const stale = pending && loan.start < today;
  function action(next: Exclude<Status, "requested" | "expired">) {
    void run(
      () => act({ id: loan.id, action: next }),
      () =>
        report(
          next === "returned"
            ? "Return recorded."
            : next === "cancelled"
              ? "Loan cancelled. The other neighbor gets a notice."
              : "Request " + next + ".",
        ),
    );
  }
  return (
    <li className="loan">
      <SymbolTile category={loan.category} />
      <div className="details">
        <h2>
          {loan.name}
          {loan.removed && <small>Listing removed</small>}
        </h2>
        <div className="meta">
          <span>
            {view === "all"
              ? loan.lender + " lending to " + loan.borrower
              : view === "incoming"
                ? "For " + loan.borrower
                : "From " + loan.lender}
          </span>
          <span>
            <CalendarDays size={15} />
            {rangeLabel(loan)}
          </span>
        </div>
        {stale && <p>The first day has passed. This request will close.</p>}
        {loan.status === "expired" && (
          <p>Nobody answered before the first day.</p>
        )}
        {view === "incoming" && pending && !stale && (
          <p>Approving declines other requests for these dates.</p>
        )}
        {overdue && view === "borrowing" && (
          <p className="warn">Please return this tool to {loan.lender}.</p>
        )}
        <ActivityLog loan={loan} now={now} />
        {error}
      </div>
      <div className="decision">
        <span className={"status " + (overdue ? "overdue" : loan.status)}>
          {overdue ? "Overdue" : labels[loan.status]}
        </span>
        {view === "incoming" && pending && (
          <div className="actions">
            <button
              disabled={busy}
              className="subtle"
              onClick={() => action("declined")}
            >
              Decline
            </button>
            {!stale && (
              <button
                disabled={busy}
                className="primary"
                onClick={() => action("approved")}
              >
                Approve
              </button>
            )}
          </div>
        )}
        {view === "incoming" &&
          loan.status === "approved" &&
          loan.start <= today && (
            <button
              disabled={busy}
              className="secondary"
              onClick={() => action("returned")}
            >
              <RotateCcw size={16} />
              Mark returned
            </button>
          )}
        {view !== "all" && loan.status === "approved" && loan.start > today && (
          <button
            disabled={busy}
            className="subtle"
            onClick={() => action("cancelled")}
          >
            Cancel loan
          </button>
        )}
        {view === "borrowing" && pending && (
          <button
            disabled={busy}
            className="subtle"
            onClick={() => action("withdrawn")}
          >
            Withdraw
          </button>
        )}
      </div>
    </li>
  );
}

function Health({ now }: { now: number }) {
  const health = useQuery(api.delivery.health);
  const retry = useMutation(api.delivery.retry);
  const sweep = useMutation(api.delivery.sweepNow);
  const { busy, error, run } = useTask();
  if (!health) return <p>Loading automation activity…</p>;
  const late = !health.lastSweep || now - health.lastSweep > 26 * 3600000;
  const latest = health.runs.find((r) => r.source === "overdue");
  const failed = latest?.result === "failed";
  return (
    <section className="health" aria-label="Automation activity">
      <div className="line">
        <h2>
          <Activity size={19} />
          Automation activity
        </h2>
        <button
          disabled={busy}
          className="subtle"
          onClick={() => void run(() => sweep({}))}
        >
          <BellRing size={16} />
          Run daily check now
        </button>
      </div>
      <p className={late || failed ? "warn" : ""}>
        {failed && "The last daily check failed " + ago(latest.at, now) + ". "}
        {health.lastSweep
          ? "Daily check completed " + ago(health.lastSweep, now) + "."
          : "No completed daily check yet."}
        {late && " Check the reminder workflow."} Notifications are logged here
        for this demo.
      </p>
      {health.events.map((e) => (
        <div key={e.id} className="line issue">
          <span>
            {"“" + labels[e.status] + "” notice for " + e.name + ": "}
            {e.state === "failed" ? "gave up" : "trying again"} after{" "}
            {e.attempts} of 5 attempts. {e.issue}
          </span>
          {e.state === "failed" && (
            <button
              disabled={busy}
              className="secondary"
              onClick={() => void run(() => retry({ event: e.id }))}
            >
              Retry
            </button>
          )}
        </div>
      ))}
      {error}
      {health.runs.map((r) => (
        <div
          className={"run " + (r.result === "failed" ? "warn" : "")}
          key={r.at}
        >
          {r.result === "completed" ? (
            <CheckCircle2 size={16} />
          ) : (
            <ShieldAlert size={16} />
          )}
          {r.source === "overdue"
            ? "Overdue reminders"
            : "Request notifications"}{" "}
          {r.result} {ago(r.at, now)}
        </div>
      ))}
    </section>
  );
}

export function Loans(props: Props) {
  const { view, now } = props;
  const { results, status, loadMore } = usePaginatedQuery(
    api.loans.list,
    { view },
    { initialNumItems: 24 },
  );
  return (
    <>
      {view === "all" ? (
        <Health now={now} />
      ) : (
        <p className="hint">
          Dates are whole days in UTC. Open a notice to see what was sent and
          when.
        </p>
      )}
      <ul className="rows">
        {results.map((loan) => (
          <LoanRow key={loan.id} loan={loan} {...props} />
        ))}
      </ul>
      <PageEnd status={status} loadMore={loadMore} empty={!results.length}>
        {view === "incoming"
          ? "Requests for tools you list will appear here."
          : view === "borrowing"
            ? "Choose a tool on All tools to request your first loan."
            : "No one has requested a tool yet."}
      </PageEnd>
    </>
  );
}
