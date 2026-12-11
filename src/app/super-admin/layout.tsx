import React, { Suspense } from "react";
import { PlatformHeader } from "@/components/layout/platform-header";
import { SuperAdminSidebar } from "@/components/layout/super-admin-sidebar";
import { requireRole } from "@/lib/supabase/auth";

async function SuperAdminAccessGuard({ children }: { children: React.ReactNode }) {
  await requireRole("super_admin");
  return (
    <div className="min-h-screen bg-[#FAFAFC] flex font-sans overflow-x-clip">
      <Suspense fallback={<div className="hidden md:block w-[256px] bg-[#241238] shrink-0" />}>
        <SuperAdminSidebar />
      </Suspense>
      <div className="min-w-0 flex-1 flex flex-col">
        <Suspense fallback={<div className="h-[68px] border-b border-[#EAE5EF] bg-white" />}>
          <PlatformHeader />
        </Suspense>
        <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

export default function SuperAdminLayout({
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
              aria-label="Loading Super Admin account"
            />
          </div>
        </div>
      }
    >
      <SuperAdminAccessGuard>{children}</SuperAdminAccessGuard>
    </Suspense>
  );
}
