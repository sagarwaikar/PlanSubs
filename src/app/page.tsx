import Link from "next/link";
import {
  Building2,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  QrCode,
  MessageSquare,
  Users,
  ArrowRight,
  TrendingUp,
  LogIn,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

function LegacyHomePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-[#FAF7FC] via-white to-[#F5F0FA] flex flex-col font-sans">
      {/* Header */}
      <header className="border-b border-[#EAE5EF] bg-white/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#581C87] text-white font-bold text-lg shadow-md shadow-purple-900/20">
              W
            </div>
            <div>
              <span className="font-bold text-[#18121F] text-base leading-tight block tracking-tight">
                MemSubs
              </span>
              <span className="text-xs text-[#716879] font-medium">
                Membership & Renewal Manager
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link href="/login">
              <Button size="sm" className="text-xs gap-1.5 shadow-sm bg-[#581C87] hover:bg-[#3b0764] text-white">
                <LogIn className="w-3.5 h-3.5" /> Sign In
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1 max-w-5xl mx-auto px-4 py-12 md:py-16 flex flex-col items-center text-center">
        <Badge variant="secondary" className="mb-4 px-3 py-1 text-xs gap-1.5 font-medium border border-purple-200">
          <Sparkles className="w-3.5 h-3.5 text-[#9333EA]" /> Zero Compulsory Paid APIs • Free-Tier Ready
        </Badge>

        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#18121F] max-w-3xl leading-[1.15]">
          Effortless Memberships, Renewals & Payments for Local Businesses
        </h1>

        <p className="mt-4 text-base sm:text-lg text-[#716879] max-w-2xl">
          Purpose-built for gyms, tuition classes, reading rooms, yoga centres, and sports academies. 
          Manage member plans, collect instant UPI QR payments, and send 1-click WhatsApp renewal reminders.
        </p>

        {/* Dual Portal Launcher Cards */}
        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-3xl text-left">
          {/* Business Admin Portal Card */}
          <Card className="border-2 border-purple-200 hover:border-[#9333EA] hover:shadow-lg transition-all relative overflow-hidden group bg-white">
            <div className="absolute top-0 right-0 w-28 h-28 bg-purple-500/10 rounded-full blur-2xl group-hover:bg-purple-500/20 transition-all pointer-events-none" />
            <CardContent className="p-6 flex flex-col justify-between h-full">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="h-10 w-10 rounded-xl bg-purple-100 text-[#581C87] flex items-center justify-center font-bold">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <Badge variant="secondary" className="text-[11px] font-semibold border-purple-200 text-[#581C87]">
                    5 Menus Only
                  </Badge>
                </div>
                <h3 className="text-xl font-bold text-[#18121F]">Business Admin Portal</h3>
                <p className="mt-2 text-sm text-[#716879] leading-relaxed">
                  For gym & tuition owners: manage members, leads pipeline, renewal reminders, partial payments, and client-side UPI QR collection.
                </p>
                <div className="mt-4 space-y-1.5 text-xs text-[#716879]">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#9333EA] shrink-0" />
                    <span>Dashboard • Members • Leads • Renewals & Payments • Settings</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#9333EA] shrink-0" />
                    <span>Instant WhatsApp Click-to-Chat & Dynamic UPI QR</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-[#EAE5EF]">
                <Link href="/business" className="w-full">
                  <Button className="w-full justify-between bg-[#581C87] hover:bg-[#3b0764] text-white group-hover:translate-x-0.5 transition-transform">
                    Enter Business Portal <ArrowRight className="w-4 h-4" />
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>

          {/* Super Admin Portal Card */}
          <Card className="border border-[#EAE5EF] hover:border-purple-300 hover:shadow-lg transition-all relative overflow-hidden group bg-white">
            <div className="absolute top-0 right-0 w-28 h-28 bg-purple-500/10 rounded-full blur-2xl group-hover:bg-purple-500/20 transition-all pointer-events-none" />
            <CardContent className="p-6 flex flex-col justify-between h-full">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="h-10 w-10 rounded-xl bg-purple-100 text-[#581C87] flex items-center justify-center font-bold">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <Badge variant="secondary" className="text-[11px] font-semibold border-purple-200 text-[#581C87]">
                    5 Menus Only
                  </Badge>
                </div>
                <h3 className="text-xl font-bold text-[#18121F]">Super Admin Portal</h3>
                <p className="mt-2 text-sm text-[#716879] leading-relaxed">
                  For platform owners: manage tenant businesses, track SaaS subscription revenue, license renewals, and global pricing tiers.
                </p>
                <div className="mt-4 space-y-1.5 text-xs text-[#716879]">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#9333EA] shrink-0" />
                    <span>Dashboard • Businesses • Payments • Renewals • Settings</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#9333EA] shrink-0" />
                    <span>Strict SaaS vs Member Payment Ledger Isolation</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-[#EAE5EF]">
                <Link href="/super-admin" className="w-full">
                  <Button variant="outline" className="w-full justify-between hover:bg-[#FAF7FC] border-[#EAE5EF]">
                    Enter Super Admin <ArrowRight className="w-4 h-4" />
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Feature Badges */}
        <div className="mt-14 grid grid-cols-2 sm:grid-cols-4 gap-4 w-full max-w-4xl">
          <div className="p-4 rounded-xl border border-[#EAE5EF] bg-white shadow-2xs text-center">
            <QrCode className="w-5 h-5 mx-auto text-[#9333EA] mb-1.5" />
            <div className="text-xs font-semibold text-[#18121F]">Client-Side UPI QR</div>
            <div className="text-[11px] text-[#716879]">Free, zero gateway fees</div>
          </div>
          <div className="p-4 rounded-xl border border-[#EAE5EF] bg-white shadow-2xs text-center">
            <MessageSquare className="w-5 h-5 mx-auto text-[#9333EA] mb-1.5" />
            <div className="text-xs font-semibold text-[#18121F]">WhatsApp Reminders</div>
            <div className="text-[11px] text-[#716879]">wa.me deep links</div>
          </div>
          <div className="p-4 rounded-xl border border-[#EAE5EF] bg-white shadow-2xs text-center">
            <Users className="w-5 h-5 mx-auto text-[#9333EA] mb-1.5" />
            <div className="text-xs font-semibold text-[#18121F]">Lead Pipeline</div>
            <div className="text-[11px] text-[#716879]">1-click member conversion</div>
          </div>
          <div className="p-4 rounded-xl border border-[#EAE5EF] bg-white shadow-2xs text-center">
            <TrendingUp className="w-5 h-5 mx-auto text-[#9333EA] mb-1.5" />
            <div className="text-xs font-semibold text-[#18121F]">Non-Destructive History</div>
            <div className="text-[11px] text-[#716879]">Immutable audit trail</div>
          </div>
        </div>
      </main>
    </div>
  );
}

export { default } from "@/components/memsubs-homepage";
