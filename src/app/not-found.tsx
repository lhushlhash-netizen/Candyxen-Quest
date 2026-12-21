import React from "react";
import Link from "next/link";
import { ArrowLeft, SearchX } from "lucide-react";

export default function NotFoundPage() {
  return (
    <div className="ink-card mx-auto max-w-md p-6 text-center space-y-4">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border-strong bg-surface-2 text-text">
        <SearchX className="h-6 w-6" aria-hidden="true" />
      </span>
      <div className="space-y-1">
        <p className="font-mono text-xs font-bold uppercase tracking-wider text-accent-text">
          404
        </p>
        <h1 className="font-display text-lg font-bold text-text">
          Хуудас олдсонгүй
        </h1>
        <p className="text-xs text-text-muted leading-relaxed">
          Таны хайсан хуудас устсан эсвэл хаяг нь өөрчлөгдсөн байна.
        </p>
      </div>
      <Link
        href="/"
        className="ink-btn-primary min-h-[40px] gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Нүүр хуудас руу буцах
      </Link>
    </div>
  );
}
