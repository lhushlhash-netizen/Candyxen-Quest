"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";

interface BurstPoint {
  x: number;
  y: number;
}

const BURST_PALETTE = [
  "#141413", // Ink
  "#D84A32", // CandyXen Coral
  "#0F7653", // Quiet Emerald
  "#D97706", // Warm Amber
  "#EAE8E3", // Alabaster Edge
  "#66645E", // Warm Graphite
];

export function launchRewardBurst(
  origin?: HTMLElement | BurstPoint | null,
  label?: string
) {
  if (typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let cx = window.innerWidth / 2;
  let cy = window.innerHeight * 0.42;

  if (origin && "getBoundingClientRect" in origin) {
    const rect = origin.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      cx = rect.left + rect.width / 2;
      cy = rect.top + rect.height / 2;
    }
  } else if (origin && "x" in origin && "y" in origin) {
    cx = origin.x;
    cy = origin.y;
  }

  const stage = document.createElement("div");
  stage.setAttribute("aria-hidden", "true");
  stage.className = "fixed inset-0 pointer-events-none z-[95] overflow-hidden";

  const isDark = document.documentElement.classList.contains("dark");

  const wave = document.createElement("span");
  wave.className = "ink-burst-wave border border-[#D84A32]/70";
  wave.style.left = `${cx}px`;
  wave.style.top = `${cy}px`;
  wave.style.width = "64px";
  wave.style.height = "64px";
  stage.appendChild(wave);

  const count = 16;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (i % 2 === 0 ? 0.12 : -0.12);
    const dist = 48 + (i % 4) * 24;
    const dx = Math.round(Math.cos(angle) * dist);
    const dy = Math.round(Math.sin(angle) * dist - 20);
    const rx = (i % 2 === 0 ? 1 : -1) * (150 + i * 24);
    const ry = (i % 3 === 0 ? -1 : 1) * (190 + i * 20);
    const rz = (i % 2 === 0 ? 1 : -1) * (110 + i * 16);

    const shard = document.createElement("span");
    shard.className = "ink-burst-shard";
    shard.style.left = `${cx}px`;
    shard.style.top = `${cy}px`;
    shard.style.setProperty("--dx", `${dx}px`);
    shard.style.setProperty("--dy", `${dy}px`);
    shard.style.setProperty("--rx", `${rx}deg`);
    shard.style.setProperty("--ry", `${ry}deg`);
    shard.style.setProperty("--rz", `${rz}deg`);
    shard.style.setProperty("--scale", i % 3 === 0 ? "0.2" : "0.4");

    const size = i % 3 === 0 ? 9 : 7;
    let color = BURST_PALETTE[i % BURST_PALETTE.length];
    if (isDark && color === "#141413") color = "#F4F3EF";

    shard.style.width = `${size}px`;
    shard.style.height = `${size}px`;
    shard.style.clipPath =
      i % 2 === 0
        ? "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)"
        : "polygon(50% 0%, 100% 100%, 0% 100%)";
    shard.style.background = color;
    stage.appendChild(shard);
  }

  if (label) {
    const badge = document.createElement("span");
    badge.className =
      "ink-burst-label rounded-full border border-border-strong bg-accent px-3.5 py-1 font-mono text-[11px] font-semibold tracking-wide text-accent-fg shadow-lg";
    badge.style.left = `${cx}px`;
    badge.style.top = `${Math.max(64, cy - 16)}px`;
    badge.textContent = label;
    stage.appendChild(badge);
  }

  document.body.appendChild(stage);
  window.setTimeout(() => {
    stage.remove();
  }, 900);
}

export function RollingNumber({
  value,
  formatter = (n: number) => n.toLocaleString("en-US"),
  className = "",
}: {
  value: number;
  formatter?: (val: number) => string;
  className?: string;
}) {
  const [displayed, setDisplayed] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = value;
    prevRef.current = value;

    if (startVal === endVal) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = window.requestAnimationFrame(() => setDisplayed(endVal));
      return () => window.cancelAnimationFrame(id);
    }

    const duration = 520;
    let startTs = 0;
    let rafId = 0;

    const tick = (ts: number) => {
      if (!startTs) startTs = ts;
      const t = Math.min(1, (ts - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayed(Math.round(startVal + (endVal - startVal) * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplayed(endVal);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value]);

  return (
    <span className={`tabular-nums ${className}`}>{formatter(displayed)}</span>
  );
}

export function RevealIn({
  children,
  className = "",
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{
        duration: 0.36,
        delay,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
