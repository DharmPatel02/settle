import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { call, payments, type Transfer } from "../api/client";
import { useAccount } from "../api/queries";
import { Card, ErrorBox, StatusBadge } from "../components/ui";
import { isRetryable, useIdempotencyKey, useSubmitGuard } from "../lib/idempotency";
import { formatMoney, parseAmount } from "../lib/money";
import { ApiError } from "../lib/problem";
import { useSavedAccounts } from "../lib/savedAccounts";

interface Sent {
  transfer: Transfer;
  status: number;
  idempotencyKey: string;
}

export function SendMoneyPage() {
  const queryClient = useQueryClient();
  const saved = useSavedAccounts();
  const idempotency = useIdempotencyKey();
  const guard = useSubmitGuard();
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState("");
  const [lastKey, setLastKey] = useState<string | null>(null);

  const from = useAccount(fromId || undefined);
  const currency = from.data?.currency ?? "USD";
  const amountMinor = parseAmount(amount, currency);
  const ready = Boolean(fromId && toId && fromId !== toId && amountMinor !== null);

  const send = useMutation({
    mutationFn: async (): Promise<Sent> => {
      const body = {
        from_account_id: fromId,
        to_account_id: toId,
        amount_minor: amountMinor!,
        currency,
      };
      const key = idempotency.keyFor(body);
      setLastKey(key);
      const { data, status } = await call(
        payments.POST("/v1/transfers", { body, params: { header: { "Idempotency-Key": key } } }),
      );
      return { transfer: data, status, idempotencyKey: key };
    },
    onSuccess: ({ transfer }) => {
      idempotency.settle();
      // Clearing the amount means another transfer has to be entered on purpose; a late
      // second click on the same form cannot send it again.
      setAmount("");
      for (const id of [transfer.from_account_id, transfer.to_account_id]) {
        void queryClient.invalidateQueries({ queryKey: ["account", id] });
        void queryClient.invalidateQueries({ queryKey: ["entries", id] });
      }
    },
    onError: (error) => {
      // A final answer (insufficient funds, declined by risk) ends this submission. Anything
      // that might not have finished keeps the key, so pressing Send again is a safe retry.
      if (!(error instanceof ApiError && isRetryable(error.status))) idempotency.settle();
    },
    onSettled: guard.done,
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (ready && guard.tryStart()) send.mutate();
  }

  const retryable = send.error instanceof ApiError && isRetryable(send.error.status);

  return (
    <div className="grid">
      <Card title="Send money">
        <form onSubmit={onSubmit} className="form">
          <AccountSelect label="From" value={fromId} onChange={setFromId} options={saved} />
          <AccountSelect label="To" value={toId} onChange={setToId} options={saved} />
          {from.data && (
            <p className="muted">
              Available: {formatMoney(from.data.balance_minor, from.data.currency)}
            </p>
          )}
          <label>
            Amount ({currency})
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <button type="submit" disabled={!ready || send.isPending}>
            {send.isPending ? "Sending…" : retryable ? "Retry with the same key" : "Send"}
          </button>
          {lastKey && (
            <p className="muted">
              Idempotency-Key <code>{lastKey}</code>
            </p>
          )}
          <ErrorBox error={send.error} />
          {retryable && (
            <p className="muted">
              The transfer may or may not have gone through. Retrying sends the same key, so it
              cannot be applied twice.
            </p>
          )}
        </form>
      </Card>
      {send.data && <Result sent={send.data} />}
    </div>
  );
}

function AccountSelect(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
}) {
  return (
    <label>
      {props.label}
      <select value={props.value} onChange={(event) => props.onChange(event.target.value)}>
        <option value="">Choose an account</option>
        {props.options.map((id) => (
          <AccountOption key={id} accountId={id} />
        ))}
      </select>
    </label>
  );
}

function AccountOption({ accountId }: { accountId: string }) {
  const { data } = useAccount(accountId);
  return (
    <option value={accountId}>
      {data ? `${data.owner_name} (${accountId.slice(0, 8)})` : accountId}
    </option>
  );
}

function Result({ sent }: { sent: Sent }) {
  const { transfer, status } = sent;
  return (
    <Card title={status === 202 ? "Held for review" : "Transfer sent"}>
      <dl className="facts">
        <dt>Status</dt>
        <dd>
          <StatusBadge status={transfer.status} />
        </dd>
        <dt>Amount</dt>
        <dd>{formatMoney(transfer.amount_minor, transfer.currency)}</dd>
        <dt>Transfer</dt>
        <dd>
          <Link to={`/transfers/${transfer.id}`} className="mono">
            {transfer.id}
          </Link>
        </dd>
      </dl>
      {status === 202 && (
        <p className="muted">
          The risk check sent this transfer to manual review. No money has moved yet; an admin
          approves or declines it from the review queue.
        </p>
      )}
    </Card>
  );
}
