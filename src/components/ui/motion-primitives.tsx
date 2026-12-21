"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

/**
 * Subtle count-up animation for dashboard numbers (max 0.85s).
 * Respects prefers-reduced-motion and renders the final value immediately when reduced.
 */
export function AnimatedNumber({
  value,
  durationMs = 750,
  formatter,
  className,
}: {
  value: number;
  durationMs?: number;
  formatter?: (n: number) => string;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(prefersReduced ? safeTarget : 0);
  const previousRef = useRef<number>(prefersReduced ? safeTarget : 0);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(safeTarget);
      previousRef.current = safeTarget;
      return;
    }

    const startVal = previousRef.current;
    const diff = safeTarget - startVal;
    if (diff === 0) return;

    const clampedDuration = Math.min(Math.max(durationMs, 150), 950);
    let rafId = 0;
    let startTime: number | null = null;

    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / clampedDuration, 1);
      // Smooth ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = startVal + diff * eased;
      setDisplay(next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplay(safeTarget);
        previousRef.current = safeTarget;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [safeTarget, durationMs, prefersReduced]);

  const rounded = Math.round(display);
  return (
    <span className={className}>
      {formatter ? formatter(rounded) : rounded.toLocaleString("en-IN")}
    </span>
  );
}

/**
 * Smooth horizontal progress bar fill (under 0.4s) honoring prefers-reduced-motion.
 */
export function AnimatedProgressBar({
  percent,
  barClassName,
  trackClassName,
}: {
  percent: number;
  barClassName?: string;
  trackClassName?: string;
}) {
  const prefersReduced = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));

  return (
    <div className={`h-2 w-full overflow-hidden rounded-full ${trackClassName || "bg-[#F3EFF7]"}`}>
      <motion.div
        className={`h-full rounded-full ${barClassName || "bg-[#581C87]"}`}
        initial={prefersReduced ? { width: `${clamped}%` } : { width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{ duration: prefersReduced ? 0 : 0.38, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  );
}

/**
 * Subtle fade + lift entrance for cards and sections (under 0.35s).
 */
export function MotionFadeIn({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(delay, 0.2), ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
