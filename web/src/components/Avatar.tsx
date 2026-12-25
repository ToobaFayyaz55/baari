import type { Address } from "viem";

const colors = ["#1f5fa8", "#14663f", "#8a4b00", "#6a2c91", "#0f7177", "#b3122a", "#3d4a6b", "#a34a76"];

/** Two colours taken from the address, so the same member looks the same everywhere. */
export function avatarColors(address: Address) {
  const seed = parseInt(address.slice(2, 10), 16);
  const first = seed % colors.length;
  const second = (first + 1 + ((seed >>> 8) % (colors.length - 1))) % colors.length;
  return [colors[first], colors[second], (seed >>> 16) % 180] as const;
}

export function Avatar({ address }: { address: Address }) {
  const [first, second, angle] = avatarColors(address);
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{ background: `linear-gradient(${angle}deg, ${first} 50%, ${second} 50%)` }}
    />
  );
}
