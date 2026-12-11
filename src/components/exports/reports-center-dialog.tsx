"use client";

import React, { useState } from "react";
import { BarChart3, CheckCircle2, Download, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { triggerBlobDownload } from "@/components/exports/export-dialog";
import type { ExportFormat, ExportScope, Lead, Member, MemberPayment, Membership } from "@/types";

interface ReportItem {
  key: string;
  title: string;
  description: string;
  usesDateRange?: boolean;
}

const BUSINESS_REPORTS: ReportItem[] = [
  {
    key: "member_summary",
    title: "Member Summary Report",
    description: "Total, Active, Expiring Soon, Grace, Expired, and Inactive roster summary.",
  },
  {
    key: "membership_status",
    title: "Membership Status Report",
    description: "Plan-wise breakdown of active vs expired members and pending dues.",
  },
  {
    key: "renewal_report",
    title: "Renewal Report",
    description: "Upcoming renewals, grace period, and expired memberships ready for follow-up.",
    usesDateRange: true,
  },
  {
    key: "collection_report",
    title: "Collection Report",
    description: "Collections by Cash/UPI/Bank/Razorpay, separating live WAIKORA receipts from imported historical entries.",
    usesDateRange: true,
  },
  {
    key: "pending_payment_report",
    title: "Pending Payment Report",
    description: "All members with outstanding balances, plan fees, paid amounts, and expiry dates.",
  },
  {
    key: "lead_report",
    title: "Lead Funnel Report",
    description: "Stage-by-stage inquiry breakdown, conversion counts, sources, and follow-up dates.",
    usesDateRange: true,
  },
  {
    key: "attendance_report",
    title: "Attendance Report",
    description: "Detailed check-in/out logs (Manual & QR) plus per-member attendance % summary sheet.",
    usesDateRange: true,
  },
];

const PLATFORM_REPORTS: ReportItem[] = [
  {
    key: "business_growth",
    title: "Business Growth Report",
    description: "Monthly onboarding counts and complete business directory by category & plan.",
  },
  {
    key: "subscription_status",
    title: "Business Subscription Status",
    description: "Breakdown of Active, Trial, Expired, and Suspended tenant businesses.",
  },
  {
    key: "saas_collections",
    title: "SaaS Collections Report",
    description: "Date-range platform invoice totals across Completed, Pending, and Failed payments.",
    usesDateRange: true,
  },
  {
    key: "mrr_breakdown",
    title: "Monthly Recurring Revenue (MRR)",
    description: "Active paying businesses and estimated monthly recurring revenue from actual plans.",
  },
  {
    key: "renewal_summary",
    title: "Renewal Summary Report",
    description: "Tenants expiring within the configured renewal reminder window.",
  },
];

interface ReportsCenterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: ExportScope;
  businessLocalData?: {
    businessName?: string;
    timezone?: string;
    members?: Member[];
    memberships?: Membership[];
    payments?: MemberPayment[];
    leads?: Lead[];
  };
}

export function ReportsCenterDialog({
  open,
  onOpenChange,
  scope,
  businessLocalData,
}: ReportsCenterDialogProps) {
  const reports = scope === "platform" ? PLATFORM_REPORTS : BUSINESS_REPORTS;
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleDownloadReport = async (reportKey: string) => {
    setError(null);
    setNotice(null);
    setBusyKey(reportKey);
    try {
      const endpoint =
        scope === "platform"
          ? "/api/admin/exports/generate"
          : "/api/business/exports/generate";

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module: scope === "platform" ? "platform_reports" : "business_reports",
          reportKey,
          format,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          ...(scope === "business" && businessLocalData ? { localData: businessLocalData } : {}),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err?.error || "Could not generate report.");
        return;
      }

      const blob = await res.blob();
      const fileName =
        res.headers.get("X-Export-File-Name") ||
        `WAIKORA_${reportKey}_${new Date().toISOString().slice(0, 10)}.${format}`;
      triggerBlobDownload(blob, fileName);
      setNotice(`Downloaded ${fileName}.`);
    } catch {
      setError("Network error while generating report.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} className="max-w-3xl">
      <DialogHeader className="mb-4">
        <DialogTitle className="text-[#18121F] flex items-center gap-2">
          <BarChart3
            className="w-5 h-5"
            style={{ color: "var(--brand-primary, #581C87)" }}
          />
          {scope === "platform" ? "Platform Reports & Downloads" : "Business Reports & Downloads"}
        </DialogTitle>
        <DialogDescription className="text-xs text-[#716879]">
          Download clean, accountant-ready Excel (.xlsx) or CSV reports generated from your live workspace data.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        {/* Global Controls: Format + Date Range */}
        <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="space-y-1">
            <label className="font-semibold text-[#18121F]">Download Format</label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportFormat)}
              className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
            >
              <option value="xlsx">Excel Workbook (.xlsx)</option>
              <option value="csv">CSV File (.csv)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[#18121F]">From Date (Optional)</label>
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-9 text-xs bg-white"
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-[#18121F]">To Date (Optional)</label>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-9 text-xs bg-white"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 font-medium">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
          {reports.map((rep) => (
            <div
              key={rep.key}
              className="rounded-xl border border-[#EAE5EF] bg-white p-3.5 flex flex-col justify-between gap-3 hover:border-[#D4C3E8] transition"
            >
              <div>
                <div className="text-xs font-bold text-[#18121F]">{rep.title}</div>
                <p className="text-[11px] text-[#716879] mt-1 leading-relaxed">{rep.description}</p>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-[#9B93A3]">
                  {rep.usesDateRange ? "Supports date range" : "Full live snapshot"}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyKey !== null}
                  onClick={() => void handleDownloadReport(rep.key)}
                  className="h-7 px-2.5 text-[11px] gap-1"
                >
                  {busyKey === rep.key ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Download className="w-3 h-3" />
                  )}
                  Download
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
