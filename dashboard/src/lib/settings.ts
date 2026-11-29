import { useSyncExternalStore } from "react";
import { readJson, writeJson } from "./storage";

export interface Settings {
  /** payments-api key (X-API-Key). An admin key also unlocks the review queue. */
  apiKey: string;
  /** webhook-service admin token (X-Admin-Token), for the dead-letter queue. */
  adminToken: string;
}

const KEY = "settle.settings";
const listeners = new Set<() => void>();
let current: Settings = readJson<Settings>(KEY, { apiKey: "", adminToken: "" });

export function getSettings(): Settings {
  return current;
}

export function saveSettings(next: Settings): void {
  current = next;
  writeJson(KEY, next);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings);
}
