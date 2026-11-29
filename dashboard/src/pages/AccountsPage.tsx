import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { call, payments } from "../api/client";
import { useAccount } from "../api/queries";
import { DepositForm } from "../components/DepositForm";
import { Card, ErrorBox, shortId } from "../components/ui";
import { formatMoney } from "../lib/money";
import { forgetAccount, rememberAccount, useSavedAccounts } from "../lib/savedAccounts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function AccountsPage() {
  const accountIds = useSavedAccounts();
  return (
    <>
      <div className="grid">
        <CreateAccount />
        <AddExisting />
      </div>
      <Card title="Accounts">
        {accountIds.length === 0 ? (
          <p className="muted">No accounts yet. Create one above.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Owner</th>
                <th>Account</th>
                <th className="num">Balance</th>
                <th>Deposit</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {accountIds.map((id) => (
                <AccountRow key={id} accountId={id} />
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

function AccountRow({ accountId }: { accountId: string }) {
  const { data: account, error, isPending } = useAccount(accountId);
  return (
    <tr>
      <td>{account?.owner_name ?? (isPending ? "Loading…" : "")}</td>
      <td>
        <Link to={`/accounts/${accountId}`} className="mono">
          {shortId(accountId)}
        </Link>
      </td>
      <td className="num">{account ? formatMoney(account.balance_minor, account.currency) : ""}</td>
      <td>{account ? <DepositForm account={account} /> : <ErrorBox error={error} />}</td>
      <td>
        <button className="link" onClick={() => forgetAccount(accountId)}>
          Remove
        </button>
      </td>
    </tr>
  );
}

function CreateAccount() {
  const [ownerName, setOwnerName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const create = useMutation({
    mutationFn: async () =>
      (await call(payments.POST("/v1/accounts", { body: { owner_name: ownerName, currency } })))
        .data,
    onSuccess: (account) => {
      rememberAccount(account.id);
      setOwnerName("");
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!create.isPending) create.mutate();
  }

  return (
    <Card title="Create account">
      <form onSubmit={onSubmit} className="form">
        <label>
          Owner name
          <input value={ownerName} onChange={(event) => setOwnerName(event.target.value)} />
        </label>
        <label>
          Currency
          <input
            value={currency}
            maxLength={3}
            onChange={(event) => setCurrency(event.target.value.toUpperCase())}
          />
        </label>
        <button type="submit" disabled={!ownerName.trim() || create.isPending}>
          Create account
        </button>
        <ErrorBox error={create.error} />
      </form>
    </Card>
  );
}

function AddExisting() {
  const [accountId, setAccountId] = useState("");
  const valid = UUID.test(accountId.trim());
  return (
    <Card title="Add an existing account">
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) {
            rememberAccount(accountId.trim().toLowerCase());
            setAccountId("");
          }
        }}
      >
        <label>
          Account ID
          <input
            className="mono"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          />
        </label>
        <button type="submit" disabled={!valid}>
          Add
        </button>
      </form>
    </Card>
  );
}
