"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useDataStore } from "@/lib/use-store";
import { useBusinessScope } from "@/lib/business-scope";
import { BusinessBrandMark } from "@/components/layout/business-brand-mark";
import {
  LayoutDashboard,
  Users,
  UserPlus,
  RefreshCw,
  Settings,
  Sparkles,
} from "lucide-react";

const CATEGORY_LABELS: Record<string, string> = {
  gym: "Gym & Fitness",
  coaching: "Coaching & Tuition",
  library: "Library & Reading Room",
  yoga: "Yoga & Wellness",
  dance: "Dance & Music",
  sports: "Sports Academy",
  other: "Membership Workspace",
};

export function BusinessSidebar() {
  const pathname = usePathname();
  const { currentBusiness, businessMembers, businessLeads } = useDataStore();
  const scope = useBusinessScope();

  const nonArchivedMembers = businessMembers.filter((m) => m.lifecycle_status !== "archived");
  const renewalsDueCount = nonArchivedMembers.filter(
    (m) => m.status === "expiring_soon" || m.status === "grace_period"
  ).length;

  const newLeadsCount = businessLeads.filter((l) => l.status === "new").length;

  const businessName = currentBusiness?.name || "Business Workspace";
  const categoryLabel =
    (currentBusiness?.category && CATEGORY_LABELS[currentBusiness.category]) ||
    "Membership Workspace";

  // STRICT RULE: EXACTLY 5 MAIN SIDEBAR MENUS
  const leadsEnabled = scope?.business.leads_management_enabled !== false;
  const navItems = [
    {
      title: "Dashboard",
      href: "/business",
      icon: LayoutDashboard,
      badge: null,
      exact: true,
    },
    {
      title: "Members",
      href: "/business/members",
      icon: Users,
      badge: nonArchivedMembers.length > 0 ? nonArchivedMembers.length : null,
      badgeColor: "bg-white/15 text-white",
      exact: false,
    },
    {
      title: "Leads",
      href: "/business/leads",
      icon: UserPlus,
      badge: newLeadsCount > 0 ? newLeadsCount : null,
      badgeColor: "bg-blue-500/20 text-blue-200 font-semibold",
      exact: false,
    },
    {
      title: "Renewals & Payments",
      href: "/business/renewals-payments",
      icon: RefreshCw,
      badge: renewalsDueCount > 0 ? renewalsDueCount : null,
      badgeColor: "bg-amber-400/20 text-amber-200 font-semibold",
      exact: false,
    },
    {
      title: "Settings",
      href: "/business/settings",
      icon: Settings,
      badge: null,
      exact: false,
    },
  ].filter((item) => leadsEnabled || item.title !== "Leads");

  return (
    <aside
      style={{ backgroundColor: "var(--brand-sidebar, #241238)" }}
      className="sticky top-0 hidden h-screen min-h-screen w-[var(--memsubs-sidebar-w)] shrink-0 flex-col border-r border-white/5 text-white transition-colors duration-200 md:flex"
    >
      {/* Business Branding Header — aligned with 68px PlatformHeader */}
      <div className="px-5 h-[68px] flex items-center border-b border-white/10 shrink-0">
        <Link href="/business" className="flex items-center gap-3 min-w-0 w-full group">
          <BusinessBrandMark
            name={businessName}
            logoUrl={currentBusiness?.logo_url}
            size="md"
            theme="dark"
          />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold tracking-tight text-white truncate leading-tight group-hover:text-purple-200 transition">
              {businessName}
            </div>
            <div className="text-[11px] text-purple-200/60 truncate mt-0.5">
              {categoryLabel}
            </div>
          </div>
        </Link>
      </div>

      {/* Navigation Links */}
      <div className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        <div className="px-3 mb-2.5 text-[10px] font-semibold tracking-[0.14em] text-purple-200/45 uppercase">
          Workspace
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
                  style={isActive ? { color: "var(--brand-sidebar-accent, #C084FC)" } : undefined}
                  className={cn(
                    "w-[18px] h-[18px] shrink-0 transition-colors",
                    isActive
                      ? ""
                      : "text-white/50 group-hover:text-white/90"
                  )}
                />
                <span className="truncate">{item.title}</span>
              </div>

              {item.badge && (
                <span
                  className={cn(
                    "text-[11px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap shrink-0",
                    item.badgeColor
                  )}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </div>

      {/* Zero Cost Feature Callout */}
      <div className="p-3 m-3 rounded-lg bg-white/6 border border-white/10 text-xs text-purple-100/60 space-y-1.5">
        <div className="flex items-center gap-1.5 font-semibold text-purple-100">
          <Sparkles className="w-3.5 h-3.5 text-[#C084FC] shrink-0" />
          <span>Zero-Cost Tools Active</span>
        </div>
        <p className="text-[11px] text-purple-100/50 leading-relaxed">
          Static Business UPI QR &amp; WhatsApp 1-click reminders operate 100% free.
        </p>
      </div>
    </aside>
  );
}
