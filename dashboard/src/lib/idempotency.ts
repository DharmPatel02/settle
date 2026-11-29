import { useCallback, useRef } from "react";

/**
 * One Idempotency-Key per logical submission.
 *
 * keyFor() returns the same key until settle() is called, as long as the request body is the
 * same. A retry after a timeout, a 409 (still in progress), a 429 or a 5xx therefore reuses the
 * key, and the server either finishes the original transfer or replays its stored answer: the
 * money moves at most once. Changing the form, or a final answer, starts a new submission.
 */
export function useIdempotencyKey() {
  const pending = useRef<{ key: string; body: string } | null>(null);

  const keyFor = useCallback((body: unknown): string => {
    const serialized = JSON.stringify(body);
    if (pending.current === null || pending.current.body !== serialized) {
      pending.current = { key: crypto.randomUUID(), body: serialized };
    }
    return pending.current.key;
  }, []);

  const settle = useCallback(() => {
    pending.current = null;
  }, []);

  return { keyFor, settle };
}

/** Answers worth retrying with the same key: the request may not have finished. */
export function isRetryable(status: number | undefined): boolean {
  return status === undefined || status === 409 || status === 429 || status >= 500;
}

/**
 * Blocks a second submit while the first is in flight. Mutation state (isPending) only updates
 * after a re-render, so a fast double-click would otherwise fire twice. Both requests would
 * carry the same key and the server would apply only one, but the UI should not rely on that.
 */
export function useSubmitGuard() {
  const busy = useRef(false);
  const tryStart = useCallback((): boolean => {
    if (busy.current) return false;
    busy.current = true;
    return true;
  }, []);
  const done = useCallback(() => {
    busy.current = false;
  }, []);
  return { tryStart, done };
}
