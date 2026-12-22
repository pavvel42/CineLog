// ==========================================================================
// CineLog - Paleta Material 3 Expressive liczona z koloru przewodniego
// ==========================================================================

import { Blend, Hct, SchemeTonalSpot, TonalPalette, argbFromHex, hexFromArgb } from '../vendor/material-color-utilities.js';

export const DEFAULT_SEED = "#9333ea";
export const PALETTE_CACHE_KEY = "cinelog_palette";

const SCHEME_ROLES = [
  "primary", "onPrimary", "primaryContainer", "onPrimaryContainer",
  "secondary", "onSecondary", "secondaryContainer", "onSecondaryContainer",
  "tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer",
  "error", "onError", "errorContainer", "onErrorContainer",
  "background", "onBackground", "surface", "onSurface", "onSurfaceVariant", "surfaceTint",
  "surfaceContainerLowest", "surfaceContainerLow", "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest",
  "outline", "outlineVariant", "inverseSurface", "inverseOnSurface", "inversePrimary",
];

// Kolory znaczeniowe spoza schematu M3; harmonizowane z kolorem przewodnim.
const EXTENDED_COLORS = { success: "#10b981", warning: "#f59e0b", info: "#38bdf8", favorite: "#e11d48" };
const EXTENDED_TONES = {
  dark: { color: 80, on: 20, container: 30, onContainer: 90 },
  light: { color: 40, on: 100, container: 90, onContainer: 30 },
};

const toKebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function normalizeSeed(seed) {
  const value = String(seed || "").trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(value)) return value;
  if (/^#[0-9a-f]{3}$/.test(value)) return `#${[...value.slice(1)].map((c) => c + c).join("")}`;
  return DEFAULT_SEED;
}

/** Role kolorów M3 (nazwa bez prefiksu `--md-sys-color-` → hex) dla koloru przewodniego i trybu. */
export function buildPalette(seed, mode) {
  const source = argbFromHex(normalizeSeed(seed));
  const scheme = new SchemeTonalSpot(Hct.fromInt(source), mode === "dark", 0, "2025");
  const palette = Object.fromEntries(SCHEME_ROLES.map((role) => [toKebab(role), hexFromArgb(scheme[role])]));

  const tones = EXTENDED_TONES[mode === "dark" ? "dark" : "light"];
  for (const [name, hex] of Object.entries(EXTENDED_COLORS)) {
    const tonal = TonalPalette.fromInt(Blend.harmonize(argbFromHex(hex), source));
    palette[name] = hexFromArgb(tonal.tone(tones.color));
    palette[`on-${name}`] = hexFromArgb(tonal.tone(tones.on));
    palette[`${name}-container`] = hexFromArgb(tonal.tone(tones.container));
    palette[`on-${name}-container`] = hexFromArgb(tonal.tone(tones.onContainer));
  }
  return palette;
}
