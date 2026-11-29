import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { account, ALICE, json, mockApi, renderPage } from "../test/render";
import { AccountPage } from "./AccountPage";

function entry(id: number, amount: number) {
  return {
    id,
    transfer_id: "33333333-3333-4333-8333-333333333333",
    account_id: ALICE,
    amount_minor: amount,
    created_at: "2026-11-28T10:00:00Z",
  };
}

describe("AccountPage", () => {
  it("shows the balance and pages through the ledger with the cursor", async () => {
    const api = mockApi({
      [`GET /v1/accounts/${ALICE}`]: () => json(200, account(ALICE, "Alice", 7_500)),
      [`GET /v1/accounts/${ALICE}/entries`]: ({ query }) =>
        query.get("cursor") === "1"
          ? json(200, { items: [entry(2, -2_500)], next_cursor: null })
          : json(200, { items: [entry(1, 10_000)], next_cursor: 1 }),
    });
    const user = userEvent.setup();
    renderPage(<AccountPage />, { path: "/accounts/:accountId", url: `/accounts/${ALICE}` });

    expect(await screen.findByText("$75.00")).toBeInTheDocument();
    expect(await screen.findByText("$100.00")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load more entries" }));

    expect(await screen.findByText("-$25.00")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more entries" })).not.toBeInTheDocument();
    const cursors = api.callsTo(`GET /v1/accounts/${ALICE}/entries`).map((c) => c.query.get("cursor"));
    expect(cursors).toEqual([null, "1"]);
  });
});
