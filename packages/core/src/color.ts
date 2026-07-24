import type { Color } from "./types.ts";

export function colorFromHex(value: string, alpha = 1): Color {
  const hex = value.startsWith("#") ? value.slice(1) : value;
  const expanded = hex.length === 3
    ? [...hex].map((digit) => `${digit}${digit}`).join("")
    : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded) || !Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
    throw new Error(`Invalid hex color: ${value}`);
  }
  return [
    Number.parseInt(expanded.slice(0, 2), 16) / 255,
    Number.parseInt(expanded.slice(2, 4), 16) / 255,
    Number.parseInt(expanded.slice(4, 6), 16) / 255,
    alpha,
  ];
}

export function colorToHex(color: Color): string {
  return `#${color
    .slice(0, 3)
    .map((component) =>
      Math.round(Math.min(1, Math.max(0, component)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}
