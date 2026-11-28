import { RGBA } from "@opentui/core"

// OKLCH helpers ported from opencode's theme package (packages/theme/src/tui/color.ts).

export type Oklch = { l: number; c: number; h: number }

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function linear(value: number) {
  if (value <= 0.04045) return value / 12.92
  return Math.pow((value + 0.055) / 1.055, 2.4)
}

function gamma(value: number) {
  if (value <= 0.0031308) return value * 12.92
  return 1.055 * Math.pow(value, 1 / 2.4) - 0.055
}

export function oklch(color: RGBA): Oklch {
  const [r, g, b] = color.toInts().map((value) => linear(value / 255))
  const l = Math.cbrt(0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!)
  const m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!)
  const s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const angle = Math.atan2(bb, a) * (180 / Math.PI)
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.sqrt(a * a + bb * bb),
    h: angle < 0 ? angle + 360 : angle,
  }
}

function srgb(color: Oklch) {
  const a = color.c * Math.cos((color.h * Math.PI) / 180)
  const b = color.c * Math.sin((color.h * Math.PI) / 180)
  const l = Math.pow(color.l + 0.3963377774 * a + 0.2158037573 * b, 3)
  const m = Math.pow(color.l - 0.1055613458 * a - 0.0638541728 * b, 3)
  const s = Math.pow(color.l - 0.0894841775 * a - 1.291485548 * b, 3)
  return [
    gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

function inside(color: Oklch) {
  return srgb(color).every((value) => value >= 0 && value <= 1)
}

/** Converts back to RGB, lowering chroma until the color fits in sRGB. */
export function rgba(color: Oklch, alpha = 1): RGBA {
  const base = { l: clamp(color.l, 0, 1), c: Math.max(0, color.c), h: ((color.h % 360) + 360) % 360 }
  const fitted = inside(base)
    ? base
    : (Array.from({ length: 24 }, (_, index) => ({ ...base, c: base.c * Math.pow(0.9, index + 1) })).find(inside) ?? {
        ...base,
        c: 0,
      })
  const [r, g, b] = srgb(fitted).map((value) => Math.round(clamp(value, 0, 1) * 255))
  return RGBA.fromInts(r!, g!, b!, Math.round(alpha * 255))
}

export function mix(start: Oklch, end: Oklch, amount: number): Oklch {
  const from = start.c > 0.002 ? start.h : end.h
  const to = end.c > 0.002 ? end.h : from
  const hue = ((((to - from) % 360) + 540) % 360) - 180
  return {
    l: start.l + (end.l - start.l) * amount,
    c: start.c + (end.c - start.c) * amount,
    h: from + hue * amount,
  }
}

export function luminance(color: RGBA) {
  const channel = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

export function contrast(first: RGBA, second: RGBA) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (lighter! + 0.05) / (darker! + 0.05)
}
