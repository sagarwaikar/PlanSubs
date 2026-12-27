import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Users,
  UserPlus,
  RefreshCw,
  Settings,
  LogOut,
  Menu,
  X,
  Building2,
  Info,
  AlertTriangle,
  OctagonAlert,
  Bell,
} from "lucide-react";
import type { BusinessAnnouncementRecord } from "@shared/types/business";
import type { NotificationItem } from "@shared/types/birthdays-public";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/api-client";
import { BirthdayPopupModal } from "@/components/birthdays/BirthdayPopupModal";

export function BusinessLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, business, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const { data: notifData } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => apiRequest<{ notifications: NotificationItem[] }>("/api/notifications"),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/notifications/${id}/read`, { method: "PATCH" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const notifications = notifData?.notifications || [];
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const leadsEnabled = business?.features.leadsManagementEnabled !== false;

  // Strictly 5 primary Business Admin sidebar menus
  const menus = [
    { to: "/business", label: "Dashboard", icon: LayoutDashboard, end: true, visible: true },
    { to: "/business/members", label: "Members", icon: Users, end: false, visible: true },
    { to: "/business/leads", label: "Leads", icon: UserPlus, end: false, visible: leadsEnabled },
    { to: "/business/renewals-payments", label: "Renewals & Payments", icon: RefreshCw, end: false, visible: true },
    { to: "/business/settings", label: "Settings", icon: Settings, end: false, visible: true },
  ].filter((m) => m.visible);

  const { data: annData } = useQuery({
    queryKey: ["business-announcements"],
    queryFn: () =>
      apiRequest<{ announcements: BusinessAnnouncementRecord[] }>("/api/business/announcements"),
  });

  const dismissMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/business/announcements/${id}/dismiss`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["business-announcements"] });
    },
  });

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const announcements = annData?.announcements || [];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#241238] text-white">
      <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-[#581C87] flex items-center justify-center shadow-sm">
            <Building2 className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight truncate">
              {business?.name || "MemSubs"}
            </div>
            <div className="text-[10px] uppercase tracking-widest text-[#C4B5D4] truncate">
              {business?.category || "Workspace"}
            </div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded-lg p-1.5 text-white/70 hover:bg-white/10"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-widest text-white/40">
          Workspace
        </div>
        {menus.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-[#581C87] text-white shadow-sm"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="mb-3 px-2">
          <div className="text-xs font-semibold truncate">{user?.fullName}</div>
          <div className="text-[11px] text-white/60 truncate">{business?.businessCode}</div>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 transition cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAFAFC] flex">
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-64 max-w-[80vw] h-full">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 border-b border-[#EAE5EF] bg-white/95 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-[#EAE5EF] p-2 text-[#18121F]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-[#18121F] truncate">
              {business?.name || "Business Workspace"}
            </span>
          </div>
          <div className="flex items-center gap-3 relative">
            <button
              type="button"
              aria-label="Notifications"
              onClick={() => setNotifOpen((o) => !o)}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#EAE5EF] bg-white text-[#716879] hover:text-[#18121F] cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-4 rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-11 z-40 w-80 rounded-2xl border border-[#EAE5EF] bg-white shadow-xl p-3 space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold text-[#18121F]">Notifications</span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-[11px] text-[#716879] hover:text-[#18121F]"
                  >
                    Close
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-[#716879] py-4 text-center">No new notifications.</p>
                ) : (
                  <div className="divide-y divide-[#EAE5EF] max-h-64 overflow-y-auto">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          markReadMutation.mutate(n.id);
                          setNotifOpen(false);
                          navigate(n.actionUrl);
                        }}
                        className={`w-full text-left p-2.5 rounded-lg hover:bg-[#FAF7FC] transition cursor-pointer ${
                          n.isRead ? "opacity-70" : ""
                        }`}
                      >
                        <div className="text-xs font-semibold text-[#18121F]">{n.title}</div>
                        <div className="text-[11px] text-[#716879] line-clamp-2">{n.message}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <span className="hidden sm:inline rounded-full bg-[#581C87]/10 px-2.5 py-1 text-[11px] font-semibold text-[#581C87]">
              {business?.subscriptionPlan || "Business"}
            </span>
          </div>
        </header>

        {/* Central System Announcement Top Banner */}
        {announcements.length > 0 && (
          <div className="px-4 sm:px-6 pt-4 max-w-7xl w-full mx-auto space-y-2">
            {announcements.map((a) => {
              const style =
                a.announcementType === "service_disruption"
                  ? "border-rose-200 bg-rose-50 text-rose-900"
                  : a.announcementType === "important" || a.announcementType === "maintenance"
                    ? "border-amber-200 bg-amber-50 text-amber-950"
                    : "border-blue-200 bg-blue-50 text-blue-950";
              const Icon =
                a.announcementType === "service_disruption"
                  ? OctagonAlert
                  : a.announcementType === "important" || a.announcementType === "maintenance"
                    ? AlertTriangle
                    : Info;
              return (
                <div
                  key={a.id}
                  role="status"
                  className={`rounded-xl border px-4 py-3 flex items-start justify-between gap-3 text-xs ${style}`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <span className="font-bold">{a.title}: </span>
                      <span>{a.message}</span>
                    </div>
                  </div>
                  {a.announcementType !== "service_disruption" && (
                    <button
                      type="button"
                      aria-label="Dismiss announcement"
                      onClick={() => dismissMutation.mutate(a.id)}
                      className="shrink-0 rounded-lg p-1 hover:bg-black/5 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
      <BirthdayPopupModal />
    </div>
  );
}
