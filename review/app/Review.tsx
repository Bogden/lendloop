"use client";
import { ConvexReactClient, ConvexProviderWithAuth } from "convex/react";
import { useMemo, useState, useEffect } from "react";
import { Board } from "../../components/Board";
import { Dialog } from "../../components/Dialog";
import { ArrowRight, UsersRound } from "lucide-react";

const roles: Record<string, string> = {
  Maya: "Lender with an incoming request",
  Theo: "Borrower waiting for the drill",
  Sam: "Administrator",
};

export function Review({ tokens }: { tokens: Record<string, string> }) {
  const [client] = useState(
    () => new ConvexReactClient("http://127.0.0.1:3210"),
  );
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => setName(sessionStorage.getItem("review-user") ?? ""), []);
  const token = tokens[name] ?? null;
  const useIdentity = useMemo(() => {
    const value = {
      isLoading: false,
      isAuthenticated: !!token,
      fetchAccessToken: async () => token,
    };
    return () => value;
  }, [token]);
  function choose(person: string) {
    sessionStorage.setItem("review-user", person);
    setOpen(false);
    setName(person);
  }
  return (
    <ConvexProviderWithAuth client={client} useAuth={useIdentity}>
      <Board
        key={name}
        signIn={
          <button className="primary" onClick={() => setOpen(true)}>
            Sign in to lend or borrow
          </button>
        }
        account={
          <button className="subtle switch" onClick={() => setOpen(true)}>
            <UsersRound size={17} />
            Switch
          </button>
        }
        review
      />
      {open && (
        <Dialog title="Choose a neighbor" close={() => setOpen(false)}>
          <p>
            This local preview uses fictional neighbors. Each tab can use a
            different identity.
          </p>
          <div className="choices">
            {Object.entries(roles).map(([person, role]) => (
              <button key={person} onClick={() => choose(person)}>
                <b>{person}</b>
                <span>{role}</span>
                <ArrowRight size={19} />
              </button>
            ))}
          </div>
          {name && (
            <button className="subtle" onClick={() => choose("")}>
              Sign out
            </button>
          )}
        </Dialog>
      )}
    </ConvexProviderWithAuth>
  );
}
