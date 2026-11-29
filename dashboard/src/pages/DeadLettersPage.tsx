import { useMutation, useQueryClient } from "@tanstack/react-query";
import { call, webhooks } from "../api/client";
import { useDeadLetters } from "../api/queries";
import { Card, ErrorBox, formatTime, shortId } from "../components/ui";

export function DeadLettersPage() {
  const queryClient = useQueryClient();
  const dlq = useDeadLetters();

  const replay = useMutation({
    mutationFn: async (deliveryId: string) =>
      call(
        webhooks.POST("/admin/dlq/{delivery_id}/replay", {
          params: { path: { delivery_id: deliveryId } },
        }),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["dlq"] }),
  });

  const items = dlq.data ?? [];
  return (
    <Card title="Dead letters">
      <p className="muted">
        Webhook deliveries that used up every retry. Replay one after the merchant is fixed: it
        gets a fresh set of attempts and goes back to the delivery worker. Needs the
        webhook-service admin token.
      </p>
      <ErrorBox error={dlq.error ?? replay.error} />
      {dlq.isSuccess && items.length === 0 && <p className="muted">The queue is empty.</p>}
      {items.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Created</th>
              <th>Event</th>
              <th>URL</th>
              <th className="num">Attempts</th>
              <th>Last error</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((delivery) => (
              <tr key={delivery.id}>
                <td>{formatTime(delivery.created_at)}</td>
                <td className="mono">{shortId(delivery.event_id)}</td>
                <td className="mono wrap">{delivery.url}</td>
                <td className="num">{delivery.attempts}</td>
                <td className="wrap">{delivery.last_error ?? ""}</td>
                <td>
                  <button
                    disabled={replay.isPending && replay.variables === delivery.id}
                    onClick={() => replay.mutate(delivery.id)}
                  >
                    Replay
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
