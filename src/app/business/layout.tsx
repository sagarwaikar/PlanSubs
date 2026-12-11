import React, { Suspense } from "react";
import { PlatformHeader } from "@/components/layout/platform-header";
import { BusinessSidebar } from "@/components/layout/business-sidebar";
import { requireRole } from "@/lib/supabase/auth";
import { BusinessScopeProvider } from "@/lib/business-scope";
import { BusinessThemeScope } from "@/components/business/business-theme-scope";

async function BusinessAccessGuard({ children }: { children: React.ReactNode }) {
  const context = await requireRole("business_admin");
  if (!context.businessId || !context.business) return null;
  return (
    <BusinessScopeProvider businessId={context.businessId} business={context.business}>
      <BusinessThemeScope initialTheme={context.business.brand_theme}>
        <Suspense fallback={<div className="hidden md:block w-[256px] bg-[#241238] shrink-0" />}>
          <BusinessSidebar />
        </Suspense>
        <div className="min-w-0 flex-1 flex flex-col">
          <Suspense fallback={<div className="h-16 border-b border-[#EAE5EF] bg-white" />}>
            <PlatformHeader />
          </Suspense>
          <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
            {children}
          </main>
        </div>
      </BusinessThemeScope>
    </BusinessScopeProvider>
  );
}

export default function BusinessLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAFAFC] flex">
          <div className="hidden md:block w-[256px] bg-[#241238] shrink-0" />
          <div className="flex-1 p-6">
            <div
              className="h-48 animate-pulse rounded-xl bg-white border border-[#EAE5EF]"
              aria-label="Loading business account"
            />
          </div>
        </div>
      }
    >
      <BusinessAccessGuard>{children}</BusinessAccessGuard>
    </Suspense>
  );
}
