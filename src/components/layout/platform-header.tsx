"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  Menu,
  X,
  LayoutDashboard,
  Users,
  UserPlus,
  RefreshCw,
  Settings,
  Receipt,
  CalendarClock,
  LogOut,
  ChevronDown,
  ChevronRight,
  Shield,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { store } from "@/lib/data-store";
import { useDataStore } from "@/lib/use-store";
import { useBusinessScope } from "@/lib/business-scope";
import { BusinessBrandMark } from "@/components/layout/business-brand-mark";
import { NotificationBell } from "@/components/layout/notification-bell";

export function PlatformHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { currentBusiness } = useDataStore();
  const businessScope = useBusinessScope();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const [apiBrand, setApiBrand] = useState<{ name?: string; logo_url?: string }>({});
  const isSuperAdmin = pathname.startsWith("/super-admin");

  const routeSectionLabel = (() => {
    if (isSuperAdmin) {
      if (pathname === "/super-admin") return "Dashboard";
      if (pathname.startsWith("/super-admin/businesses/new")) return "Add Business";
      if (pathname.startsWith("/super-admin/businesses")) return "Businesses";
      if (pathname.startsWith("/super-admin/payments")) return "Payments";
      if (pathname.startsWith("/super-admin/renewals")) return "Renewals";
      if (pathname.startsWith("/super-admin/settings")) return "Settings";
      return "Overview";
    }
    if (pathname === "/business") return "Dashboard";
    if (pathname.startsWith("/business/members/new")) return "Add Member";
    if (pathname.startsWith("/business/members")) return "Members";
    if (pathname.startsWith("/business/leads")) return "Leads";
    if (pathname.startsWith("/business/renewals-payments")) return "Renewals & Payments";
    if (pathname.startsWith("/business/settings")) return "Settings";
    if (pathname.startsWith("/business/reports")) return "Reports";
    return "Workspace";
  })();

  let mobileNav: Array<[string, string, LucideIcon]> = isSuperAdmin
    ? [
        ["Dashboard", "/super-admin", LayoutDashboard],
        ["Businesses", "/super-admin/businesses", Building2],
        ["Payments", "/super-admin/payments", Receipt],
        ["Renewals", "/super-admin/renewals", CalendarClock],
        ["Settings", "/super-admin/settings", Settings],
      ]
    : [
        ["Dashboard", "/business", LayoutDashboard],
        ["Members", "/business/members", Users],
        ["Leads", "/business/leads", UserPlus],
        ["Renewals & Payments", "/business/renewals-payments", RefreshCw],
        ["Settings", "/business/settings", Settings],
      ];

  if (!isSuperAdmin && businessScope?.business.leads_management_enabled === false) {
    mobileNav = mobileNav.filter((item) => item[0] !== "Leads");
  }

  React.useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = mobileOpen ? "hidden" : previousOverflow;
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        setProfileOpen(false);
      }
    };
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setProfileOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("mousedown", closeOnOutsideClick);
    };
  }, []);

  React.useEffect(() => {
    if (isSuperAdmin) return;
    let active = true;
    fetch("/api/business/profile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.business) {
          setApiBrand({
            name: data.business.name,
            logo_url: data.business.logo_url,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isSuperAdmin]);

  const businessName = currentBusiness?.name || apiBrand.name || "Business Workspace";
  const businessLogo = currentBusiness?.logo_url ?? apiBrand.logo_url ?? "";

  async function signOut() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors
    }
    store.clearPersistedStorage();
    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#EAE5EF] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-[var(--memsubs-header-h)] w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6 lg:px-8">
        {/* Left: Mobile Menu + Brand */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            className="md:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#716879] hover:bg-[#F3EFF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A855F7]/40 shrink-0"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          {isSuperAdmin ? (
            <div className="flex items-center gap-3 min-w-0">
              {/* Mobile shows MemSubs logo + Super Admin; Desktop avoids duplicating sidebar logo */}
              <Link href="/super-admin" className="flex items-center gap-2.5 min-w-0 md:hidden">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#581C87] text-white font-bold tracking-tight shrink-0">
                  M
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-bold tracking-tight text-[#18121F] block leading-tight truncate">
                    MemSubs
                  </span>
                  <span className="text-[11px] text-[#716879] font-medium block leading-tight truncate">
                    Super Admin Console
                  </span>
                </div>
              </Link>

              <div className="hidden md:flex items-center gap-2 min-w-0">
                <Link
                  href="/super-admin"
                  className="text-xs font-medium text-[#5F5768] hover:text-[#581C87] transition-colors shrink-0"
                >
                  Super Admin
                </Link>
                <ChevronRight className="h-3.5 w-3.5 text-[#9B93A3] shrink-0" />
                <span className="text-[15px] font-semibold tracking-tight text-[#18121F] truncate">
                  {routeSectionLabel}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 min-w-0">
              {/* Mobile shows Business Logo + Name; Desktop shows compact Breadcrumb + Role */}
              <Link href="/business" className="flex items-center gap-2.5 min-w-0 md:hidden">
                <BusinessBrandMark name={businessName} logoUrl={businessLogo} size="sm" />
                <span className="text-sm font-bold tracking-tight text-[#18121F] truncate">
                  {businessName}
                </span>
              </Link>

              <div className="hidden md:flex items-center gap-2 min-w-0">
                <Link
                  href="/business"
                  className="text-xs font-medium text-[#5F5768] hover:text-[#581C87] transition-colors truncate max-w-[200px]"
                >
                  {businessName}
                </Link>
                <ChevronRight className="h-3.5 w-3.5 text-[#9B93A3] shrink-0" />
                <span className="text-[15px] font-semibold tracking-tight text-[#18121F] truncate">
                  {routeSectionLabel}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Right: Notification Bell & Compact Profile Menu */}
        <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-3">
          <NotificationBell />
          <div className="relative" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => setProfileOpen((open) => !open)}
              aria-expanded={profileOpen}
              aria-haspopup="menu"
              className="inline-flex h-10 items-center gap-2.5 rounded-xl border border-[#EAE5EF] bg-white pl-1.5 pr-2.5 text-left hover:border-[#D8C9E8] hover:bg-[#FAFAFC] transition cursor-pointer"
            >
              {isSuperAdmin ? (
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#581C87] text-white shrink-0">
                  <Shield className="h-3.5 w-3.5" />
                </div>
              ) : (
                <BusinessBrandMark name={businessName} logoUrl={businessLogo} size="sm" />
              )}
              <div className="hidden sm:block leading-tight">
                <div className="text-xs font-semibold text-[#18121F] max-w-[120px] truncate">
                  {isSuperAdmin ? "Super Admin" : businessName}
                </div>
                <div className="text-[10px] font-medium text-[#5F5768]">
                  {isSuperAdmin ? "Platform Console" : "Business Admin"}
                </div>
              </div>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#5F5768] transition-transform ${
                  profileOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {profileOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-56 rounded-2xl border border-[#EAE5EF] bg-white p-1.5 shadow-[var(--memsubs-shadow-pop)] z-50"
              >
                <div className="px-3 py-2 border-b border-[#F1ECF5] mb-1">
                  <div className="text-xs font-semibold text-[#18121F] truncate">
                    {isSuperAdmin ? "Platform Super Admin" : businessName}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <Badge
                      variant="secondary"
                      className="text-[10px] px-2 py-0 bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1]"
                    >
                      {isSuperAdmin ? "Super Admin" : "Business Admin"}
                    </Badge>
                  </div>
                </div>
                <Link
                  role="menuitem"
                  href={isSuperAdmin ? "/super-admin/settings" : "/business/settings"}
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[#18121F] hover:bg-[#F3EFF7] hover:text-[#581C87] transition-colors"
                >
                  <Settings className="h-3.5 w-3.5 shrink-0" />
                  {isSuperAdmin ? "Platform Settings" : "Business Settings"}
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false);
                    void signOut();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div
          className="md:hidden fixed inset-x-0 top-[68px] bottom-0 z-50 h-[calc(100dvh-68px)] min-h-0"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <button
            type="button"
            className="absolute inset-0 bg-[#18121F]/40"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          />
          <nav
            className="relative h-full w-[min(86vw,20rem)] overflow-y-auto border-r border-[#EAE5EF] bg-white px-3 py-4 shadow-2xl"
            aria-label="Mobile navigation"
          >
            <div className="mb-4 flex items-center justify-between px-3">
              <div className="flex items-center gap-2 min-w-0">
                {!isSuperAdmin && (
                  <BusinessBrandMark name={businessName} logoUrl={businessLogo} size="sm" />
                )}
                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#581C87] truncate">
                  {isSuperAdmin ? "Workspace" : businessName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#716879] hover:bg-[#F3EFF7]"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {mobileNav.map(([label, href, Icon]) => {
              const active =
                href === (isSuperAdmin ? "/super-admin" : "/business")
                  ? pathname === href
                  : pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                    active ? "bg-[#F3EFF7] text-[#581C87]" : "text-[#716879] hover:bg-[#FAFAFC]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </header>
  );
}
