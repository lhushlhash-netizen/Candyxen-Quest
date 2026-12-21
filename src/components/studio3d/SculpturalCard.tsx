"use client";

import React, { useEffect, useRef } from "react";

interface SculpturalCardProps {
  children: React.ReactNode;
  className?: string;
  as?: "div" | "article" | "section";
  maxTilt?: number;
}

/**
 * Button-safe spatial depth card for Alabaster & Ink minimalism.
 * Automatically flattens to 0deg whenever pointer is inside or within 28px
 * of any interactive element so 3D tilt never interferes with clicking.
 */
export function SculpturalCard({
  children,
  className = "",
  as = "div",
  maxTilt = 2.6,
}: SculpturalCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number>(0);
  const finePointerRef = useRef(false);

  useEffect(() => {
    finePointerRef.current = window.matchMedia("(pointer: fine)").matches;
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const resetTilt = () => {
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    const el = cardRef.current;
    if (!el) return;
    delete el.dataset.tilting;
    el.style.removeProperty("--rx");
    el.style.removeProperty("--ry");
    el.style.setProperty("--sheen", "0");
  };

  const isNearInteractive = (
    el: HTMLElement,
    target: EventTarget | null,
    clientX: number,
    clientY: number
  ) => {
    const targetEl = target instanceof Element ? target : null;
    if (
      targetEl?.closest(
        "button, a, input, select, textarea, label, [role='button']"
      )
    ) {
      return true;
    }

    const controls = el.querySelectorAll(
      "button, a, input, select, textarea, [role='button']"
    );
    const margin = 28;
    for (let i = 0; i < controls.length; i++) {
      const rect = controls[i].getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (
        clientX >= rect.left - margin &&
        clientX <= rect.right + margin &&
        clientY >= rect.top - margin &&
        clientY <= rect.bottom + margin
      ) {
        return true;
      }
    }
    return false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!finePointerRef.current || e.pointerType !== "mouse") return;
    const el = cardRef.current;
    if (!el) return;

    const clientX = e.clientX;
    const clientY = e.clientY;
    const target = e.target;

    if (isNearInteractive(el, target, clientX, clientY)) {
      resetTilt();
      return;
    }

    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);

    rafRef.current = window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const px = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const py = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      const rx = ((0.5 - py) * 2 * maxTilt).toFixed(2);
      const ry = ((px - 0.5) * 2 * maxTilt).toFixed(2);

      el.dataset.tilting = "true";
      el.style.setProperty("--rx", `${rx}deg`);
      el.style.setProperty("--ry", `${ry}deg`);
      el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
      el.style.setProperty("--sheen", "1");
    });
  };

  const Tag = as;

  return (
    <Tag
      ref={cardRef as never}
      onPointerMove={handlePointerMove}
      onPointerDown={resetTilt}
      onFocusCapture={resetTilt}
      onPointerLeave={resetTilt}
      className={`sculpt-card ${className}`}
    >
      {children}
    </Tag>
  );
}

export function DepthLayer({
  children,
  depth = "float",
  className = "",
}: {
  children: React.ReactNode;
  depth?: "float" | "peak";
  className?: string;
}) {
  return (
    <div
      className={`${
        depth === "peak" ? "sculpt-layer-peak" : "sculpt-layer-float"
      } ${className}`}
    >
      {children}
    </div>
  );
}
