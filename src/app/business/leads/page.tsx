"use client";

import React, { useState, useMemo, useEffect, useRef, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useDataStore } from "@/lib/use-store";
import { useBusinessScope } from "@/lib/business-scope";
import { formatCurrency, formatDate, buildWhatsAppLink } from "@/lib/utils";
import { getEnabledMemberPaymentModes } from "@/lib/payment-options";
import {
  UserPlus,
  Search,
  Plus,
  Download,
  Upload,
  MessageSquare,
  Phone,
  UserCheck,
  Clock,
  Copy,
  ExternalLink,
  Edit3,
  Check,
  Sparkles,
  TrendingUp,
  MoreHorizontal,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
const DataImportWizard = dynamic(
  () => import("@/components/imports/data-import-wizard").then((m) => m.DataImportWizard),
  { ssr: false }
);
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { StatCard } from "@/components/ui/stat-card";
import { AnimatedNumber, MotionFadeIn } from "@/components/ui/motion-primitives";
import { useToast } from "@/components/ui/toast";
import { toast as sonnerToast } from "sonner";
import { celebratePayment } from "@/lib/celebrate";
const ExportDialog = dynamic(
  () => import("@/components/exports/export-dialog").then((m) => m.ExportDialog),
  { ssr: false }
);
import type { Lead } from "@/types";

type PublicEnquirySettings = {
  public_enquiry_slug: string;
  public_enquiry_enabled: boolean;
  public_phone_enabled: boolean;
  enquiry_url: string;
  total_enquiries: number;
};

export default function LeadsPage() {
  const toast = useToast();
  const [leadPage, setLeadPage] = useState(1);
  const LEAD_PAGE_SIZE = 10;
  const scope = useBusinessScope();
  const leadsEnabled = scope?.business.leads_management_enabled !== false;
  const publicEnquiryAllowed =
    leadsEnabled && scope?.business.public_enquiry_feature_enabled !== false;
  const {
    currentBusiness,
    businessLeads,
    businessPlans,
    businessTemplates,
    memberDataMode,
    addLead,
    updateLeadStatus,
    updateLead,
    convertLeadToMember,
    applyImportedLeads,
  } = useDataStore();

  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [publicSettings, setPublicSettings] = useState<PublicEnquirySettings | null>(null);
  const [publicSettingsMessage, setPublicSettingsMessage] = useState("");
  const [conversionError, setConversionError] = useState("");
  const [savingConversion, setSavingConversion] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [publicLeads, setPublicLeads] = useState<Lead[]>([]);
  const clientOrigin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );

  useEffect(() => {
    if (!leadsEnabled) return;
    let mounted = true;
    const requests: Promise<Response>[] = [
      fetch("/api/business/public-enquiry/leads?all=1", { cache: "no-store" }),
    ];
    if (publicEnquiryAllowed) {
      requests.push(fetch("/api/business/public-enquiry", { cache: "no-store" }));
    }
    Promise.all(requests)
      .then(async ([leadsResponse, settingsResponse]) => {
        const leads = leadsResponse?.ok ? await leadsResponse.json() : null;
        const settings = settingsResponse?.ok ? await settingsResponse.json() : null;
        if (!mounted) return;
        if (settings) setPublicSettings(settings);
        if (Array.isArray(leads?.leads)) setPublicLeads(leads.leads);
      })
      .catch(() => {
        if (mounted) setPublicSettingsMessage("Public enquiry settings could not be loaded.");
      });
    return () => {
      mounted = false;
    };
  }, [leadsEnabled, publicEnquiryAllowed]);

  const allLeads = useMemo(
    () => [
      ...publicLeads,
      ...businessLeads.filter((lead) => !publicLeads.some((p) => p.id === lead.id)),
    ],
    [publicLeads, businessLeads]
  );

  // Modals
  const [addLeadOpen, setAddLeadOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const moreActionsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreActionsOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (moreActionsRef.current && !moreActionsRef.current.contains(event.target as Node)) {
        setMoreActionsOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreActionsOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [moreActionsOpen]);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [importBanner, setImportBanner] = useState<string | null>(null);
  const [editModalLead, setEditModalLead] = useState<Lead | null>(null);
  const [convertModalLead, setConvertModalLead] = useState<Lead | null>(null);

  const existingLeadSummaries = useMemo(
    () =>
      allLeads.map((l) => ({
        id: l.id,
        full_name: l.full_name,
        phone: l.phone,
        status: l.status,
      })),
    [allLeads]
  );

  const [leadForm, setLeadForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    source: "walk_in" as "walk_in" | "instagram" | "referral" | "google" | "flyer" | "other",
    interestedPlanId: businessPlans[0]?.id || "",
    nextFollowupDate: "",
    notes: "",
  });

  const [editForm, setEditForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    interestedPlanId: "",
    nextFollowupDate: "",
    notes: "",
    status: "new" as Lead["status"],
  });

  const [convertForm, setConvertForm] = useState({
    planId: businessPlans[0]?.id || "",
    paidAmount: businessPlans[0]?.price || 0,
    paymentMode: "upi" as "cash" | "upi" | "manual" | "razorpay",
    discount: 0,
    gender: "male" as "male" | "female" | "other",
    notes: "",
  });

  const filteredLeads = useMemo(() => {
    return allLeads.filter((l) => {
      if (activeTab === "new" && l.status !== "new") return false;
      if (activeTab === "follow_up" && l.status !== "follow_up") return false;
      if (activeTab === "trial" && l.status !== "trial") return false;
      if (activeTab === "converted" && l.status !== "converted") return false;
      if (activeTab === "dropped" && l.status !== "dropped") return false;

      if (sourceFilter !== "all" && l.source !== sourceFilter) return false;

      if (searchQuery.trim() !== "") {
        const q = searchQuery.toLowerCase();
        return (
          l.full_name.toLowerCase().includes(q) ||
          l.phone.includes(q) ||
          (l.email && l.email.toLowerCase().includes(q)) ||
          (l.interested_service && l.interested_service.toLowerCase().includes(q))
        );
      }

      return true;
    });
  }, [allLeads, activeTab, sourceFilter, searchQuery]);

  const countAll = allLeads.length;
  const countNew = allLeads.filter((l) => l.status === "new").length;
  const countFollowUp = allLeads.filter((l) => l.status === "follow_up").length;
  const countTrial = allLeads.filter((l) => l.status === "trial").length;
  const countConverted = allLeads.filter((l) => l.status === "converted").length;
  const countDropped = allLeads.filter((l) => l.status === "dropped").length;
  const conversionRate = countAll > 0 ? Math.round((countConverted / countAll) * 100) : 0;

  async function copyPublicLink() {
    if (!publicSettings) return;
    const link = publicSettings.enquiry_url.startsWith("http")
      ? publicSettings.enquiry_url
      : `${window.location.origin}${publicSettings.enquiry_url}`;
    await navigator.clipboard.writeText(link);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  async function changeLeadStatus(lead: Lead, status: Lead["status"]) {
    if (lead.source !== "public_enquiry_form" && lead.source !== "public_website") {
      updateLeadStatus(lead.id, status);
      return;
    }
    const response = await fetch(`/api/business/public-enquiry/leads/${lead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.lead) {
      setPublicSettingsMessage(result.error || "Lead status could not be saved.");
      return;
    }
    setPublicLeads((current) => current.map((item) => (item.id === lead.id ? result.lead : item)));
  }

  const openEditLead = (lead: Lead) => {
    setEditModalLead(lead);
    setEditForm({
      fullName: lead.full_name,
      phone: lead.phone,
      email: lead.email || "",
      interestedPlanId: lead.interested_plan_id || "",
      nextFollowupDate: lead.next_followup_date ? lead.next_followup_date.slice(0, 16) : "",
      notes: lead.notes || "",
      status: lead.status,
    });
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalLead) return;

    if (editModalLead.source === "public_enquiry_form" || editModalLead.source === "public_website") {
      const response = await fetch(`/api/business/public-enquiry/leads/${editModalLead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: editForm.status,
          next_followup_date: editForm.nextFollowupDate || null,
          notes: editForm.notes.trim() || null,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.lead) {
        setPublicLeads((prev) =>
          prev.map((item) => (item.id === editModalLead.id ? result.lead : item))
        );
      }
    } else {
      updateLead(editModalLead.id, {
        full_name: editForm.fullName.trim(),
        phone: editForm.phone.trim(),
        email: editForm.email.trim() || undefined,
        interested_plan_id: editForm.interestedPlanId || undefined,
        next_followup_date: editForm.nextFollowupDate || undefined,
        notes: editForm.notes.trim() || undefined,
        status: editForm.status,
      });
    }

    setEditModalLead(null);
  };

  const handleCreateLead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.fullName || !leadForm.phone) {
      toast.error("Missing details", "Name and Phone are required.");
      return;
    }
    addLead(leadForm);
    sonnerToast.success("Lead added ✅", {
      description: `${leadForm.fullName} added to your leads pipeline.`,
    });
    setAddLeadOpen(false);
    setLeadForm({
      fullName: "",
      phone: "",
      email: "",
      source: "walk_in",
      interestedPlanId: businessPlans[0]?.id || "",
      nextFollowupDate: "",
      notes: "",
    });
  };

  const handleConvertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertModalLead) return;

    setConversionError("");
    setSavingConversion(true);
    try {
      const convertedMemberId = await convertLeadToMember(convertModalLead.id, {
        fullName: convertModalLead.full_name,
        phone: convertModalLead.phone,
        email: convertModalLead.email,
        gender: convertForm.gender,
        planId: convertForm.planId,
        paidAmount: convertForm.paidAmount,
        paymentMode: convertForm.paymentMode,
        discount: convertForm.discount,
        notes: `Converted from Lead (${convertModalLead.source}). ${convertForm.notes || ""}`,
      });

      if (memberDataMode === "database") {
        if (convertModalLead.source === "public_enquiry_form") {
          setPublicLeads((current) =>
            current.map((lead) =>
              lead.id === convertModalLead.id
                ? { ...lead, status: "converted", converted_member_id: convertedMemberId }
                : lead
            )
          );
        } else {
          updateLead(convertModalLead.id, {
            status: "converted",
          });
        }
      } else if (convertModalLead.source === "public_enquiry_form") {
        await changeLeadStatus(convertModalLead, "converted");
      }
      if (convertForm.paidAmount > 0) {
        celebratePayment();
        sonnerToast.success("Payment saved ✅", {
          description: `${convertModalLead.full_name} converted to member with ${formatCurrency(convertForm.paidAmount)}.`,
        });
      } else {
        sonnerToast.success("Lead converted ✅", {
          description: `${convertModalLead.full_name} added as a member.`,
        });
      }
      setConvertModalLead(null);
    } catch (error) {
      setConversionError(error instanceof Error ? error.message : "Could not convert lead to member.");
    } finally {
      setSavingConversion(false);
    }
  };

  const handleWhatsAppLead = (lead: Lead) => {
    const tmpl =
      businessTemplates.find((t) => t.template_key === "lead_welcome") || businessTemplates[0];
    const planName =
      businessPlans.find((p) => p.id === lead.interested_plan_id)?.name ||
      lead.interested_service ||
      "Membership";

    const msg = (tmpl?.content || "Hi {member_name}, greeting from {business_name}!")
      .replace("{member_name}", lead.full_name)
      .replace("{business_name}", currentBusiness?.name || "our centre")
      .replace("{plan_name}", planName);

    window.open(buildWhatsAppLink(lead.phone, msg), "_blank");
  };

  const toggleLeadSelection = (id: string) => {
    setSelectedLeadIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allFilteredLeadsSelected =
    filteredLeads.length > 0 &&
    filteredLeads.every((l) => selectedLeadIds.includes(l.id));

  const toggleSelectAllLeads = () => {
    if (allFilteredLeadsSelected) {
      const fSet = new Set(filteredLeads.map((l) => l.id));
      setSelectedLeadIds((prev) => prev.filter((id) => !fSet.has(id)));
    } else {
      setSelectedLeadIds((prev) =>
        Array.from(new Set([...prev, ...filteredLeads.map((l) => l.id)]))
      );
    }
  };

  if (!leadsEnabled) {
    return (
      <div className="min-h-[420px] flex items-center justify-center">
        <Card className="w-full max-w-md border-[#EAE5EF]">
          <CardContent className="p-8 text-center space-y-3">
            <UserPlus className="mx-auto h-8 w-8 text-[#A855F7]" />
            <h1 className="text-lg font-bold text-[#18121F]">Leads Management unavailable</h1>
            <p className="text-sm text-[#5F5768]">
              This feature is currently disabled by the platform administrator.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 max-w-full space-y-6">
      {/* Header */}
      <PageHeader
        icon={<UserPlus className="w-5 h-5" />}
        title="Leads & Inquiries"
        description="Track enquiries from walk-ins and your public form, schedule follow-ups, and convert to members in one click."
        actions={
          <>
            <div className="relative" ref={moreActionsRef}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setMoreActionsOpen((open) => !open)}
                aria-expanded={moreActionsOpen}
                aria-haspopup="menu"
                className="text-xs gap-1.5 h-9 border-[#EAE5EF] text-[#18121F]"
              >
                <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" /> More
                {selectedLeadIds.length > 0 ? ` (${selectedLeadIds.length})` : ""}
              </Button>
              {moreActionsOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[#EAE5EF] bg-white p-1 shadow-lg z-30"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreActionsOpen(false);
                      setExportModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#18121F] hover:bg-[#FAF7FC] transition cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#581C87]" aria-hidden="true" />
                    Export (Excel / CSV)
                    {selectedLeadIds.length > 0 ? ` (${selectedLeadIds.length})` : ""}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreActionsOpen(false);
                      setImportModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#18121F] hover:bg-[#FAF7FC] transition cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#581C87]" aria-hidden="true" />
                    Import Leads
                  </button>
                </div>
              )}
            </div>
            <Button
              size="sm"
              onClick={() => setAddLeadOpen(true)}
              className="text-xs gap-1.5 h-9"
            >
              <Plus className="w-3.5 h-3.5" /> Add Lead
            </Button>
          </>
        }
      />

      {importBanner && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2"
        >
          <span>{importBanner}</span>
          <button
            type="button"
            onClick={() => setImportBanner(null)}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 4-Card Lead Funnel Summary */}
      <MotionFadeIn delay={0.05}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Total Inquiries"
            value={<AnimatedNumber value={countAll} />}
            icon={<UserPlus className="w-5 h-5" />}
            tone="brand"
            subtitle="All captured prospects"
          />
          <StatCard
            label="New (Action Needed)"
            value={<AnimatedNumber value={countNew} className="text-blue-700" />}
            icon={<Sparkles className="w-5 h-5" />}
            tone="blue"
            subtitle="Awaiting first contact"
          />
          <StatCard
            label="Follow-Up & Trial"
            value={<AnimatedNumber value={countFollowUp + countTrial} className="text-amber-700" />}
            icon={<Clock className="w-5 h-5" />}
            tone="amber"
            subtitle={`${countFollowUp} follow-up · ${countTrial} trial`}
          />
          <StatCard
            label="Converted"
            value={
              <span className="inline-flex items-baseline gap-2">
                <AnimatedNumber value={countConverted} className="text-emerald-700" />
                <span className="text-xs font-semibold text-[#5F5768]">({conversionRate}%)</span>
              </span>
            }
            icon={<TrendingUp className="w-5 h-5" />}
            tone="emerald"
            progressPercent={Number(conversionRate)}
            subtitle="Lead-to-member conversion rate"
          />
        </div>
      </MotionFadeIn>

      {/* Public Website Share Card (shown only when Public Website is enabled & username assigned) */}
      {currentBusiness?.public_website_enabled === true && currentBusiness?.public_username && (
        <div
          style={{
            backgroundColor: "var(--brand-soft, #FAF7FC)",
            borderColor: "var(--brand-soft-border, #E5DAF1)",
          }}
          className="rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="min-w-0 flex items-center gap-3">
            <Badge
              variant={currentBusiness.public_website_published ? "success" : "secondary"}
              className="text-[10px] shrink-0 gap-1"
            >
              <Sparkles className="w-3 h-3" />
              {currentBusiness.public_website_published ? "Public Website Live" : "Public Website Draft"}
            </Badge>
            <div className="min-w-0">
              <div
                style={{ color: "var(--brand-primary, #581C87)" }}
                className="text-xs font-mono font-semibold truncate"
              >
                {clientOrigin
                  ? `${clientOrigin}/${currentBusiness.public_username}`
                  : `/${currentBusiness.public_username}`}
              </div>
              {publicSettingsMessage && (
                <span role="status" className="text-[11px] text-rose-700 font-medium">
                  {publicSettingsMessage}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {currentBusiness.public_website_published && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const url =
                    typeof window !== "undefined"
                      ? `${window.location.origin}/${currentBusiness.public_username}`
                      : `/${currentBusiness.public_username}`;
                  navigator.clipboard?.writeText(url);
                  setCopiedLink(true);
                  window.setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="h-8 text-xs gap-1.5 bg-white"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedLink ? "Copied!" : "Copy Website URL"}
              </Button>
            )}
            <a
              href={
                currentBusiness.public_website_published
                  ? `/${currentBusiness.public_username}`
                  : `/${currentBusiness.public_username}?preview=1`
              }
              target="_blank"
              rel="noopener noreferrer"
            >
              <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 bg-white">
                <ExternalLink className="h-3.5 w-3.5" />
                {currentBusiness.public_website_published ? "View Website" : "Preview"}
              </Button>
            </a>
            <Link href="/business/settings?tab=website">
              <Button size="sm" variant="secondary" className="h-8 text-xs">
                {currentBusiness.public_website_published ? "Configure Website" : "Publish Website"}
              </Button>
            </Link>
          </div>
        </div>
      )}

      {/* Clean White Filter Toolbar */}
      <div className="min-w-0 max-w-full space-y-4">
        <div className="min-w-0 max-w-full rounded-xl border border-[#E6DDF0] bg-white p-3 shadow-[var(--memsubs-shadow-card)] flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="min-w-0 max-w-full xl:w-auto space-y-0">
            <TabsList className="p-1 gap-1">
              <TabsTrigger
                value="all"
                className="px-2.5 py-1.5 text-xs"
                badge={
                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                    {countAll}
                  </Badge>
                }
              >
                All
              </TabsTrigger>
              <TabsTrigger
                value="new"
                className="px-2.5 py-1.5 text-xs"
                badge={
                  <Badge variant="info" className="text-[10px] px-1.5 py-0">
                    {countNew}
                  </Badge>
                }
              >
                New
              </TabsTrigger>
              <TabsTrigger
                value="follow_up"
                className="px-2.5 py-1.5 text-xs"
                badge={
                  <Badge variant="warning" className="text-[10px] px-1.5 py-0">
                    {countFollowUp}
                  </Badge>
                }
              >
                Follow-up
              </TabsTrigger>
              <TabsTrigger
                value="trial"
                className="px-2.5 py-1.5 text-xs"
                badge={
                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                    {countTrial}
                  </Badge>
                }
              >
                Trial
              </TabsTrigger>
              <TabsTrigger
                value="converted"
                className="px-2.5 py-1.5 text-xs"
                badge={
                  <Badge variant="success" className="text-[10px] px-1.5 py-0">
                    {countConverted}
                  </Badge>
                }
              >
                Converted
              </TabsTrigger>
              <TabsTrigger
                value="dropped"
                className="px-2.5 py-1.5 text-xs"
                badge={
                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                    {countDropped}
                  </Badge>
                }
              >
                Dropped
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-[180px] sm:w-56 sm:flex-none">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#5F5768]" />
              <Input
                placeholder="Search leads..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9 text-xs border-[#E5DAF1]"
              />
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by lead source"
              className="h-9 rounded-lg border border-[#E5DAF1] bg-white px-2.5 text-xs font-medium text-[#18121F] max-w-[155px] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
            >
              <option value="all">All Sources</option>
              <option value="public_website">Public Website</option>
              <option value="public_enquiry_form">Public Form</option>
              <option value="excel_import">Excel / CSV Import</option>
              <option value="walk_in">Walk-in</option>
              <option value="instagram">Instagram</option>
              <option value="referral">Referral</option>
              <option value="google">Google</option>
              <option value="flyer">Flyer</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>

        {/* Leads Mobile Cards */}
        {(() => {
          const totalLeadPages = Math.max(1, Math.ceil(filteredLeads.length / LEAD_PAGE_SIZE));
          const safeLeadPage = Math.min(leadPage, totalLeadPages);
          const paginatedLeads = filteredLeads.slice(
            (safeLeadPage - 1) * LEAD_PAGE_SIZE,
            safeLeadPage * LEAD_PAGE_SIZE
          );
          return (
            <>
        <div className="grid gap-3 lg:hidden">
          {filteredLeads.length === 0 ? (
            <EmptyState
              icon={<UserPlus className="h-5 w-5" />}
              title="No leads in this view"
              description="Add a walk-in inquiry or share your Public Enquiry Form link to start capturing prospects."
              actionLabel="Add Lead"
              onAction={() => setAddLeadOpen(true)}
            />
          ) : (
            paginatedLeads.map((lead) => (
              <article
                key={lead.id}
                className="rounded-xl border border-[#EAE5EF] bg-white p-4 shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      aria-label={`Select ${lead.full_name}`}
                      checked={selectedLeadIds.includes(lead.id)}
                      onChange={() => toggleLeadSelection(lead.id)}
                      className="mt-1 h-5 w-5 shrink-0 accent-[#581C87]"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#18121F] truncate">{lead.full_name}</div>
                      <div className="text-xs text-[#5F5768]">{lead.phone}</div>
                      {lead.email && (
                        <div className="text-[11px] text-[#9b93a3] truncate">{lead.email}</div>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {lead.status === "new" && <Badge variant="info">New</Badge>}
                    {lead.status === "follow_up" && <Badge variant="warning">Follow-up</Badge>}
                    {lead.status === "trial" && <Badge variant="secondary">Trial</Badge>}
                    {lead.status === "converted" && <Badge variant="success">Converted</Badge>}
                    {lead.status === "dropped" && <Badge variant="outline">Dropped</Badge>}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-[#F0ECF3] pt-3 text-xs">
                  <div>
                    <span className="text-[#5F5768]">Interested in: </span>
                    <span className="font-medium text-[#18121F]">
                      {lead.interested_service ||
                        businessPlans.find((p) => p.id === lead.interested_plan_id)?.name ||
                        "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#5F5768]">Source: </span>
                    <span className="capitalize font-medium text-[#18121F]">
                      {lead.source.replace(/_/g, " ")}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#5F5768]">Enquiry: </span>
                    <span className="text-[#18121F]">
                      {formatDate(lead.latest_enquiry_at || lead.created_at)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#5F5768]">Follow-up: </span>
                    <span className="text-[#18121F]">
                      {lead.next_followup_date ? formatDate(lead.next_followup_date) : "—"}
                    </span>
                  </div>
                </div>

                {lead.notes && (
                  <p className="text-xs text-[#5F5768] line-clamp-2">{lead.notes}</p>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-[#F0ECF3] pt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openEditLead(lead)}
                    className="h-10 gap-1.5 text-xs"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleWhatsAppLead(lead)}
                    className="h-10 gap-1.5 text-xs text-[#128A45]"
                  >
                    <MessageSquare className="w-4 h-4" /> WhatsApp
                  </Button>
                  <a
                    href={`tel:${lead.phone}`}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#EAE5EF] px-3 text-xs font-medium text-[#18121F]"
                  >
                    <Phone className="w-4 h-4" /> Call
                  </a>
                  {lead.status !== "converted" ? (
                    <>
                      <Button
                        size="sm"
                        onClick={() => {
                          setConvertModalLead(lead);
                          const plan =
                            businessPlans.find((p) => p.id === lead.interested_plan_id) ||
                            businessPlans[0];
                          setConvertForm({
                            planId: plan?.id || "",
                            paidAmount: plan?.price || 0,
                            paymentMode: "upi",
                            discount: 0,
                            gender: "male",
                            notes: "",
                          });
                        }}
                        className="h-10 text-xs gap-1.5"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Convert
                      </Button>
                      <select
                        aria-label={`Change stage for ${lead.full_name}`}
                        value={lead.status}
                        onChange={(e) =>
                          void changeLeadStatus(lead, e.target.value as Lead["status"])
                        }
                        className="h-10 rounded-lg border border-[#EAE5EF] bg-white text-xs text-[#18121F] px-2.5"
                      >
                        <option value="new">New</option>
                        <option value="follow_up">Follow-up</option>
                        <option value="trial">Trial</option>
                        <option value="dropped">Dropped</option>
                      </select>
                    </>
                  ) : (
                    <span className="text-xs text-emerald-700 font-semibold px-2">Member ✓</span>
                  )}
                </div>
              </article>
            ))
          )}
        </div>

        {/* Leads Table (Desktop) */}
        <Card className="hidden lg:block min-w-0 max-w-full overflow-hidden border-[#E6DDF0] bg-white">
        <Table embedded>
          <TableHeader>
            <TableRow className="hover:bg-[#F6F3FA]">
              <TableHead className="w-9">
                <input
                  type="checkbox"
                  aria-label="Select all filtered leads"
                  checked={allFilteredLeadsSelected}
                  onChange={toggleSelectAllLeads}
                  className="h-3.5 w-3.5 accent-[#581C87] cursor-pointer"
                />
              </TableHead>
              <TableHead className="whitespace-nowrap">Prospect</TableHead>
              <TableHead className="whitespace-nowrap">Interested In</TableHead>
              <TableHead className="whitespace-nowrap">Source</TableHead>
              <TableHead className="whitespace-nowrap">Stage</TableHead>
              <TableHead className="whitespace-nowrap">Enquiry Date</TableHead>
              <TableHead className="whitespace-nowrap">Follow-Up</TableHead>
              <TableHead className="whitespace-nowrap">Notes</TableHead>
              <TableHead className="text-right whitespace-nowrap">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredLeads.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="p-6">
                  <EmptyState
                    icon={<UserPlus className="h-5 w-5" />}
                    title="No leads in this view"
                    description="Add a walk-in inquiry or share your Public Enquiry Form link to start capturing prospects."
                    actionLabel="Add Lead"
                    onAction={() => setAddLeadOpen(true)}
                  />
                </TableCell>
              </TableRow>
            ) : (
              paginatedLeads.map((lead) => (
                <TableRow key={lead.id}>
                  <TableCell className="w-9">
                    <input
                      type="checkbox"
                      aria-label={`Select ${lead.full_name}`}
                      checked={selectedLeadIds.includes(lead.id)}
                      onChange={() => toggleLeadSelection(lead.id)}
                      className="h-3.5 w-3.5 accent-[#581C87] cursor-pointer"
                    />
                  </TableCell>
                  <TableCell>
                    <div className="font-semibold text-[#18121F]">{lead.full_name}</div>
                    <div className="text-xs text-[#5F5768]">{lead.phone}</div>
                    {lead.email && (
                      <div className="max-w-[180px] truncate text-[11px] text-[#9b93a3]">
                        {lead.email}
                      </div>
                    )}
                  </TableCell>

                  <TableCell className="text-xs text-[#18121F]">
                    {lead.interested_service ||
                      businessPlans.find((p) => p.id === lead.interested_plan_id)?.name ||
                      "—"}
                  </TableCell>

                  <TableCell>
                    <span className="capitalize text-[11px] font-medium text-[#18121F] bg-[#FAFAFC] border border-[#EAE5EF] px-2 py-0.5 rounded-md whitespace-nowrap">
                      {lead.source.replace(/_/g, " ")}
                    </span>
                  </TableCell>

                  <TableCell>
                    {lead.status === "new" && <Badge variant="info">New</Badge>}
                    {lead.status === "follow_up" && <Badge variant="warning">Follow-up</Badge>}
                    {lead.status === "trial" && <Badge variant="secondary">Trial</Badge>}
                    {lead.status === "converted" && <Badge variant="success">Converted</Badge>}
                    {lead.status === "dropped" && <Badge variant="outline">Dropped</Badge>}
                  </TableCell>

                  <TableCell className="whitespace-nowrap text-xs text-[#5F5768]">
                    {formatDate(lead.latest_enquiry_at || lead.created_at)}
                  </TableCell>

                  <TableCell className="whitespace-nowrap">
                    {lead.next_followup_date ? (
                      <div className="flex items-center gap-1 text-xs text-[#18121F]">
                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                        <span>{formatDate(lead.next_followup_date)}</span>
                      </div>
                    ) : (
                      <span className="text-xs text-[#9b93a3]">—</span>
                    )}
                  </TableCell>

                  <TableCell>
                    <span
                      title={lead.notes || "No notes"}
                      className="text-xs text-[#5F5768] line-clamp-1 max-w-[180px]"
                    >
                      {lead.notes || "—"}
                    </span>
                  </TableCell>

                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditLead(lead)}
                        className="h-8 w-8 p-0 text-[#5F5768] hover:text-[#18121F]"
                        title="Edit Lead"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleWhatsAppLead(lead)}
                        className="h-8 w-8 p-0 text-[#25D366] hover:bg-emerald-50"
                        title="WhatsApp Follow-up"
                      >
                        <MessageSquare className="w-4 h-4" />
                      </Button>

                      <a href={`tel:${lead.phone}`}>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0 text-[#5F5768]"
                          title="Call Lead"
                        >
                          <Phone className="w-4 h-4" />
                        </Button>
                      </a>

                      {lead.status !== "converted" ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setConvertModalLead(lead);
                            const plan =
                              businessPlans.find((p) => p.id === lead.interested_plan_id) ||
                              businessPlans[0];
                            setConvertForm({
                              planId: plan?.id || "",
                              paidAmount: plan?.price || 0,
                              paymentMode: "upi",
                              discount: 0,
                              gender: "male",
                              notes: "",
                            });
                          }}
                          className="h-8 text-xs gap-1"
                        >
                          <UserCheck className="w-3 h-3" /> Convert
                        </Button>
                      ) : (
                        <span className="text-xs text-emerald-700 font-semibold px-2 whitespace-nowrap">
                          Member ✓
                        </span>
                      )}

                      {lead.status !== "converted" && (
                        <select
                          aria-label={`Change stage for ${lead.full_name}`}
                          value={lead.status}
                          onChange={(e) =>
                            void changeLeadStatus(lead, e.target.value as Lead["status"])
                          }
                          className="h-8 rounded-lg border border-[#EAE5EF] bg-white text-xs text-[#18121F] px-1.5"
                        >
                          <option value="new">New</option>
                          <option value="follow_up">Follow-up</option>
                          <option value="trial">Trial</option>
                          <option value="dropped">Dropped</option>
                        </select>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        </Card>
        <PaginationBar
          page={safeLeadPage}
          pageSize={LEAD_PAGE_SIZE}
          totalItems={filteredLeads.length}
          onPageChange={setLeadPage}
          itemLabel="leads"
        />
            </>
          );
        })()}
      </div>

      {/* MODAL 1: ADD LEAD */}
      <Dialog open={addLeadOpen} onOpenChange={setAddLeadOpen}>
        <DialogHeader>
          <DialogTitle>Add Lead / Inquiry</DialogTitle>
          <DialogDescription>
            Record customer inquiry details for fast follow-up.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleCreateLead} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Prospect Name *</label>
            <Input
              required
              placeholder="e.g. Varun Sharma"
              value={leadForm.fullName}
              onChange={(e) => setLeadForm({ ...leadForm, fullName: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Phone Number *</label>
              <Input
                required
                placeholder="e.g. 9812345678"
                value={leadForm.phone}
                onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Source</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={leadForm.source}
                onChange={(e) =>
                  setLeadForm({
                    ...leadForm,
                    source: e.target.value as typeof leadForm.source,
                  })
                }
              >
                <option value="walk_in">Walk-in Inquiry</option>
                <option value="instagram">Instagram / Social Media</option>
                <option value="referral">Member Referral</option>
                <option value="google">Google Search / Maps</option>
                <option value="flyer">Flyer / Banner</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Interested Plan</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={leadForm.interestedPlanId}
                onChange={(e) => setLeadForm({ ...leadForm, interestedPlanId: e.target.value })}
              >
                {businessPlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name} ({formatCurrency(plan.price)})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Next Follow-up Date</label>
              <Input
                type="datetime-local"
                value={leadForm.nextFollowupDate}
                onChange={(e) => setLeadForm({ ...leadForm, nextFollowupDate: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Notes</label>
            <Input
              placeholder="e.g. Prefers morning batch, will decide after trial"
              value={leadForm.notes}
              onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAddLeadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Lead</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* MODAL 2: EDIT LEAD */}
      <Dialog open={!!editModalLead} onOpenChange={(open) => !open && setEditModalLead(null)}>
        <DialogHeader>
          <DialogTitle>Edit Lead — {editModalLead?.full_name}</DialogTitle>
          <DialogDescription>
            Update follow-up schedule, stage, and inquiry notes without losing lead history.
          </DialogDescription>
        </DialogHeader>
        {editModalLead && (
          <form onSubmit={handleEditSubmit} className="space-y-4">
            {editModalLead.source !== "public_enquiry_form" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Prospect Name *</label>
                  <Input
                    required
                    value={editForm.fullName}
                    onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Phone Number *</label>
                  <Input
                    required
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Stage</label>
                <select
                  className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm({ ...editForm, status: e.target.value as Lead["status"] })
                  }
                >
                  <option value="new">New</option>
                  <option value="follow_up">Follow-up</option>
                  <option value="trial">Trial / Demo</option>
                  <option value="converted">Converted</option>
                  <option value="dropped">Dropped</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Next Follow-up Date</label>
                <Input
                  type="datetime-local"
                  value={editForm.nextFollowupDate}
                  onChange={(e) => setEditForm({ ...editForm, nextFollowupDate: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Notes</label>
              <Input
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditModalLead(null)}>
                Cancel
              </Button>
              <Button type="submit">Save Changes</Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>

      {/* MODAL 3: CONVERT LEAD TO MEMBER */}
      <Dialog
        open={!!convertModalLead}
        onOpenChange={(open) => !open && setConvertModalLead(null)}
      >
        <DialogHeader>
          <DialogTitle>Convert to Member — {convertModalLead?.full_name}</DialogTitle>
          <DialogDescription>
            Creates an active member and preserves the original lead history as Converted.
          </DialogDescription>
        </DialogHeader>

        {convertModalLead && (
          <form onSubmit={handleConvertSubmit} className="space-y-4">
            <div className="p-3 bg-[#FAFAFC] rounded-xl text-xs space-y-1 border border-[#EAE5EF]">
              <div className="text-[#5F5768]">Prospect Details:</div>
              <div className="font-semibold text-[#18121F]">
                {convertModalLead.full_name} • {convertModalLead.phone}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Membership Plan *</label>
                <select
                  className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                  value={convertForm.planId}
                  onChange={(e) => {
                    const pId = e.target.value;
                    const p = businessPlans.find((pl) => pl.id === pId);
                    setConvertForm({
                      ...convertForm,
                      planId: pId,
                      paidAmount: p?.price || 0,
                    });
                  }}
                >
                  {businessPlans
                    .filter((p) => p.is_active)
                    .map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name} — {formatCurrency(plan.price)}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Gender</label>
                <select
                  className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                  value={convertForm.gender}
                  onChange={(e) =>
                    setConvertForm({
                      ...convertForm,
                      gender: e.target.value as "male" | "female" | "other",
                    })
                  }
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Discount (₹)</label>
                <Input
                  type="number"
                  min={0}
                  value={convertForm.discount}
                  onChange={(e) =>
                    setConvertForm({ ...convertForm, discount: Number(e.target.value) })
                  }
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Amount Paid Now *</label>
                <Input
                  type="number"
                  min={0}
                  required
                  value={convertForm.paidAmount}
                  onChange={(e) =>
                    setConvertForm({ ...convertForm, paidAmount: Number(e.target.value) })
                  }
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Payment Mode</label>
                <select
                  className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                  value={
                    getEnabledMemberPaymentModes(currentBusiness?.payment_options).some(
                      (m) => m.value === convertForm.paymentMode
                    )
                      ? convertForm.paymentMode
                      : getEnabledMemberPaymentModes(currentBusiness?.payment_options)[0].value
                  }
                  onChange={(e) =>
                    setConvertForm({
                      ...convertForm,
                      paymentMode: e.target.value as "cash" | "upi" | "manual" | "razorpay",
                    })
                  }
                >
                  {getEnabledMemberPaymentModes(currentBusiness?.payment_options).map((mode) => (
                    <option key={mode.value} value={mode.value}>
                      {mode.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {conversionError && (
              <p role="alert" className="text-sm font-medium text-rose-700">
                {conversionError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConvertModalLead(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingConversion}>
                {savingConversion ? "Saving..." : "Confirm & Add Member"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>

      {/* GUIDED 6-STEP LEAD EXCEL / CSV IMPORT WIZARD */}
      <DataImportWizard
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        type="leads"
        plans={businessPlans}
        existingLeads={existingLeadSummaries}
        timezone={currentBusiness?.timezone || "Asia/Kolkata"}
        onLeadsCommitted={({ job, importedLeads, updatedLeads }) => {
          applyImportedLeads({
            jobId: job.id,
            fileName: job.file_name,
            importedLeads,
            updatedLeads,
          });
          setImportBanner(
            `Import complete: ${job.imported_rows} new lead(s) imported${
              job.updated_rows > 0 ? `, ${job.updated_rows} updated` : ""
            }${job.skipped_rows > 0 ? `, ${job.skipped_rows} skipped` : ""}${
              job.failed_rows > 0 ? `, ${job.failed_rows} failed` : ""
            }.`
          );
        }}
      />

      {/* COMMON EXCEL / CSV LEAD EXPORT DIALOG */}
      <ExportDialog
        open={exportModalOpen}
        onOpenChange={setExportModalOpen}
        scope="business"
        module="leads"
        title="Export Leads"
        description="Download all, filtered, selected, or follow-up-due leads in Excel (.xlsx) or CSV."
        totalCount={allLeads.length}
        filteredCount={filteredLeads.length}
        selectedIds={selectedLeadIds}
        enableDateRange
        presets={[
          {
            value: "leads_default",
            label: "Leads Export",
            description: "Uses All, Current View, or Selected leads with optional date range",
          },
          {
            value: "followup_due",
            label: "Follow-Up Due Leads",
            description: "Open leads with follow-up scheduled for today or overdue",
            statusFilterOverride: "followup_due",
          },
        ]}
        buildPayload={({ recordScope, dateFrom, dateTo, selectedPreset }) => ({
          statusFilter: selectedPreset?.statusFilterOverride,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          selectedIds:
            selectedPreset?.statusFilterOverride
              ? undefined
              : recordScope === "selected"
                ? selectedLeadIds
                : recordScope === "filtered"
                  ? filteredLeads.map((l) => l.id)
                  : undefined,
          localData: {
            businessName: currentBusiness?.name,
            timezone: currentBusiness?.timezone || "Asia/Kolkata",
            leads: allLeads,
          },
        })}
      />
    </div>
  );
}
