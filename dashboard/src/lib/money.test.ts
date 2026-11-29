import { describe, expect, it } from "vitest";
import { formatMoney, minorDigits, parseAmount } from "./money";

describe("parseAmount", () => {
  it("converts a decimal string to integer minor units without floats", () => {
    expect(parseAmount("12.34", "USD")).toBe(1234);
    expect(parseAmount("0.1", "USD")).toBe(10);
    expect(parseAmount("0.29", "USD")).toBe(29); // 0.29 * 100 is 28.999999999999996 in floats
    expect(parseAmount("1000", "USD")).toBe(100_000);
  });

  it("follows the currency's minor unit", () => {
    expect(minorDigits("JPY")).toBe(0);
    expect(parseAmount("500", "JPY")).toBe(500);
    expect(parseAmount("5.5", "JPY")).toBeNull();
  });

  it("rejects zero, negatives, extra decimals and junk", () => {
    for (const input of ["0", "0.00", "-5", "1.234", "1e3", "abc", "", "1,000"]) {
      expect(parseAmount(input, "USD")).toBeNull();
    }
  });

  it("rejects amounts beyond the safe integer range", () => {
    expect(parseAmount("99999999999999999", "USD")).toBeNull();
  });
});

describe("formatMoney", () => {
  it("formats minor units with the currency symbol and grouping", () => {
    expect(formatMoney(1234, "USD")).toBe("$12.34");
    expect(formatMoney(5, "USD")).toBe("$0.05");
    expect(formatMoney(-123_456_789, "USD")).toBe("-$1,234,567.89");
    expect(formatMoney(500, "JPY")).toBe("¥500");
  });
});
