"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  applyTheme,
  DEFAULT_ACCENT_HEX,
  DEFAULT_THEME_MODE,
  normalizeHex,
  resolveIsDark,
  THEME_ACCENT_STORAGE_KEY,
  THEME_MODE_STORAGE_KEY,
  type ThemeMode,
} from "@/lib/theme";

interface ThemeContextValue {
  mode: ThemeMode;
  accentHex: string;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
  setAccentHex: (hex: string) => void;
  resetTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredMode(): ThemeMode {
  if (typeof window === "undefined") return DEFAULT_THEME_MODE;
  const saved = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
  if (saved === "system" || saved === "light" || saved === "dark") return saved;
  return DEFAULT_THEME_MODE;
}

function readStoredAccent(): string {
  if (typeof window === "undefined") return DEFAULT_ACCENT_HEX;
  const saved = window.localStorage.getItem(THEME_ACCENT_STORAGE_KEY);
  return (saved && normalizeHex(saved)) || DEFAULT_ACCENT_HEX;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(DEFAULT_THEME_MODE);
  const [accentHex, setAccentState] = useState<string>(DEFAULT_ACCENT_HEX);
  const [isDark, setIsDark] = useState<boolean>(false);
  const [hydrated, setHydrated] = useState<boolean>(false);

  // Sync initial preferences from localStorage on mount
  useEffect(() => {
    const initialMode = readStoredMode();
    const initialAccent = readStoredAccent();
    applyTheme(initialMode, initialAccent);
    const t = window.setTimeout(() => {
      setModeState(initialMode);
      setAccentState(initialAccent);
      setIsDark(resolveIsDark(initialMode));
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // Re-apply and subscribe to OS color scheme changes when mode === "system"
  useEffect(() => {
    if (!hydrated) return;
    applyTheme(mode, accentHex);
    const t = window.setTimeout(() => {
      setIsDark(resolveIsDark(mode));
    }, 0);

    if (mode !== "system" || !window.matchMedia) {
      return () => window.clearTimeout(t);
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      applyTheme("system", accentHex);
      setIsDark(media.matches);
    };
    media.addEventListener("change", onChange);
    return () => {
      window.clearTimeout(t);
      media.removeEventListener("change", onChange);
    };
  }, [mode, accentHex, hydrated]);

  const setMode = useCallback((nextMode: ThemeMode) => {
    setModeState(nextMode);
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, nextMode);
  }, []);

  const setAccentHex = useCallback((nextHex: string) => {
    const valid = normalizeHex(nextHex);
    if (!valid) return;
    setAccentState(valid);
    window.localStorage.setItem(THEME_ACCENT_STORAGE_KEY, valid);
  }, []);

  const resetTheme = useCallback(() => {
    setModeState(DEFAULT_THEME_MODE);
    setAccentState(DEFAULT_ACCENT_HEX);
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, DEFAULT_THEME_MODE);
    window.localStorage.setItem(THEME_ACCENT_STORAGE_KEY, DEFAULT_ACCENT_HEX);
  }, []);

  return (
    <ThemeContext.Provider
      value={{ mode, accentHex, isDark, setMode, setAccentHex, resetTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
