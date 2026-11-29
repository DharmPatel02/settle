import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { vi } from "vitest";

export function renderPage(element: ReactElement, { path = "/", url = "/" } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path={path} element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

export interface Captured {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: unknown;
}

type Handler = (request: Captured) => Response | Promise<Response>;

/** Stubs fetch. Handlers are keyed "METHOD /path" (path without the /api/<service> prefix). */
export function mockApi(handlers: Record<string, Handler>) {
  const calls: Captured[] = [];
  const fetchMock = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/(payments|webhooks)/, "");
    const text = await request.text();
    const captured: Captured = {
      method: request.method,
      path,
      query: url.searchParams,
      headers: request.headers,
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(captured);
    const handler = handlers[`${request.method} ${path}`];
    if (!handler) throw new Error(`Unexpected request ${request.method} ${path}`);
    return handler(captured);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, callsTo: (key: string) => calls.filter((c) => `${c.method} ${c.path}` === key) };
}

export function json(status: number, body: unknown): Response {
  const type = status >= 400 ? "application/problem+json" : "application/json";
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": type } });
}

export const ALICE = "11111111-1111-4111-8111-111111111111";
export const BOB = "22222222-2222-4222-8222-222222222222";

export function account(id: string, owner: string, balance = 10_000) {
  return {
    id,
    owner_name: owner,
    currency: "USD",
    balance_minor: balance,
    created_at: "2026-11-28T10:00:00Z",
    updated_at: "2026-11-28T10:00:00Z",
  };
}

export function transfer(overrides: Record<string, unknown> = {}) {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    from_account_id: ALICE,
    to_account_id: BOB,
    amount_minor: 1234,
    currency: "USD",
    status: "COMPLETED",
    failure_reason: null,
    risk_score: 0.012,
    risk_model_version: "hgb-1",
    created_at: "2026-11-28T10:00:00Z",
    updated_at: "2026-11-28T10:00:00Z",
    ...overrides,
  };
}
