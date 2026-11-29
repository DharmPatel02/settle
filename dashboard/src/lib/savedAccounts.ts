import { useSyncExternalStore } from "react";
import { readJson, writeJson } from "./storage";

// The API deliberately has no "list all accounts" endpoint (accounts are not scoped to an API
// client, so a list would expose everyone's). The dashboard remembers the accounts it created
// or looked up instead.
const KEY = "settle.accounts";
const listeners = new Set<() => void>();
let ids: string[] = readJson<string[]>(KEY, []);

function emit(next: string[]): void {
  ids = next;
  writeJson(KEY, next);
  listeners.forEach((listener) => listener());
}

export function rememberAccount(id: string): void {
  if (!ids.includes(id)) emit([...ids, id]);
}

export function forgetAccount(id: string): void {
  emit(ids.filter((saved) => saved !== id));
}

export function useSavedAccounts(): string[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => ids,
  );
}
