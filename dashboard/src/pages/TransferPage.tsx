import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useTransfer } from "../api/queries";
import { Card, ErrorBox, formatTime, StatusBadge } from "../components/ui";
import { formatMoney } from "../lib/money";

export function TransferLookupPage() {
  const navigate = useNavigate();
  const [transferId, setTransferId] = useState("");
  return (
    <Card title="Find a transfer">
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          if (transferId.trim()) void navigate(`/transfers/${transferId.trim()}`);
        }}
      >
        <label>
          Transfer ID
          <input
            className="mono"
            value={transferId}
            onChange={(event) => setTransferId(event.target.value)}
          />
        </label>
        <button type="submit" disabled={!transferId.trim()}>
          Open
        </button>
      </form>
    </Card>
  );
}

export function TransferPage() {
  const { transferId } = useParams();
  const { data: transfer, error } = useTransfer(transferId);
  return (
    <Card title="Transfer">
      <ErrorBox error={error} />
      {transfer && (
        <dl className="facts">
          <dt>Status</dt>
          <dd>
            <StatusBadge status={transfer.status} />
          </dd>
          <dt>Amount</dt>
          <dd className="big">{formatMoney(transfer.amount_minor, transfer.currency)}</dd>
          <dt>From</dt>
          <dd>
            <Link to={`/accounts/${transfer.from_account_id}`} className="mono">
              {transfer.from_account_id}
            </Link>
          </dd>
          <dt>To</dt>
          <dd>
            <Link to={`/accounts/${transfer.to_account_id}`} className="mono">
              {transfer.to_account_id}
            </Link>
          </dd>
          <dt>Risk score</dt>
          <dd>
            {transfer.risk_score === null || transfer.risk_score === undefined
              ? "Not scored (fallback policy)"
              : `${transfer.risk_score.toFixed(3)} (model ${transfer.risk_model_version})`}
          </dd>
          {transfer.failure_reason && (
            <>
              <dt>Reason</dt>
              <dd>{transfer.failure_reason}</dd>
            </>
          )}
          <dt>Created</dt>
          <dd>{formatTime(transfer.created_at)}</dd>
          <dt>Updated</dt>
          <dd>{formatTime(transfer.updated_at)}</dd>
          <dt>ID</dt>
          <dd className="mono">{transfer.id}</dd>
        </dl>
      )}
    </Card>
  );
}
