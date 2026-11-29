import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { saveSettings } from "../lib/settings";
import { json, mockApi, renderPage, transfer } from "../test/render";
import { ReviewQueuePage } from "./ReviewQueuePage";

const held = transfer({ status: "PENDING_REVIEW", amount_minor: 95_000, risk_score: 0.41 });

describe("ReviewQueuePage", () => {
  it("approves a held transfer and refreshes the queue", async () => {
    saveSettings({ apiKey: "admin-key", adminToken: "" });
    let queue = [held];
    const api = mockApi({
      "GET /admin/transfers/review": () => json(200, queue),
      [`POST /admin/transfers/${held.id}/approve`]: () => {
        queue = [];
        return json(200, { ...held, status: "COMPLETED" });
      },
    });
    const user = userEvent.setup();
    renderPage(<ReviewQueuePage />);

    expect(await screen.findByText("$950.00")).toBeInTheDocument();
    expect(screen.getByText("0.410")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve" }));

    expect(await screen.findByText("Nothing to review.")).toBeInTheDocument();
    expect(api.callsTo(`POST /admin/transfers/${held.id}/approve`)).toHaveLength(1);
    expect(api.calls[0]!.headers.get("X-API-Key")).toBe("admin-key");
  });

  it("shows the API's problem detail when the key is not an admin key", async () => {
    mockApi({
      "GET /admin/transfers/review": () =>
        json(403, {
          title: "Admin access required",
          status: 403,
          detail: "This operation requires an admin API key.",
        }),
    });
    renderPage(<ReviewQueuePage />);

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Admin access required: This operation requires an admin API key.",
      ),
    );
  });
});
