// Amounts are integer minor units end to end (cents for USD). The UI parses and formats them
// with string arithmetic, so a value like 0.1 + 0.2 never passes through a float.

export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** "12.34" -> 1234 for USD. Returns null for anything that is not a positive amount. */
export function parseAmount(input: string, currency: string): number | null {
  const digits = minorDigits(currency);
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^(\\d+)(?:\\.(\\d{1,${digits}}))?$`);
  const match = pattern.exec(input.trim());
  if (match === null) return null;
  const whole = match[1] ?? match[0];
  const fraction = (match[2] ?? "").padEnd(digits, "0");
  const minor = Number(whole + fraction);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

/** 1234 USD -> "$12.34"; -1234 -> "-$12.34". */
export function formatMoney(amountMinor: number, currency: string): string {
  const digits = minorDigits(currency);
  const negative = amountMinor < 0;
  const text = Math.abs(amountMinor).toString().padStart(digits + 1, "0");
  const whole = text.slice(0, text.length - digits) || "0";
  const fraction = text.slice(text.length - digits);
  const grouped = BigInt(whole).toLocaleString("en");
  const symbol = currencySymbol(currency);
  return `${negative ? "-" : ""}${symbol}${grouped}${digits ? "." + fraction : ""}`;
}

function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("en", { style: "currency", currency }).formatToParts(0);
    return parts.find((part) => part.type === "currency")?.value ?? `${currency} `;
  } catch {
    return `${currency} `;
  }
}
