"use client";

import React from "react";
import { cn } from "@/lib/utils";

export function getBusinessInitials(name?: string | null): string {
  const clean = (name || "Business").trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || "BZ";
}

export function BusinessBrandMark({
  name,
  logoUrl,
  size = "md",
  theme = "light",
  className,
}: {
  name?: string | null;
  logoUrl?: string | null;
  size?: "sm" | "md" | "lg";
  theme?: "light" | "dark";
  className?: string;
}) {
  const sizeClass =
    size === "lg"
      ? "h-12 w-12 rounded-xl text-base"
      : size === "sm"
        ? "h-8 w-8 rounded-lg text-xs"
        : "h-9 w-9 rounded-lg text-sm";

  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={name || "Business logo"}
        className={cn(
          sizeClass,
          "object-cover shrink-0 border",
          theme === "dark" ? "border-white/15 bg-white" : "border-[#EAE5EF] bg-white",
          className
        )}
      />
    );
  }

  return (
    <div
      style={
        theme === "dark"
          ? { backgroundColor: "var(--brand-accent, #A855F7)" }
          : {
              backgroundColor: "var(--brand-primary, #581C87)",
              color: "var(--brand-primary-fg, #FFFFFF)",
            }
      }
      className={cn(
        sizeClass,
        "flex items-center justify-center font-bold tracking-tight shrink-0 select-none text-white shadow-xs",
        className
      )}
      aria-hidden="true"
    >
      {getBusinessInitials(name)}
    </div>
  );
}
