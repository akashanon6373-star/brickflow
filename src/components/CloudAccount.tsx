"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowserClient, supabaseBrowserConfigured } from "@/lib/supabase-browser";
import type { TradeApproval } from "@/server/cloud/store";

export function CloudAccount() {
  const [session, setSession] = useState<Session | null>(null);
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [email, setEmail] = useState("");
  const [approvals, setApprovals] = useState<TradeApproval[]>([]);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    queueMicrotask(() => setClient(supabaseBrowserClient()));
  }, []);

  const loadApprovals = useCallback(async (accessToken: string) => {
    const response = await fetch("/api/trade-approvals", {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Could not load trade approvals.");
    setApprovals(data.approvals ?? []);
  }, []);

  useEffect(() => {
    if (!client) return;
    let active = true;
    void client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setProblem(error.message);
        return;
      }
      setSession(data.session);
      if (data.session) void loadApprovals(data.session.access_token).catch((cause) => setProblem(cause instanceof Error ? cause.message : "Could not load trade approvals."));
    });
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession) void loadApprovals(nextSession.access_token).catch((cause) => setProblem(cause instanceof Error ? cause.message : "Could not load trade approvals."));
      else setApprovals([]);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client, loadApprovals]);

  const sendLink = async (event: FormEvent) => {
    event.preventDefault();
    if (!client) return;
    setLoading(true);
    setProblem("");
    setMessage("");
    try {
      const { error } = await client.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/approvals` },
      });
      if (error) throw error;
      setMessage("Check your email for the secure sign-in link.");
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not send the sign-in link.");
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) setProblem(error.message);
  };

  const rejectApproval = async (id: string) => {
    if (!session) return;
    setLoading(true);
    setProblem("");
    try {
      const response = await fetch("/api/trade-approvals/reject", {
        method: "POST",
        headers: {
          authorization: `Bearer ${session.access_token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not reject this trade.");
      await loadApprovals(session.access_token);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not reject this trade.");
    } finally {
      setLoading(false);
    }
  };

  if (!client && !supabaseBrowserConfigured()) {
    return <p className="card p-4 text-sm font-bold text-muted">Cloud sign-in needs Supabase URL and public anon key configuration.</p>;
  }
  if (!client) return <p className="card p-4 text-sm font-bold text-muted">Loading cloud sign-in…</p>;

  return (
    <div className="space-y-6">
      {!session ? (
        <form className="card max-w-xl space-y-3 p-5" onSubmit={(event) => void sendLink(event)}>
          <h2 className="text-lg font-bold">Sign in to BrickFlow</h2>
          <p className="text-sm text-muted">We’ll email you a one-time link to manage deployments and review trades.</p>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted">
            Email
            <input className="field mt-1" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? "Sending…" : "Email me a sign-in link"}</button>
          {message && <p role="status" className="text-sm font-bold text-muted">{message}</p>}
        </form>
      ) : (
        <>
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm font-bold">Signed in as {session.user.email}</p>
            <button type="button" className="btn btn-sm" onClick={() => void signOut()}>Sign out</button>
          </div>
          <div>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Pending trade approvals</h2>
                <p className="text-sm text-muted">Trade proposals are queued for review. Wallet-signed execution is not available yet.</p>
              </div>
              <button type="button" className="btn btn-sm" disabled={loading} onClick={() => {
                if (!session) return;
                setLoading(true);
                setProblem("");
                void loadApprovals(session.access_token)
                  .catch((cause) => setProblem(cause instanceof Error ? cause.message : "Could not refresh approvals."))
                  .finally(() => setLoading(false));
              }}>{loading ? "Checking…" : "Refresh"}</button>
            </div>
            {approvals.length === 0 ? (
              <p className="card p-4 text-sm font-bold text-muted">No trade approvals yet. Deploy a program with live buy/sell triggers to create one.</p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {approvals.map((approval) => (
                  <li className="card p-4" key={approval.id}>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-bold capitalize">{approval.side} · {approval.chain}</h3>
                      <span className="tag">{approval.status}</span>
                    </div>
                    <p className="mt-2 text-sm text-muted">${approval.amountUsd} · {approval.token}</p>
                    <p className="mono mt-2 break-all text-xs text-muted">Trigger: {approval.sourceId}</p>
                    {approval.transactionHash && <p className="mono mt-2 break-all text-xs text-muted">Transaction: {approval.transactionHash}</p>}
                    {approval.status === "pending" && <button type="button" className="btn btn-sm mt-4" disabled={loading} onClick={() => void rejectApproval(approval.id)}>Reject trade</button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link className="btn" href="/build">Back to builder</Link>
        </>
      )}
      {problem && <p role="alert" className="text-sm font-bold text-[var(--bad)]">{problem}</p>}
    </div>
  );
}
