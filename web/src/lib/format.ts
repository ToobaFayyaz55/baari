import type { Address } from "viem";

/** Amounts are stored in paisa: 100 = 1 rupee. */
export function rupees(amount: bigint) {
  const value = Number(amount) / 100;
  return "Rs " + value.toLocaleString("en-PK", { maximumFractionDigits: 2 });
}

/** Turns "5,000.50" into paisa, or null when it is not a valid amount. */
export function parseRupees(text: string): bigint | null {
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text.replaceAll(",", "").trim());
  if (!match) return null;
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

export const shortAddress = (address: Address) => `${address.slice(0, 6)}…${address.slice(-4)}`;

const units: [string, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** 5400 becomes "1 hour 30 minutes". */
export function duration(seconds: number) {
  const parts: string[] = [];
  for (const [name, size] of units) {
    const count = Math.floor(seconds / size);
    seconds -= count * size;
    if (count > 0) parts.push(`${count} ${name}${count === 1 ? "" : "s"}`);
  }
  return parts.slice(0, 2).join(" ") || "less than a minute";
}

export const date = (seconds: bigint) =>
  new Date(Number(seconds) * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
