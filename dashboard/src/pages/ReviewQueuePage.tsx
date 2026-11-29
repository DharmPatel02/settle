import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { call, payments, type Transfer } from "../api/client";
import { useReviewQueue } from "../api/queries";
import { Card, ErrorBox, formatTime, shortId } from "../components/ui";
import { formatMoney } from "../lib/money";

type Decision = "approve" | "decline";

export function ReviewQueuePage() {
  const queryClient = useQueryClient();
  const queue = useReviewQueue();

  const decide = useMutation({
    mutationFn: async ({ transfer, decision }: { transfer: Transfer; decision: Decision }) => {
      const params = { params: { path: { transfer_id: transfer.id } } };
      return decision === "approve"
        ? call(payments.POST("/admin/transfers/{transfer_id}/approve", params))
        : call(payments.POST("/admin/transfers/{transfer_id}/decline", params));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["review"] }),
  });

  const items = queue.data ?? [];
  return (
    <Card title="Review queue">
      <p className="muted">
        Transfers the risk model held for a person to check, oldest first. Approving moves the
        money (and can still fail on insufficient funds); declining moves nothing. Needs an admin
        API key.
      </p>
      <ErrorBox error={queue.error ?? decide.error} />
      {queue.isSuccess && items.length === 0 && <p className="muted">Nothing to review.</p>}
      {items.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Held at</th>
              <th>Transfer</th>
              <th className="num">Amount</th>
              <th className="num">Risk score</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((transfer) => {
              const busy = decide.isPending && decide.variables?.transfer.id === transfer.id;
              return (
                <tr key={transfer.id}>
                  <td>{formatTime(transfer.created_at)}</td>
                  <td>
                    <Link to={`/transfers/${transfer.id}`} className="mono">
                      {shortId(transfer.id)}
                    </Link>
                  </td>
                  <td className="num">{formatMoney(transfer.amount_minor, transfer.currency)}</td>
                  <td className="num">{transfer.risk_score?.toFixed(3) ?? "fallback"}</td>
                  <td className="actions">
                    <button
                      disabled={busy}
                      onClick={() => decide.mutate({ transfer, decision: "approve" })}
                    >
                      Approve
                    </button>
                    <button
                      className="danger"
                      disabled={busy}
                      onClick={() => decide.mutate({ transfer, decision: "decline" })}
                    >
                      Decline
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}
