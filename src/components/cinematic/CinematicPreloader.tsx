"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

const STORAGE_KEY = "candyxen_preloader_v1";
const WORDS = ["ДААЛГАВАР", "ОНОО", "БЭЛЭН МӨНГӨ"] as const;

export function CinematicPreloader() {
  const [visible, setVisible] = useState(false);
  const [wordIndex, setWordIndex] = useState(0);

  useEffect(() => {
    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      if (window.sessionStorage.getItem(STORAGE_KEY) === "1") {
        return;
      }
      window.sessionStorage.setItem(STORAGE_KEY, "1");
    } catch {
      return;
    }

    const startId = window.requestAnimationFrame(() => setVisible(true));
    const t1 = window.setTimeout(() => setWordIndex(1), 360);
    const t2 = window.setTimeout(() => setWordIndex(2), 720);
    const tEnd = window.setTimeout(() => setVisible(false), 1180);

    return () => {
      window.cancelAnimationFrame(startId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(tEnd);
    };
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="candyxen-preloader"
          aria-hidden="true"
          initial={{ y: 0, opacity: 1 }}
          exit={{
            y: "-100%",
            opacity: 0.98,
            transition: { duration: 0.48, ease: [0.22, 1, 0.36, 1] },
          }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black select-none pointer-events-none"
        >
          <div className="relative h-16 flex items-center justify-center px-6">
            <AnimatePresence mode="wait">
              <motion.span
                key={WORDS[wordIndex]}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className={`font-display text-3xl sm:text-5xl font-extrabold tracking-[-0.03em] whitespace-nowrap ${
                  wordIndex === 2 ? "text-[#e5c17b]" : "text-[#f5f5f7]"
                }`}
              >
                {WORDS[wordIndex]}
              </motion.span>
            </AnimatePresence>
          </div>

          <div className="absolute bottom-14 left-1/2 -translate-x-1/2 w-44 h-[1px] bg-white/10 overflow-hidden">
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 1.12, ease: [0.22, 1, 0.36, 1] }}
              className="h-full w-full origin-left bg-[#e5c17b]"
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
