"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Building2,
  Receipt,
  CalendarClock,
  Sliders,
  Shield,
} from "lucide-react";

interface SidebarCounts {
  businesses: number;
  payments: number;
  renewalsAlert: number;
}

export function SuperAdminSidebar() {
  const pathname = usePathname();
  const [counts, setCounts] = useState<SidebarCounts>({
    businesses: 0,
    payments: 0,
    renewalsAlert: 0,
  });

  const loadCounts = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.sidebarCounts) {
        setCounts({
          businesses: Number(data.sidebarCounts.businesses || 0),
          payments: Number(data.sidebarCounts.payments || 0),
          renewalsAlert: Number(data.sidebarCounts.renewalsAlert || 0),
        });
      }
    } catch {
      // Ignore silent sidebar refresh errors
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCounts();
    }, 0);
    const onAdminUpdated = () => {
      void loadCounts();
    };
    window.addEventListener("memsubs:admin-updated", onAdminUpdated);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("memsubs:admin-updated", onAdminUpdated);
    };
  }, [loadCounts]);

  // STRICT RULE: EXACTLY 5 MAIN SIDEBAR MENUS
  const navItems = [
    {
      title: "Dashboard",
      href: "/super-admin",
      icon: LayoutDashboard,
      badge: null as string | number | null,
      badgeColor: "",
      exact: true,
    },
    {
      title: "Businesses",
      href: "/super-admin/businesses",
      icon: Building2,
      badge: counts.businesses > 0 ? counts.businesses : null,
      badgeColor: "bg-white/15 text-purple-100",
      exact: false,
    },
    {
      title: "Payments",
      href: "/super-admin/payments",
      icon: Receipt,
      badge: counts.payments > 0 ? counts.payments : null,
      badgeColor: "bg-white/15 text-purple-100",
      exact: false,
    },
    {
      title: "Renewals",
      href: "/super-admin/renewals",
      icon: CalendarClock,
      badge: counts.renewalsAlert > 0 ? `${counts.renewalsAlert} Due` : null,
      badgeColor: "bg-amber-300/90 text-[#241238] font-bold",
      exact: false,
    },
    {
      title: "Settings",
      href: "/super-admin/settings",
      icon: Sliders,
      badge: null as string | number | null,
      badgeColor: "",
      exact: false,
    },
  ];

  return (
    <aside className="sticky top-0 hidden h-screen w-[var(--memsubs-sidebar-w)] shrink-0 flex-col border-r border-white/8 bg-[#241238] text-white select-none md:flex">
      {/* Aligned cleanly with the 68px PlatformHeader height */}
      <div className="h-[68px] px-5 border-b border-white/10 flex items-center shrink-0">
        <Link href="/super-admin" className="flex items-center gap-3 min-w-0 w-full group">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#A855F7] text-sm font-bold tracking-tight text-white shadow-sm group-hover:bg-[#9333EA] transition">
            M
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold tracking-tight text-white leading-tight truncate">
              MemSubs
            </div>
            <div className="mt-0.5 text-[11px] font-medium text-purple-200/70 leading-tight truncate">
              Super Admin Console
            </div>
          </div>
        </Link>
      </div>

      <nav
        className="flex-1 px-3.5 py-5 space-y-1.5 overflow-y-auto"
        aria-label="Super Admin navigation"
      >
        <div className="px-3 mb-2.5 flex items-center justify-between text-[10px] font-semibold tracking-[0.14em] text-purple-200/50 uppercase">
          <span>Platform</span>
          <Shield className="w-3.5 h-3.5 text-purple-200/50 shrink-0" />
        </div>

        {navItems.map((item) => {
          const isActive = item.exact
            ? pathname === item.href
            : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "group relative flex h-10 items-center justify-between gap-2.5 rounded-lg px-3 text-[13px] font-medium transition-colors",
                isActive
                  ? "bg-white/14 text-white font-semibold shadow-2xs ring-1 ring-white/12"
                  : "text-purple-100/75 hover:bg-white/8 hover:text-white"
              )}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#A855F7]"
                />
              )}
              <div className="flex items-center gap-3 min-w-0">
                <item.icon
                  className={cn(
                    "w-[18px] h-[18px] shrink-0 transition-colors",
                    isActive
                      ? "text-[#D8B4FE]"
                      : "text-purple-200/55 group-hover:text-purple-100"
                  )}
                />
                <span className="truncate">{item.title}</span>
              </div>

              {item.badge !== null && (
                <span
                  className={cn(
                    "text-[10px] leading-none px-2 py-1 rounded-full font-semibold whitespace-nowrap shrink-0 tabular-nums",
                    item.badgeColor
                  )}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="mx-3.5 mb-4 p-3.5 rounded-xl bg-white/6 border border-white/10 text-xs text-purple-100/70 space-y-1.5 shrink-0">
        <div className="font-semibold text-purple-50 text-[12px]">SaaS isolation guard</div>
        <p className="text-[11px] text-purple-200/60 leading-relaxed">
          Platform SaaS subscriptions and billing are strictly separated from tenant business member data.
        </p>
      </div>
    </aside>
  );
}
