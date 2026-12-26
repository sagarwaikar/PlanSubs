import React, { Suspense } from "react";
import { PlatformHeader } from "@/components/layout/platform-header";
import { BusinessSidebar } from "@/components/layout/business-sidebar";
import { requireRole } from "@/lib/supabase/auth";
import { BusinessScopeProvider } from "@/lib/business-scope";
import { BusinessThemeScope } from "@/components/business/business-theme-scope";
import { SystemAnnouncementBanner } from "@/components/business/system-announcement-banner";
import { getBusinessPaymentOptions } from "@/lib/payment-options-server";

async function BusinessAccessGuard({ children }: { children: React.ReactNode }) {
  const context = await requireRole("business_admin");
  if (!context.businessId || !context.business) return null;
  const payment_options = await getBusinessPaymentOptions(context.businessId);
  const business = { ...context.business, payment_options };
  return (
    <BusinessScopeProvider businessId={context.businessId} business={business}>
      <BusinessThemeScope initialTheme={business.brand_theme}>
        <div className="min-h-screen w-full min-w-0 flex-1 overflow-x-clip bg-[#FAFAFC] font-sans md:flex">
          <Suspense fallback={<div className="hidden w-[var(--memsubs-sidebar-w)] shrink-0 bg-[#241238] md:block" />}>
            <BusinessSidebar />
          </Suspense>
          <div className="flex min-w-0 flex-1 flex-col">
            <Suspense fallback={<div className="h-[var(--memsubs-header-h)] border-b border-[#EAE5EF] bg-white" />}>
              <PlatformHeader />
            </Suspense>
            <SystemAnnouncementBanner />
            <main className="mx-auto min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8 max-w-[1440px] w-full">
              {children}
            </main>
          </div>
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
