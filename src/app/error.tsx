"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function GlobalErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="ink-card mx-auto max-w-md p-6 text-center space-y-4">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-danger/15 text-danger">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </span>
      <div className="space-y-1">
        <h1 className="font-display text-lg font-bold text-text">
          Түр зуурын саатал гарлаа
        </h1>
        <p className="text-xs text-text-muted leading-relaxed">
          Хуудсыг ачаалах үед алдаа гарлаа. Та дахин ачаалах товчийг дарж
          оролдоно уу.
        </p>
      </div>
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => reset()}
          className="ink-btn-primary min-h-[40px] gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Дахин оролдоно уу
        </button>
        <Link
          href="/"
          className="ink-btn-secondary min-h-[40px] rounded-lg px-4 py-2 text-xs font-semibold"
        >
          Нүүр хуудас
        </Link>
      </div>
    </div>
  );
}
