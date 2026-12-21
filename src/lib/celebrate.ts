"use client";

import confetti from "canvas-confetti";

/**
 * Fires a brief, celebratory confetti burst ONLY after a payment is saved successfully.
 * Safely no-ops on SSR or when the user prefers reduced motion.
 */
export function celebratePayment() {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  try {
    void confetti({
      particleCount: 55,
      spread: 65,
      startVelocity: 32,
      ticks: 160,
      origin: { y: 0.65 },
      colors: ["#581C87", "#9333EA", "#A855F7", "#10B981", "#F59E0B"],
      disableForReducedMotion: true,
    });
  } catch {
    // Non-critical visual effect
  }
}
