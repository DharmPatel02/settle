import { Link, useParams } from "react-router";
import { useAccount, useLedger } from "../api/queries";
import { Card, ErrorBox, formatTime, shortId } from "../components/ui";
import { formatMoney } from "../lib/money";

export function AccountPage() {
  const { accountId = "" } = useParams();
  const account = useAccount(accountId);
  const ledger = useLedger(accountId);
  const entries = ledger.data?.pages.flatMap((page) => page.items) ?? [];
  const currency = account.data?.currency ?? "USD";

  return (
    <>
      <Card title={account.data ? account.data.owner_name : "Account"}>
        <ErrorBox error={account.error} />
        {account.data && (
          <dl className="facts">
            <dt>Account ID</dt>
            <dd className="mono">{account.data.id}</dd>
            <dt>Balance</dt>
            <dd className="big">{formatMoney(account.data.balance_minor, currency)}</dd>
            <dt>Currency</dt>
            <dd>{currency}</dd>
            <dt>Opened</dt>
            <dd>{formatTime(account.data.created_at)}</dd>
          </dl>
        )}
      </Card>
      <Card title="Ledger history">
        <p className="muted">
          Every transfer writes two append-only entries: a debit (negative) and a credit
          (positive). Oldest first; the balance above is the sum of this account's entries.
        </p>
        <ErrorBox error={ledger.error} />
        <table>
          <thead>
            <tr>
              <th>Entry</th>
              <th>Time</th>
              <th>Transfer</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="mono">#{entry.id}</td>
                <td>{formatTime(entry.created_at)}</td>
                <td>
                  <Link to={`/transfers/${entry.transfer_id}`} className="mono">
                    {shortId(entry.transfer_id)}
                  </Link>
                </td>
                <td className={`num ${entry.amount_minor < 0 ? "debit" : "credit"}`}>
                  {formatMoney(entry.amount_minor, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {entries.length === 0 && !ledger.isPending && <p className="muted">No entries yet.</p>}
        {ledger.hasNextPage && (
          <button onClick={() => void ledger.fetchNextPage()} disabled={ledger.isFetchingNextPage}>
            {ledger.isFetchingNextPage ? "Loading…" : "Load more entries"}
          </button>
        )}
      </Card>
    </>
  );
}
