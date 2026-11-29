import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { call, payments, type Account } from "../api/client";
import { isRetryable, useIdempotencyKey, useSubmitGuard } from "../lib/idempotency";
import { parseAmount } from "../lib/money";
import { ApiError } from "../lib/problem";
import { ErrorBox } from "./ui";

export function DepositForm({ account }: { account: Account }) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const guard = useSubmitGuard();
  const [amount, setAmount] = useState("");

  const deposit = useMutation({
    mutationFn: async (amountMinor: number) => {
      const body = { account_id: account.id, amount_minor: amountMinor, currency: account.currency };
      return call(
        payments.POST("/v1/deposits", {
          body,
          params: { header: { "Idempotency-Key": idempotency.keyFor(body) } },
        }),
      );
    },
    onSuccess: () => {
      idempotency.settle();
      setAmount("");
      void queryClient.invalidateQueries({ queryKey: ["account", account.id] });
      void queryClient.invalidateQueries({ queryKey: ["entries", account.id] });
    },
    onError: (error) => {
      if (!(error instanceof ApiError && isRetryable(error.status))) idempotency.settle();
    },
    onSettled: guard.done,
  });

  const amountMinor = parseAmount(amount, account.currency);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (amountMinor !== null && guard.tryStart()) deposit.mutate(amountMinor);
  }

  return (
    <form onSubmit={onSubmit} className="inline-form">
      <input
        aria-label={`Deposit amount for ${account.owner_name}`}
        placeholder="Deposit amount"
        inputMode="decimal"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <button type="submit" disabled={amountMinor === null || deposit.isPending}>
        {deposit.isPending ? "Depositing…" : "Deposit"}
      </button>
      <ErrorBox error={deposit.error} />
    </form>
  );
}
