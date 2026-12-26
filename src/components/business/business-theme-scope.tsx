"use client";

import React from "react";
import { useDataStore } from "@/lib/use-store";
import { buildBrandThemeCssVars } from "@/lib/brand-themes";
import type { BrandThemeConfig } from "@/types";

export function BusinessThemeScope({
  initialTheme,
  children,
}: {
  initialTheme?: BrandThemeConfig | null;
  children: React.ReactNode;
}) {
  const { currentBusiness } = useDataStore();
  const activeTheme = currentBusiness?.brand_theme || initialTheme;
  const style = buildBrandThemeCssVars(activeTheme);

  return (
    <div style={style} className="min-h-screen w-full min-w-0 overflow-x-clip bg-[#FAFAFC] font-sans">
      {children}
    </div>
  );
}
