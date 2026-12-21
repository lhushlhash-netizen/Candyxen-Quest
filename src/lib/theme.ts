export type ThemeMode = "system" | "light" | "dark";

export interface AccentPreset {
  name: string;
  hex: string;
}

export const DEFAULT_THEME_MODE: ThemeMode = "dark";
export const DEFAULT_ACCENT_HEX = "#e5c17b";

export const THEME_MODE_STORAGE_KEY = "theme_mode_v4";
export const THEME_ACCENT_STORAGE_KEY = "theme_accent_v4";

export const PRESET_ACCENTS: AccentPreset[] = [
  { name: "Шампань алт (Үндсэн)", hex: "#e5c17b" },
  { name: "Маргад ногоон", hex: "#10b981" },
  { name: "Цагаан платинум", hex: "#f5f5f7" },
  { name: "Шүрэн улаан", hex: "#d84a32" },
  { name: "Цэнхэр сафир", hex: "#38bdf8" },
];

export interface AccentTokens {
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentFg: string;
  accentText: string;
  accentBorder: string;
  accentGlow: string;
}

export function normalizeHex(input: string): string | null {
  const cleaned = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split("")
      .map((ch) => ch + ch)
      .join("");
    return `#${expanded.toLowerCase()}`;
  }
  return null;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const valid = normalizeHex(hex) ?? DEFAULT_ACCENT_HEX;
  const raw = valid.slice(1);
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
}

function rgbToHsl(
  r: number,
  g: number,
  b: number
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;

  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }

  return { h: h / 6, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  let r: number;
  let g: number;
  let b: number;

  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  const toHex = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n * 255)))
      .toString(16)
      .padStart(2, "0");

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function relativeLuminance(r: number, g: number, b: number): number {
  const channel = (v: number) => {
    const srgb = v / 255;
    return srgb <= 0.03928
      ? srgb / 12.92
      : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function isMonochromeHex(hexInput: string): boolean {
  const normalized = (normalizeHex(hexInput) ?? DEFAULT_ACCENT_HEX).toLowerCase();
  if (
    normalized === "#141413" ||
    normalized === "#18181b" ||
    normalized === "#f5f5f7" ||
    normalized === "#ffffff"
  ) {
    return true;
  }
  const { r, g, b } = hexToRgb(normalized);
  const { s, l } = rgbToHsl(r, g, b);
  return s < 0.12 && (l < 0.22 || l > 0.85);
}

export function computeAccentTokens(
  hexInput: string,
  isDark = true
): AccentTokens {
  const accent = normalizeHex(hexInput) ?? DEFAULT_ACCENT_HEX;

  // Signature Champagne Gold (Dark #000000) / Burnished Gold (Gallery Light)
  if (accent === "#e5c17b" || accent === "#8f6b29") {
    if (isDark) {
      return {
        accent: "#e5c17b",
        accentHover: "#f0d294",
        accentSoft: "rgba(229, 193, 123, 0.11)",
        accentFg: "#000000",
        accentText: "#e5c17b",
        accentBorder: "rgba(229, 193, 123, 0.30)",
        accentGlow: "rgba(229, 193, 123, 0.18)",
      };
    }
    return {
      accent: "#8f6b29",
      accentHover: "#75561e",
      accentSoft: "rgba(143, 107, 41, 0.09)",
      accentFg: "#ffffff",
      accentText: "#7c5c20",
      accentBorder: "rgba(143, 107, 41, 0.28)",
      accentGlow: "rgba(143, 107, 41, 0.14)",
    };
  }

  // Adaptive Platinum Monochrome (Bone White on Pure Black, Obsidian on Gallery White)
  if (isMonochromeHex(accent)) {
    if (isDark) {
      return {
        accent: "#f5f5f7",
        accentHover: "#e4e4e7",
        accentSoft: "rgba(245, 245, 247, 0.09)",
        accentFg: "#000000",
        accentText: "#f5f5f7",
        accentBorder: "rgba(255, 255, 255, 0.24)",
        accentGlow: "rgba(255, 255, 255, 0.12)",
      };
    }
    return {
      accent: "#0a0a0a",
      accentHover: "#262626",
      accentSoft: "rgba(10, 10, 10, 0.06)",
      accentFg: "#ffffff",
      accentText: "#0a0a0a",
      accentBorder: "rgba(10, 10, 10, 0.22)",
      accentGlow: "rgba(10, 10, 10, 0.10)",
    };
  }

  const { r, g, b } = hexToRgb(accent);
  const { h, s, l } = rgbToHsl(r, g, b);

  const hoverL = l > 0.18 ? Math.max(0.08, l - 0.08) : Math.min(0.88, l + 0.1);
  const accentHover = hslToHex(h, s, hoverL);
  const accentSoft = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.14 : 0.09})`;

  const lum = relativeLuminance(r, g, b);
  const accentFg = lum > 0.36 ? "#000000" : "#ffffff";

  const textL = isDark ? Math.min(0.84, Math.max(0.6, l)) : Math.min(0.32, l);
  const accentText = hslToHex(h, Math.min(1, s * (isDark ? 0.92 : 1)), textL);

  const accentBorder = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.34 : 0.26})`;
  const accentGlow = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.18 : 0.12})`;

  return {
    accent,
    accentHover,
    accentSoft,
    accentFg,
    accentText,
    accentBorder,
    accentGlow,
  };
}

export function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return true;
}

export function applyTheme(mode: ThemeMode, accentHex: string): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const isDark = resolveIsDark(mode);

  root.classList.toggle("dark", isDark);
  root.style.colorScheme = isDark ? "dark" : "light";

  const tokens = computeAccentTokens(accentHex, isDark);
  root.style.setProperty("--accent", tokens.accent);
  root.style.setProperty("--accent-hover", tokens.accentHover);
  root.style.setProperty("--accent-soft", tokens.accentSoft);
  root.style.setProperty("--accent-fg", tokens.accentFg);
  root.style.setProperty("--accent-text", tokens.accentText);
  root.style.setProperty("--accent-border", tokens.accentBorder);
  root.style.setProperty("--accent-glow", tokens.accentGlow);
}
