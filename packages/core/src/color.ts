import type { Color } from "./types.ts";

/** Converts a three- or six-digit CSS hex color into linear RGBA and throws for invalid syntax. */
export function colorFromHex(value: string, alpha = 1): Color {
  const hex = value.startsWith("#") ? value.slice(1) : value;
  const expanded = hex.length === 3
    ? [...hex].map((digit) => `${digit}${digit}`).join("")
    : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded) || !Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
    throw new Error(`Invalid hex color: ${value}`);
  }
  return [
    srgbToLinear(Number.parseInt(expanded.slice(0, 2), 16) / 255),
    srgbToLinear(Number.parseInt(expanded.slice(2, 4), 16) / 255),
    srgbToLinear(Number.parseInt(expanded.slice(4, 6), 16) / 255),
    alpha,
  ];
}

/** Encodes a linear RGBA tuple as a CSS color; returns it in lowercase six-digit hex, omitting alpha. */
export function colorToHex(color: Color): string {
  return `#${color
    .slice(0, 3)
    .map((component) =>
      Math.round(linearToSrgb(Math.min(1, Math.max(0, component))) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
}
