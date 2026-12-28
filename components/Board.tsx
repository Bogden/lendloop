"use client";
import { useState, useEffect, type ReactNode } from "react";
import { useConvexAuth, usePaginatedQuery, useQuery } from "convex/react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  LayoutGrid,
  PackageOpen,
  Plus,
  ScrollText,
  ShieldCheck,
} from "lucide-react";
import { api } from "../convex/_generated/api";
import { day } from "../lib/board";
import { Brand, PageEnd, SymbolTile } from "./common";
import { Rack } from "./Rack";
import { Listings, ToolDialog, type Panel } from "./Listings";
import { Loans } from "./Loans";
import { AuditLog } from "./AuditLog";

function Header({
  review,
  children,
}: {
  review?: boolean;
  children?: ReactNode;
}) {
  return (
    <header>
      <div className="wrap line">
        <Brand />
        <div className="profile">
          {review && <span className="preview">Local preview</span>}
          {children}
        </div>
      </div>
    </header>
  );
}

function Public({ signIn, today }: { signIn: ReactNode; today: string }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.tools.available,
    { refreshDay: today },
    { initialNumItems: 24 },
  );
  return (
    <main className="wrap public">
      <div className="hero">
        <div>
          <h1>
            Borrow what you need.
            <br />
            Lend what you don’t.
          </h1>
          {signIn}
        </div>
        <Rack />
      </div>
      <section aria-labelledby="available">
        <h2 id="available">Available today</h2>
        <ul className="catalog">
          {results.map((tool, i) => (
            <li key={i}>
              <SymbolTile category={tool.category} />
              <strong>{tool.name}</strong>
              <span>{tool.category}</span>
            </li>
          ))}
        </ul>
        <PageEnd status={status} loadMore={loadMore} empty={!results.length}>
          Nothing is available today. Sign in to share the first tool.
        </PageEnd>
      </section>
    </main>
  );
}

const tabs = [
  { id: "tools", title: "All tools", icon: LayoutGrid },
  { id: "mine", title: "My listings", icon: PackageOpen },
  { id: "borrowing", title: "My requests", icon: ArrowUpRight },
  { id: "incoming", title: "Incoming requests", icon: ArrowDownLeft },
  { id: "all", title: "All loans", icon: ShieldCheck },
  { id: "audit", title: "Audit log", icon: ScrollText },
] as const;
const forAdmins = (id: string) => id === "all" || id === "audit";
type View = (typeof tabs)[number]["id"];
type Props = { signIn: ReactNode; account: ReactNode; review?: boolean };

function Member({
  account,
  review,
  now,
}: {
  account: ReactNode;
  review?: boolean;
  now: number;
}) {
  const me = useQuery(api.tools.me);
  const admin = me?.role === "admin";
  const [tab, setTab] = useState<View>("tools");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    function sync() {
      const target = tabs.find((t) => t.id === location.hash.slice(1));
      setTab(target && (admin || !forAdmins(target.id)) ? target.id : "tools");
      setPanel(null);
    }
    sync();
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, [admin]);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(""), 4700);
    return () => clearTimeout(id);
  }, [note]);
  const active = tabs.find((t) => t.id === tab)!;
  const today = day(now);
  return (
    <>
      <Header review={review}>
        {me && (
          <b>
            {me.alias}
            {admin && <span className="admin">Admin</span>}
          </b>
        )}
        {account}
      </Header>
      <main className="wrap signed">
        <nav aria-label="Board views">
          {tabs
            .filter((t) => admin || !forAdmins(t.id))
            .map(({ id, title, icon: Icon }) => (
              <a
                key={id}
                href={"#" + id}
                aria-current={id === tab ? "page" : undefined}
              >
                <Icon size={18} aria-hidden />
                {title}
                {id === "incoming" && !!me?.waiting && (
                  <span
                    className="count"
                    aria-label={me.waiting + " waiting for your answer"}
                  >
                    {me.waiting > 9 ? "9+" : me.waiting}
                  </span>
                )}
              </a>
            ))}
        </nav>
        {!me ? (
          <p role="status">Opening the board…</p>
        ) : (
          <>
            <div className="line heading">
              <h1>{active.title}</h1>
              {(tab === "tools" || tab === "mine") && (
                <button
                  className="primary"
                  onClick={() => setPanel({ kind: "new" })}
                >
                  <Plus size={18} />
                  List a tool
                </button>
              )}
            </div>
            {tab === "tools" || tab === "mine" ? (
              <Listings
                key={tab}
                mine={tab === "mine"}
                admin={admin}
                today={today}
                open={setPanel}
              />
            ) : tab === "audit" ? (
              <AuditLog now={now} />
            ) : (
              <Loans key={tab} view={tab} now={now} report={setNote} />
            )}
            {panel && (
              <ToolDialog
                panel={panel}
                today={today}
                close={() => setPanel(null)}
                report={setNote}
              />
            )}
            {note && (
              <div className="toast" role="status">
                {note}
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}

export function Board({ signIn, account, review }: Props) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  if (isLoading)
    return (
      <main className="wrap">
        <p role="status">Opening LendLoop…</p>
      </main>
    );
  if (!isAuthenticated)
    return (
      <>
        <Header review={review} />
        <Public today={day(now)} signIn={signIn} />
      </>
    );
  return <Member account={account} review={review} now={now} />;
}
