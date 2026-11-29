import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { saveSettings } from "../lib/settings";
import { json, mockApi, renderPage } from "../test/render";
import { DeadLettersPage } from "./DeadLettersPage";

const dead = {
  id: "44444444-4444-4444-8444-444444444444",
  event_id: "55555555-5555-4555-8555-555555555555",
  subscription_id: "66666666-6666-4666-8666-666666666666",
  url: "http://mock-merchant:8002/webhooks",
  status: "DEAD",
  attempts: 8,
  last_error: "HTTP 500",
  next_attempt_at: "2026-11-28T10:00:00Z",
  delivered_at: null,
  dlq_published_at: "2026-11-28T10:05:00Z",
  created_at: "2026-11-28T09:00:00Z",
};

describe("DeadLettersPage", () => {
  it("replays a dead delivery with the admin token", async () => {
    saveSettings({ apiKey: "", adminToken: "token-1234567890" });
    let queue = [dead];
    const api = mockApi({
      "GET /admin/dlq": () => json(200, queue),
      [`POST /admin/dlq/${dead.id}/replay`]: () => {
        queue = [];
        return json(200, { ...dead, status: "PENDING", attempts: 0 });
      },
    });
    const user = userEvent.setup();
    renderPage(<DeadLettersPage />);

    expect(await screen.findByText("HTTP 500")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Replay" }));

    expect(await screen.findByText("The queue is empty.")).toBeInTheDocument();
    const replay = api.callsTo(`POST /admin/dlq/${dead.id}/replay`);
    expect(replay).toHaveLength(1);
    expect(replay[0]!.headers.get("X-Admin-Token")).toBe("token-1234567890");
  });
});
