import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { rememberAccount } from "../lib/savedAccounts";
import { account, ALICE, BOB, json, mockApi, renderPage, transfer } from "../test/render";
import { SendMoneyPage } from "./SendMoneyPage";

const accounts = {
  [`GET /v1/accounts/${ALICE}`]: () => json(200, account(ALICE, "Alice")),
  [`GET /v1/accounts/${BOB}`]: () => json(200, account(BOB, "Bob")),
};

beforeEach(() => {
  rememberAccount(ALICE);
  rememberAccount(BOB);
});

async function fillForm(amount = "12.34") {
  const user = userEvent.setup();
  renderPage(<SendMoneyPage />);
  await screen.findAllByRole("option", { name: /Alice/ });
  await user.selectOptions(screen.getByLabelText("From"), ALICE);
  await user.selectOptions(screen.getByLabelText("To"), BOB);
  await user.type(screen.getByLabelText(/Amount/), amount);
  return user;
}

describe("SendMoneyPage", () => {
  it("sends one transfer when the button is double-clicked while the request is in flight", async () => {
    let respond: (response: Response) => void = () => {};
    const api = mockApi({
      ...accounts,
      "POST /v1/transfers": () => new Promise<Response>((resolve) => (respond = resolve)),
    });
    const user = await fillForm();

    await user.dblClick(screen.getByRole("button", { name: "Send" }));
    respond(json(201, transfer()));

    expect(await screen.findByText("Transfer sent")).toBeInTheDocument();
    const posts = api.callsTo("POST /v1/transfers");
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({
      from_account_id: ALICE,
      to_account_id: BOB,
      amount_minor: 1234,
      currency: "USD",
    });
  });

  it("clears the amount after a transfer, so a late second click sends nothing", async () => {
    const api = mockApi({ ...accounts, "POST /v1/transfers": () => json(201, transfer()) });
    const user = await fillForm();

    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Transfer sent");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(screen.getByLabelText(/Amount/)).toHaveValue("");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(api.callsTo("POST /v1/transfers")).toHaveLength(1);
  });

  it("retries a failed request with the same idempotency key", async () => {
    let attempt = 0;
    const api = mockApi({
      ...accounts,
      "POST /v1/transfers": () =>
        ++attempt === 1
          ? json(503, { title: "Service unavailable", status: 503, detail: "Retry shortly." })
          : json(201, transfer()),
    });
    const user = await fillForm();

    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Retry shortly.");
    await user.click(screen.getByRole("button", { name: "Retry with the same key" }));
    await screen.findByText("Transfer sent");

    const keys = api.callsTo("POST /v1/transfers").map((c) => c.headers.get("Idempotency-Key"));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it("uses a new key for the next transfer after a final answer", async () => {
    const api = mockApi({
      ...accounts,
      "POST /v1/transfers": () =>
        json(422, { title: "Insufficient funds", status: 422, detail: "Not enough money." }),
    });
    const user = await fillForm();

    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not enough money.");
    // A 422 is final, so the button does not offer a retry, and sending again is a new transfer.
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(api.callsTo("POST /v1/transfers")).toHaveLength(2));

    const [first, second] = api.callsTo("POST /v1/transfers");
    expect(second!.headers.get("Idempotency-Key")).not.toBe(first!.headers.get("Idempotency-Key"));
  });

  it("explains a transfer held for review", async () => {
    mockApi({
      ...accounts,
      "POST /v1/transfers": () => json(202, transfer({ status: "PENDING_REVIEW" })),
    });
    const user = await fillForm("950");

    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Held for review")).toBeInTheDocument();
    expect(screen.getByText("PENDING_REVIEW")).toBeInTheDocument();
    expect(screen.getByText(/No money has moved yet/)).toBeInTheDocument();
  });

  it("does not submit an invalid amount", async () => {
    const api = mockApi(accounts);
    await fillForm("12.345");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(api.callsTo("POST /v1/transfers")).toHaveLength(0);
  });
});
