import type { ReactNode } from "react";
import { errorMessage } from "../lib/problem";

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="error">
      {errorMessage(error)}
    </p>
  );
}

const statusClass: Record<string, string> = {
  COMPLETED: "ok",
  SUCCEEDED: "ok",
  PENDING_REVIEW: "warn",
  PENDING: "warn",
  DECLINED: "bad",
  FAILED: "bad",
  DEAD: "bad",
};

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${statusClass[status] ?? ""}`}>{status}</span>;
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleString();
}
