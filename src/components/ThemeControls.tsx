"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import { useTheme } from "./ThemeProvider";
import {
  isMonochromeHex,
  normalizeHex,
  PRESET_ACCENTS,
  type ThemeMode,
} from "@/lib/theme";

const MODE_OPTIONS: {
  value: ThemeMode;
  label: string;
  icon: React.ReactNode;
}[] = [
  {
    value: "system",
    label: "Систем",
    icon: <Monitor className="h-3.5 w-3.5" aria-hidden="true" />,
  },
  {
    value: "light",
    label: "Гэрэлтэй",
    icon: <Sun className="h-3.5 w-3.5" aria-hidden="true" />,
  },
  {
    value: "dark",
    label: "Харанхуй",
    icon: <Moon className="h-3.5 w-3.5" aria-hidden="true" />,
  },
];

export function ThemeControls() {
  const { mode, accentHex, setMode, setAccentHex, resetTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState(accentHex);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setHexDraft(accentHex), 0);
    return () => window.clearTimeout(t);
  }, [accentHex]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const handleHexInputChange = (val: string) => {
    setHexDraft(val);
    const valid = normalizeHex(val);
    if (valid) {
      setAccentHex(valid);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Загвар болон өнгө тохируулах"
        aria-expanded={open}
        aria-haspopup="dialog"
        className="ink-btn-ghost relative h-9 w-9 rounded-full cursor-pointer"
      >
        <Moon className="h-4 w-4 dark:hidden" aria-hidden="true" />
        <Sun className="hidden h-4 w-4 dark:block" aria-hidden="true" />
        <span
          aria-hidden="true"
          className="absolute bottom-1 right-1 h-2 w-2 rounded-full border border-surface"
          style={
            isMonochromeHex(accentHex)
              ? {
                  background:
                    "linear-gradient(135deg, #141413 50%, #f4f3ef 50%)",
                }
              : { backgroundColor: accentHex }
          }
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Харагдах горим ба өнгөний тохиргоо"
          className="ink-card absolute right-0 mt-2.5 w-72 max-w-[calc(100vw-1.5rem)] p-4 z-50 overscroll-contain shadow-xl"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-text">Харагдах горим</span>
            <button
              type="button"
              onClick={resetTheme}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-text-muted hover:text-text cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Анхны төлөв
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1 mb-4">
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(opt.value)}
                  className={`flex min-h-[36px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold cursor-pointer ${
                    active
                      ? "bg-accent text-accent-fg border border-transparent"
                      : "text-text-muted hover:text-text border border-transparent"
                  }`}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mb-2 text-xs font-bold text-text">Үндсэн өнгө</div>
          <div className="flex items-center justify-between gap-1.5 mb-3">
            {PRESET_ACCENTS.map((preset) => {
              const selected =
                accentHex.toLowerCase() === preset.hex.toLowerCase();
              const isMono = isMonochromeHex(preset.hex);
              return (
                <button
                  key={preset.hex}
                  type="button"
                  onClick={() => setAccentHex(preset.hex)}
                  aria-label={`${preset.name} өнгө сонгох`}
                  aria-pressed={selected}
                  className="relative flex h-8 w-8 items-center justify-center rounded-full border border-border-strong transition-transform hover:scale-110 cursor-pointer"
                  style={
                    isMono
                      ? {
                          background:
                            "linear-gradient(135deg, #141413 50%, #f4f3ef 50%)",
                        }
                      : { backgroundColor: preset.hex }
                  }
                >
                  {selected && (
                    <Check
                      className={`h-3.5 w-3.5 drop-shadow-xs ${
                        isMono ? "text-white mix-blend-difference" : "text-white"
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 pt-2.5 border-t border-border">
            <label className="relative flex h-9 w-11 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-border">
              <span className="visually-hidden">Дурын өнгө сонгох</span>
              <input
                type="color"
                value={accentHex}
                onChange={(e) => setAccentHex(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              <span
                className="h-full w-full"
                style={{ backgroundColor: accentHex }}
              />
            </label>
            <input
              type="text"
              value={hexDraft}
              onChange={(e) => handleHexInputChange(e.target.value)}
              placeholder="#e5c17b"
              maxLength={7}
              spellCheck={false}
              aria-label="Hex өнгөний код"
              className="ink-input h-9 min-h-[36px] font-mono text-xs"
            />
          </div>
        </div>
      )}
    </div>
  );
}
