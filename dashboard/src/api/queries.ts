import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { call, payments, webhooks } from "./client";

export function useAccount(accountId: string | undefined) {
  return useQuery({
    queryKey: ["account", accountId],
    enabled: Boolean(accountId),
    queryFn: async () =>
      (
        await call(
          payments.GET("/v1/accounts/{account_id}", {
            params: { path: { account_id: accountId! } },
          }),
        )
      ).data,
  });
}

export function useLedger(accountId: string) {
  return useInfiniteQuery({
    queryKey: ["entries", accountId],
    initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam }) =>
      (
        await call(
          payments.GET("/v1/accounts/{account_id}/entries", {
            params: { path: { account_id: accountId }, query: { cursor: pageParam, limit: 20 } },
          }),
        )
      ).data,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export function useTransfer(transferId: string | undefined) {
  return useQuery({
    queryKey: ["transfer", transferId],
    enabled: Boolean(transferId),
    queryFn: async () =>
      (
        await call(
          payments.GET("/v1/transfers/{transfer_id}", {
            params: { path: { transfer_id: transferId! } },
          }),
        )
      ).data,
  });
}

export function useReviewQueue() {
  return useQuery({
    queryKey: ["review"],
    queryFn: async () => (await call(payments.GET("/admin/transfers/review"))).data,
  });
}

export function useDeadLetters() {
  return useQuery({
    queryKey: ["dlq"],
    queryFn: async () => (await call(webhooks.GET("/admin/dlq"))).data,
  });
}
