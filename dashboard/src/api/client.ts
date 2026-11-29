import createClient, { type Middleware } from "openapi-fetch";
import { getSettings } from "../lib/settings";
import { ApiError, type Problem } from "../lib/problem";
import type { components as PaymentsComponents, paths as PaymentsPaths } from "./payments";
import type { components as WebhookComponents, paths as WebhookPaths } from "./webhooks";

export type Account = PaymentsComponents["schemas"]["AccountResponse"];
export type Transfer = PaymentsComponents["schemas"]["TransferResponse"];
export type LedgerEntry = PaymentsComponents["schemas"]["LedgerEntryResponse"];
export type LedgerPage = PaymentsComponents["schemas"]["LedgerEntriesPage"];
export type Delivery = WebhookComponents["schemas"]["DeliveryResponse"];

const withApiKey: Middleware = {
  onRequest({ request }) {
    const { apiKey } = getSettings();
    if (apiKey) request.headers.set("X-API-Key", apiKey);
    return request;
  },
};

const withAdminToken: Middleware = {
  onRequest({ request }) {
    const { adminToken } = getSettings();
    if (adminToken) request.headers.set("X-Admin-Token", adminToken);
    return request;
  },
};

// fetch is looked up on every call (not captured once), so tests can stub it.
const lazyFetch = (input: Request) => globalThis.fetch(input);

export const payments = createClient<PaymentsPaths>({
  baseUrl: `${window.location.origin}/api/payments`,
  fetch: lazyFetch,
});
payments.use(withApiKey);

export const webhooks = createClient<WebhookPaths>({
  baseUrl: `${window.location.origin}/api/webhooks`,
  fetch: lazyFetch,
});
webhooks.use(withAdminToken);

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** Turns an openapi-fetch result into its data, or throws an ApiError with the problem. */
export async function call<T>(request: Promise<FetchResult<T>>): Promise<{ data: T; status: number }> {
  let result: FetchResult<T>;
  try {
    result = await request;
  } catch (cause) {
    // fetch itself failed: the network, the proxy, or the API is down.
    throw new ApiError(undefined, undefined, `Could not reach the API (${String(cause)}).`);
  }
  const { data, error, response } = result;
  if (!response.ok || data === undefined) {
    throw new ApiError(response.status, asProblem(error), `Request failed with ${response.status}.`);
  }
  return { data, status: response.status };
}

function asProblem(body: unknown): Problem | undefined {
  if (typeof body === "object" && body !== null && "title" in body) return body as Problem;
  return undefined;
}
