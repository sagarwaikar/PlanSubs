"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Info,
  Loader2,
  ShieldAlert,
  Sparkles,
  Upload,
  XCircle,
} from "lucide-react";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MemberStatusBadge } from "@/components/members/member-status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ImportHistoryPanel } from "@/components/imports/import-history-panel";
import {
  getImportFieldsForType,
  type ExistingLeadSummary,
  type ExistingMemberSummary,
  type ExistingPaymentSummary,
  type ValidatedLeadRow,
  type ValidatedMemberRow,
  type ValidatedPaymentRow,
} from "@/lib/import-engine";
import { formatCurrency, formatDate } from "@/lib/utils";
import type {
  ImportDuplicateMode,
  ImportJobRecord,
  ImportType,
  Lead,
  Member,
  MemberPayment,
  Membership,
  MembershipPlan,
} from "@/types";

interface DataImportWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: ImportType;
  plans: MembershipPlan[];
  existingMembers?: ExistingMemberSummary[];
  existingLeads?: ExistingLeadSummary[];
  existingPayments?: ExistingPaymentSummary[];
  timezone?: string;
  onMembersCommitted?: (payload: {
    job: ImportJobRecord;
    importedMembers: Member[];
    importedMemberships: Membership[];
    updatedMembers: Array<{ id: string; updates: Partial<Member> }>;
  }) => void;
  onLeadsCommitted?: (payload: {
    job: ImportJobRecord;
    importedLeads: Lead[];
    updatedLeads: Array<{ id: string; updates: Partial<Lead> }>;
  }) => void;
  onPaymentsCommitted?: (payload: {
    job: ImportJobRecord;
    importedPayments: MemberPayment[];
  }) => void;
}

interface ParsedUploadPayload {
  fileName: string;
  fileSizeBytes: number;
  fileFormat: "xlsx" | "csv";
  totalRows: number;
  headers: string[];
  sampleValues: Record<string, string[]>;
  autoMapping: Record<string, string>;
  usedSavedPreset: boolean;
  rows: Record<string, string>[];
}

interface ValidationResponsePayload {
  importType: ImportType;
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    duplicateInFileRows: number;
    duplicateExistingRows: number;
    duplicateRows: number;
    readyRows: number;
  };
  unmatchedPlanLabels: string[];
  availablePlans: Array<{ id: string; name: string; price: number; duration_days: number }>;
  rows: Array<ValidatedMemberRow | ValidatedLeadRow | ValidatedPaymentRow>;
}

const STEP_LABELS = [
  "1. Upload",
  "2. Map Columns",
  "3. Preview",
  "4. Validate",
  "5. Confirm",
  "6. Results",
] as const;

function makeIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `imp-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function DataImportWizard({
  open,
  onOpenChange,
  type,
  plans,
  existingMembers = [],
  existingLeads = [],
  existingPayments = [],
  timezone = "Asia/Kolkata",
  onMembersCommitted,
  onLeadsCommitted,
  onPaymentsCommitted,
}: DataImportWizardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [viewMode, setViewMode] = useState<"wizard" | "history">("wizard");
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Parsed state
  const [parsed, setParsed] = useState<ParsedUploadPayload | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [planResolution, setPlanResolution] = useState<Record<string, string>>({});
  const [appendUnmappedToNotes, setAppendUnmappedToNotes] = useState(false);
  const [saveMappingPreset, setSaveMappingPreset] = useState(true);

  // Validation state
  const [validation, setValidation] = useState<ValidationResponsePayload | null>(null);
  const [validationFilter, setValidationFilter] = useState<"all" | "ready" | "duplicates" | "errors">("all");
  const [duplicateMode, setDuplicateMode] = useState<ImportDuplicateMode>("skip");
  const [confirmUpdateExisting, setConfirmUpdateExisting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());

  // Final result state
  const [committedJob, setCommittedJob] = useState<ImportJobRecord | null>(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  const fields = useMemo(() => getImportFieldsForType(type), [type]);
  const entityTitle =
    type === "members"
      ? "Members"
      : type === "member_payments"
        ? "Historical Payments"
        : "Leads";

  const resetWizard = () => {
    setStep(1);
    setError(null);
    setParsed(null);
    setColumnMapping({});
    setPlanResolution({});
    setAppendUnmappedToNotes(false);
    setValidation(null);
    setValidationFilter("all");
    setDuplicateMode("skip");
    setConfirmUpdateExisting(false);
    setCommittedJob(null);
    setIdempotencyKey(makeIdempotencyKey());
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen && !busy) {
      resetWizard();
      setViewMode("wizard");
    }
    onOpenChange(nextOpen);
  };

  // Detect whether required fields (full_name & phone) are mapped
  const mappedTargets = useMemo(() => {
    const set = new Set<string>();
    for (const val of Object.values(columnMapping)) {
      if (val && val !== "__ignore__") set.add(val);
    }
    return set;
  }, [columnMapping]);

  const missingRequiredFields = useMemo(
    () => fields.filter((f) => f.required && !mappedTargets.has(f.key)),
    [fields, mappedTargets]
  );

  const unmappedHeaders = useMemo(() => {
    if (!parsed) return [];
    return parsed.headers.filter((h) => !columnMapping[h] || columnMapping[h] === "__ignore__");
  }, [parsed, columnMapping]);

  // Unique Excel plan labels that don't match an existing plan name (for Member Step 2 inline resolution)
  const unmatchedExcelPlans = useMemo(() => {
    if (type !== "members" || !parsed) return [];
    const planHeader = Object.entries(columnMapping).find(([, v]) => v === "plan_name")?.[0];
    if (!planHeader) return [];
    const knownNames = new Set(plans.map((p) => p.name.trim().toLowerCase()));
    const unknown = new Set<string>();
    for (const row of parsed.rows) {
      const val = (row[planHeader] || "").trim();
      if (val && !knownNames.has(val.toLowerCase())) {
        unknown.add(val);
      }
    }
    return Array.from(unknown);
  }, [type, parsed, columnMapping, plans]);

  const templatePlansQuery = useMemo(() => {
    const names = plans
      .filter((p) => p.is_active !== false)
      .slice(0, 2)
      .map((p) => p.name)
      .join(",");
    return names ? `&plans=${encodeURIComponent(names)}` : "";
  }, [plans]);

  // Step 1: Parse uploaded .xlsx or .csv file on server
  const handleUploadFile = async (file: File) => {
    setError(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("type", type);

      const res = await fetch("/api/business/imports/parse", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Could not read the uploaded file.");
        return;
      }

      setParsed(data as ParsedUploadPayload);
      setColumnMapping(data.autoMapping || {});
      setPlanResolution({});
      setIdempotencyKey(makeIdempotencyKey());
      setStep(2);
    } catch {
      setError("Network error while uploading file. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  // Step 2 -> Step 3/4: Server-side validation
  const runServerValidation = async (targetStep: 3 | 4) => {
    if (!parsed) return;
    if (missingRequiredFields.length > 0) {
      setError(
        `Please map the required column(s): ${missingRequiredFields.map((f) => f.label).join(", ")}.`
      );
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/business/imports/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          importType: type,
          rows: parsed.rows,
          columnMapping,
          planResolution,
          appendUnmappedToNotes,
          localContext: {
            plans,
            members: existingMembers,
            leads: existingLeads,
            payments: existingPayments,
            timezone,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Validation failed.");
        return;
      }

      setValidation(data as ValidationResponsePayload);
      setStep(targetStep);
    } catch {
      setError("Network error during validation.");
    } finally {
      setBusy(false);
    }
  };

  // Step 5 -> Step 6: Idempotent batch commit
  const handleCommitImport = async () => {
    if (!parsed) return;
    if (duplicateMode === "update_confirmed" && !confirmUpdateExisting) {
      setError("Please tick the confirmation checkbox before updating existing records.");
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/business/imports/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          importType: type,
          fileName: parsed.fileName,
          fileSizeBytes: parsed.fileSizeBytes,
          idempotencyKey,
          rows: parsed.rows,
          columnMapping,
          planResolution,
          appendUnmappedToNotes,
          saveMappingPreset,
          duplicateMode,
          confirmUpdateExisting,
          localContext: {
            plans,
            members: existingMembers,
            leads: existingLeads,
            payments: existingPayments,
            timezone,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Import failed. No partial corruption occurred.");
        return;
      }

      const job = data.job as ImportJobRecord;
      setCommittedJob(job);
      setHistoryRefreshKey((k) => k + 1);

      if (!data.alreadyCommitted) {
        if (type === "members" && onMembersCommitted) {
          onMembersCommitted({
            job,
            importedMembers: data.importedMembers || [],
            importedMemberships: data.importedMemberships || [],
            updatedMembers: data.updatedMembers || [],
          });
        } else if (type === "leads" && onLeadsCommitted) {
          onLeadsCommitted({
            job,
            importedLeads: data.importedLeads || [],
            updatedLeads: data.updatedLeads || [],
          });
        } else if (type === "member_payments" && onPaymentsCommitted) {
          onPaymentsCommitted({
            job,
            importedPayments: data.importedHistoricalPayments || [],
          });
        }
      }

      setStep(6);
    } catch {
      setError("Network error while committing import.");
    } finally {
      setBusy(false);
    }
  };

  const filteredValidationRows = useMemo(() => {
    if (!validation) return [];
    return validation.rows.filter((r) => {
      if (validationFilter === "ready") return r.outcome === "ready";
      if (validationFilter === "errors") return r.outcome === "error";
      if (validationFilter === "duplicates") {
        return r.outcome === "duplicate_in_file" || r.outcome === "duplicate_existing";
      }
      return true;
    });
  }, [validation, validationFilter]);

  const effectiveReadyCount = useMemo(() => {
    if (!validation) return 0;
    const base = validation.summary.readyRows;
    if (duplicateMode === "update_confirmed" && confirmUpdateExisting) {
      return base + validation.summary.duplicateExistingRows;
    }
    return base;
  }, [validation, duplicateMode, confirmUpdateExisting]);

  return (
    <Dialog open={open} onOpenChange={handleClose} className="max-w-4xl">
      <DialogHeader className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
          <div>
            <DialogTitle className="text-[#18121F] flex items-center gap-2">
              <FileSpreadsheet
                className="w-5 h-5"
                style={{ color: "var(--brand-primary, #581C87)" }}
              />
              Import {entityTitle} (Excel / CSV)
            </DialogTitle>
            <DialogDescription className="text-xs text-[#716879] mt-1">
              Guided 6-step transfer with column mapping, duplicate detection, and data integrity safeguards.
            </DialogDescription>
          </div>

          <div className="inline-flex rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("wizard")}
              className={`px-3 py-1.5 rounded-md font-medium transition cursor-pointer ${
                viewMode === "wizard"
                  ? "bg-white text-[#18121F] shadow-xs"
                  : "text-[#716879] hover:text-[#18121F]"
              }`}
            >
              New Import
            </button>
            <button
              type="button"
              onClick={() => setViewMode("history")}
              className={`px-3 py-1.5 rounded-md font-medium inline-flex items-center gap-1 transition cursor-pointer ${
                viewMode === "history"
                  ? "bg-white text-[#18121F] shadow-xs"
                  : "text-[#716879] hover:text-[#18121F]"
              }`}
            >
              <History className="w-3.5 h-3.5" /> History
            </button>
          </div>
        </div>
      </DialogHeader>

      {viewMode === "history" ? (
        <div className="space-y-4">
          <ImportHistoryPanel type={type} refreshKey={historyRefreshKey} />
          <div className="flex justify-end pt-3 border-t border-[#EAE5EF]">
            <Button type="button" variant="outline" size="sm" onClick={() => setViewMode("wizard")}>
              Back to Import
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* 6-Step Progress Indicator */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {STEP_LABELS.map((label, idx) => {
              const stepNum = (idx + 1) as 1 | 2 | 3 | 4 | 5 | 6;
              const isActive = step === stepNum;
              const isDone = step > stepNum;
              return (
                <div
                  key={label}
                  className={`rounded-lg border px-2 py-1.5 text-center text-[11px] font-semibold transition ${
                    isActive
                      ? "border-[var(--brand-primary,#581C87)] bg-[var(--brand-soft,#FAF7FC)] text-[var(--brand-primary,#581C87)]"
                      : isDone
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-[#EAE5EF] bg-[#FAFAFC] text-[#9B93A3]"
                  }`}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    {isDone && <Check className="w-3 h-3" />}
                    {label}
                  </span>
                </div>
              );
            })}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 flex items-start gap-2">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 1: UPLOAD EXCEL / CSV + SAMPLE TEMPLATES */}
          {/* ============================================================== */}
          {step === 1 && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleUploadFile(f);
                }}
                className={`rounded-2xl border-2 border-dashed p-8 text-center transition ${
                  dragActive
                    ? "border-[var(--brand-primary,#581C87)] bg-[var(--brand-soft,#FAF7FC)]"
                    : "border-[#DDD4E8] bg-[#FAFAFC] hover:bg-[#F5F1FA]/60"
                }`}
              >
                <div
                  className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: "var(--brand-soft, #F3EFF7)",
                    color: "var(--brand-primary, #581C87)",
                  }}
                >
                  {busy ? (
                    <Loader2 className="w-6 h-6 animate-spin" />
                  ) : (
                    <Upload className="w-6 h-6" />
                  )}
                </div>
                <p className="text-sm font-semibold text-[#18121F]">
                  {busy ? "Reading spreadsheet…" : `Drop your ${entityTitle} Excel or CSV file here`}
                </p>
                <p className="text-xs text-[#716879] mt-1">
                  Supports <strong>.xlsx</strong> and <strong>.csv</strong> (up to 5 MB / 5,000 rows).
                  Any column names work — you&apos;ll map them in the next step.
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.csv"
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadFile(f);
                    }}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" /> Choose Excel / CSV File
                  </Button>
                </div>
              </div>

              {/* Sample Template Download Box */}
              <div className="rounded-xl border border-[#EAE5EF] bg-white p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-[#18121F]">
                    Need a ready-to-fill sample template?
                  </div>
                  <p className="text-[11px] text-[#716879]">
                    Download our sample {entityTitle.toLowerCase()} template with example formatting.
                    Using the template is optional — your existing Excel file works too.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={`/api/business/imports/template?type=${type}&format=xlsx${templatePlansQuery}`}
                    download
                  >
                    <Button type="button" size="sm" variant="outline" className="text-xs gap-1.5 h-8">
                      <Download className="w-3.5 h-3.5" /> .xlsx Template
                    </Button>
                  </a>
                  <a
                    href={`/api/business/imports/template?type=${type}&format=csv${templatePlansQuery}`}
                    download
                  >
                    <Button type="button" size="sm" variant="outline" className="text-xs gap-1.5 h-8">
                      <Download className="w-3.5 h-3.5" /> .csv Template
                    </Button>
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 2: MAP EXCEL COLUMNS TO MemSubs FIELDS */}
          {/* ============================================================== */}
          {step === 2 && parsed && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-[#581C87]" />
                  <span className="font-semibold text-[#18121F]">{parsed.fileName}</span>
                  <Badge variant="secondary" className="text-[10px]">
                    {parsed.totalRows} rows detected
                  </Badge>
                  {parsed.usedSavedPreset && (
                    <Badge variant="success" className="text-[10px] gap-1">
                      <Sparkles className="w-3 h-3" /> Saved mapping applied
                    </Badge>
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetWizard}
                  className="text-[11px] font-semibold text-[#716879] hover:text-[#18121F] underline cursor-pointer"
                >
                  Change file
                </button>
              </div>

              {missingRequiredFields.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>
                    Required field(s) not yet mapped:{" "}
                    <strong>{missingRequiredFields.map((f) => f.label).join(", ")}</strong>
                  </span>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-[#EAE5EF] max-h-72 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-[#FAFAFC]">
                      <TableHead className="text-xs">Your Excel / CSV Column</TableHead>
                      <TableHead className="text-xs">Sample Values (from file)</TableHead>
                      <TableHead className="text-xs">Maps to MemSubs Field</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {parsed.headers.map((header) => {
                      const currentTarget = columnMapping[header] || "__ignore__";
                      const samples = parsed.sampleValues[header] || [];
                      return (
                        <TableRow key={header}>
                          <TableCell className="text-xs font-semibold text-[#18121F] whitespace-nowrap">
                            {header}
                          </TableCell>
                          <TableCell className="text-[11px] text-[#716879] max-w-[240px] truncate">
                            {samples.length > 0 ? samples.join("  •  ") : <span className="italic text-[#B5ADB9]">Empty</span>}
                          </TableCell>
                          <TableCell>
                            <select
                              aria-label={`Map column ${header}`}
                              value={currentTarget}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                setColumnMapping((prev) => {
                                  const next = { ...prev };
                                  // Clear previous owner of the same target field to avoid collisions
                                  if (nextVal !== "__ignore__") {
                                    for (const [k, v] of Object.entries(next)) {
                                      if (k !== header && v === nextVal) {
                                        next[k] = "__ignore__";
                                      }
                                    }
                                  }
                                  next[header] = nextVal;
                                  return next;
                                });
                              }}
                              className={`h-8 w-full rounded-lg border px-2 text-xs bg-white ${
                                currentTarget !== "__ignore__"
                                  ? "border-[#C4B5D4] text-[#18121F] font-medium"
                                  : "border-[#EAE5EF] text-[#716879]"
                              }`}
                            >
                              <option value="__ignore__">— Ignore this column —</option>
                              {fields.map((f) => (
                                <option key={f.key} value={f.key}>
                                  {f.label}
                                  {f.required ? " *" : ""}
                                </option>
                              ))}
                            </select>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Plan Name Resolution for unmatched Member plans */}
              {type === "members" && unmatchedExcelPlans.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    Unrecognized Membership Plan Names Found ({unmatchedExcelPlans.length})
                  </div>
                  <p className="text-[11px] text-amber-800">
                    Map each plan name from your file to an existing MemSubs plan, or choose{" "}
                    <strong>Profile-Only</strong> (no membership created). MemSubs never auto-creates messy plans.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {unmatchedExcelPlans.map((label) => (
                      <div
                        key={label}
                        className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2"
                      >
                        <span className="text-xs font-semibold text-[#18121F] truncate" title={label}>
                          {label}
                        </span>
                        <select
                          aria-label={`Resolve plan ${label}`}
                          value={planResolution[label.toLowerCase()] || ""}
                          onChange={(e) =>
                            setPlanResolution((prev) => ({
                              ...prev,
                              [label.toLowerCase()]: e.target.value,
                            }))
                          }
                          className="h-7 rounded-md border border-[#EAE5EF] bg-white px-2 text-xs text-[#18121F] max-w-[180px]"
                        >
                          <option value="">Select plan…</option>
                          {plans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({formatCurrency(p.price)})
                            </option>
                          ))}
                          <option value="__profile_only__">Profile-Only (No Plan)</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Unmapped column & Preset options */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-2.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-[#18121F]">
                  <input
                    type="checkbox"
                    checked={appendUnmappedToNotes}
                    onChange={(e) => setAppendUnmappedToNotes(e.target.checked)}
                    className="h-4 w-4 accent-[#581C87]"
                  />
                  <span>
                    Append {unmappedHeaders.length} unmapped column(s) into <strong>Notes</strong>{" "}
                    (so extra info is never lost)
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-[#716879]">
                  <input
                    type="checkbox"
                    checked={saveMappingPreset}
                    onChange={(e) => setSaveMappingPreset(e.target.checked)}
                    className="h-4 w-4 accent-[#581C87]"
                  />
                  <span>Remember mapping for next import</span>
                </label>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EAE5EF]">
                <Button type="button" variant="outline" size="sm" onClick={() => setStep(1)} disabled={busy}>
                  <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || missingRequiredFields.length > 0}
                  onClick={() => void runServerValidation(3)}
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Validating…
                    </>
                  ) : (
                    <>
                      Preview Mapped Data <ArrowRight className="w-3.5 h-3.5 ml-1" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 3: PREVIEW MAPPED RECORDS */}
          {/* ============================================================== */}
          {step === 3 && validation && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#716879]">
                <span>
                  Showing first{" "}
                  <strong>{Math.min(20, validation.rows.length)}</strong> of{" "}
                  <strong>{validation.summary.totalRows}</strong> mapped rows. Verify dates, plans,
                  and balances before running duplicate & error checks.
                </span>
                {type === "members" && (
                  <Badge variant="secondary" className="text-[10px]">
                    Historical balances only — zero fake cash receipts
                  </Badge>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#EAE5EF] max-h-80 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-[#FAFAFC]">
                      <TableHead className="text-[11px]">Row</TableHead>
                      <TableHead className="text-[11px]">Name & Mobile</TableHead>
                      {type === "members" ? (
                        <>
                          <TableHead className="text-[11px]">Plan & Dates</TableHead>
                          <TableHead className="text-[11px]">Financial Snapshot</TableHead>
                          <TableHead className="text-[11px]">Derived Status</TableHead>
                        </>
                      ) : type === "member_payments" ? (
                        <>
                          <TableHead className="text-[11px]">Payment Date & Mode</TableHead>
                          <TableHead className="text-[11px]">Amount & Ref</TableHead>
                          <TableHead className="text-[11px]">Status & Origin</TableHead>
                        </>
                      ) : (
                        <>
                          <TableHead className="text-[11px]">Interest & Source</TableHead>
                          <TableHead className="text-[11px]">Stage & Follow-up</TableHead>
                          <TableHead className="text-[11px]">Notes</TableHead>
                        </>
                      )}
                      <TableHead className="text-[11px]">Check</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {validation.rows.slice(0, 20).map((row) => {
                      if (type === "members") {
                        const mr = row as ValidatedMemberRow;
                        const p = mr.parsed;
                        return (
                          <TableRow key={mr.rowNumber}>
                            <TableCell className="text-xs font-mono text-[#716879]">#{mr.rowNumber}</TableCell>
                            <TableCell>
                              <div className="text-xs font-semibold text-[#18121F]">
                                {p?.full_name || mr.rawValues[Object.keys(mr.rawValues)[0]] || "—"}
                              </div>
                              <div className="text-[11px] font-mono text-[#716879]">
                                {p?.phone || "Invalid mobile"}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              {p?.membership ? (
                                <div>
                                  <div className="font-medium text-[#18121F]">{p.membership.plan_name}</div>
                                  <div className="text-[11px] text-[#716879]">
                                    {formatDate(p.membership.start_date)} → {formatDate(p.membership.end_date)}
                                  </div>
                                </div>
                              ) : p ? (
                                <span className="text-[11px] text-[#716879]">Profile-only (no plan)</span>
                              ) : (
                                <span className="text-[11px] text-rose-600">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-[11px]">
                              {p?.membership ? (
                                <div className="space-y-0.5">
                                  <div>
                                    Fee: <strong>{formatCurrency(p.membership.final_amount)}</strong>
                                    {p.membership.discount > 0 && (
                                      <span className="text-[#716879]"> (Disc {formatCurrency(p.membership.discount)})</span>
                                    )}
                                  </div>
                                  <div>
                                    Hist. Paid: <strong className="text-emerald-700">{formatCurrency(p.membership.paid_amount)}</strong> • Due:{" "}
                                    <strong className={p.membership.balance_amount > 0 ? "text-rose-600" : "text-[#18121F]"}>
                                      {formatCurrency(p.membership.balance_amount)}
                                    </strong>
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[#9B93A3]">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {p ? (
                                <MemberStatusBadge
                                  status={p.derivedMemberStatus}
                                  className="text-[10px]"
                                />
                              ) : (
                                <Badge variant="destructive" className="text-[10px]">
                                  Invalid
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-[11px]">
                              {mr.outcome === "ready" ? (
                                <span className="text-emerald-700 font-semibold">Ready</span>
                              ) : mr.outcome === "error" ? (
                                <span className="text-rose-700 font-medium">{mr.errors[0]}</span>
                              ) : (
                                <span className="text-amber-700 font-medium">Duplicate</span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      }

                      if (type === "member_payments") {
                        const pr = row as ValidatedPaymentRow;
                        const p = pr.parsed;
                        return (
                          <TableRow key={pr.rowNumber}>
                            <TableCell className="text-xs font-mono text-[#716879]">#{pr.rowNumber}</TableCell>
                            <TableCell>
                              <div className="text-xs font-semibold text-[#18121F]">
                                {p?.member_name || "Unmatched member"}
                              </div>
                              <div className="text-[11px] font-mono text-[#716879]">
                                {p?.phone || "—"}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              {p ? (
                                <div>
                                  <div className="font-medium text-[#18121F]">{formatDate(p.payment_date)}</div>
                                  <div className="text-[11px] uppercase text-[#716879]">{p.payment_mode}</div>
                                </div>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell className="text-xs">
                              {p ? (
                                <div>
                                  <div className="font-bold text-[#18121F]">{formatCurrency(p.amount)}</div>
                                  <div className="text-[11px] font-mono text-[#716879]">{p.transaction_ref || "Auto ref"}</div>
                                </div>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell>
                              {p ? (
                                <div className="flex flex-col gap-0.5">
                                  <Badge variant="secondary" className="text-[10px] capitalize w-fit">
                                    {p.status}
                                  </Badge>
                                  <span className="text-[10px] text-blue-700 font-medium">Imported Historical</span>
                                </div>
                              ) : (
                                <Badge variant="destructive" className="text-[10px]">Invalid</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-[11px]">
                              {pr.outcome === "ready" ? (
                                <span className="text-emerald-700 font-semibold">Ready</span>
                              ) : pr.outcome === "error" ? (
                                <span className="text-rose-700 font-medium">{pr.errors[0]}</span>
                              ) : (
                                <span className="text-amber-700 font-medium">Duplicate</span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      }

                      const lr = row as ValidatedLeadRow;
                      const p = lr.parsed;
                      return (
                        <TableRow key={lr.rowNumber}>
                          <TableCell className="text-xs font-mono text-[#716879]">#{lr.rowNumber}</TableCell>
                          <TableCell>
                            <div className="text-xs font-semibold text-[#18121F]">
                              {p?.full_name || "—"}
                            </div>
                            <div className="text-[11px] font-mono text-[#716879]">
                              {p?.phone || "Invalid mobile"}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="font-medium text-[#18121F]">
                              {p?.interested_service || "—"}
                            </div>
                            <div className="text-[11px] capitalize text-[#716879]">
                              {p?.source.replace(/_/g, " ") || "—"}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs">
                            {p ? (
                              <div className="space-y-0.5">
                                <Badge variant="secondary" className="text-[10px] capitalize">
                                  {p.status.replace(/_/g, " ")}
                                </Badge>
                                {p.next_followup_date && (
                                  <div className="text-[11px] text-[#716879]">
                                    Follow-up: {formatDate(p.next_followup_date)}
                                  </div>
                                )}
                              </div>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell className="text-[11px] text-[#716879] max-w-[160px] truncate">
                            {p?.notes || "—"}
                          </TableCell>
                          <TableCell className="text-[11px]">
                            {lr.outcome === "ready" ? (
                              <span className="text-emerald-700 font-semibold">Ready</span>
                            ) : lr.outcome === "error" ? (
                              <span className="text-rose-700 font-medium">{lr.errors[0]}</span>
                            ) : (
                              <span className="text-amber-700 font-medium">Duplicate</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EAE5EF]">
                <Button type="button" variant="outline" size="sm" onClick={() => setStep(2)}>
                  <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Edit Mapping
                </Button>
                <Button type="button" size="sm" onClick={() => setStep(4)}>
                  Review Validation & Duplicates <ArrowRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 4: VALIDATE DATA & DUPLICATE HANDLING */}
          {/* ============================================================== */}
          {step === 4 && validation && (
            <div className="space-y-4">
              {/* 5 Summary KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#716879]">
                    Total Rows
                  </div>
                  <div className="text-xl font-bold text-[#18121F] mt-0.5">
                    {validation.summary.totalRows}
                  </div>
                </div>
                <div className="rounded-xl border border-[#EAE5EF] bg-white p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#716879]">
                    Valid Rows
                  </div>
                  <div className="text-xl font-bold text-[#18121F] mt-0.5">
                    {validation.summary.validRows}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-700">
                    Invalid Rows
                  </div>
                  <div className="text-xl font-bold text-rose-700 mt-0.5">
                    {validation.summary.invalidRows}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-800">
                    Duplicates
                  </div>
                  <div className="text-xl font-bold text-amber-800 mt-0.5">
                    {validation.summary.duplicateRows}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 col-span-2 sm:col-span-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-800">
                    Ready to Import
                  </div>
                  <div className="text-xl font-bold text-emerald-700 mt-0.5">
                    {effectiveReadyCount}
                  </div>
                </div>
              </div>

              {/* Duplicate Handling Policy (if existing duplicates found - members & leads only; payments are strictly append-only) */}
              {type !== "member_payments" && validation.summary.duplicateExistingRows > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
                  <div className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-700" />
                    {validation.summary.duplicateExistingRows} Mobile Number(s) Already Exist in Your Business
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <label
                      className={`rounded-lg border p-3 cursor-pointer flex items-start gap-2.5 bg-white ${
                        duplicateMode === "skip"
                          ? "border-[var(--brand-primary,#581C87)] ring-1 ring-[var(--brand-primary,#581C87)]/20"
                          : "border-[#EAE5EF]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="duplicateMode"
                        checked={duplicateMode === "skip"}
                        onChange={() => {
                          setDuplicateMode("skip");
                          setConfirmUpdateExisting(false);
                        }}
                        className="mt-0.5 accent-[#581C87]"
                      />
                      <div>
                        <div className="font-semibold text-[#18121F]">
                          Skip Duplicates (Recommended)
                        </div>
                        <div className="text-[11px] text-[#716879] mt-0.5">
                          Leave existing records completely untouched and include skipped rows in the downloadable report.
                        </div>
                      </div>
                    </label>

                    <label
                      className={`rounded-lg border p-3 cursor-pointer flex items-start gap-2.5 bg-white ${
                        duplicateMode === "update_confirmed"
                          ? "border-amber-500 ring-1 ring-amber-400/40"
                          : "border-[#EAE5EF]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="duplicateMode"
                        checked={duplicateMode === "update_confirmed"}
                        onChange={() => setDuplicateMode("update_confirmed")}
                        className="mt-0.5 accent-[#581C87]"
                      />
                      <div>
                        <div className="font-semibold text-[#18121F]">
                          Update Existing Records (Non-Destructive)
                        </div>
                        <div className="text-[11px] text-[#716879] mt-0.5">
                          {type === "members"
                            ? "Fills only missing profile fields and appends notes. Never overwrites existing memberships, payments, or attendance."
                            : "Fills only missing contact/service fields and appends notes. Never overwrites lead status or existing follow-up history."}
                        </div>
                      </div>
                    </label>
                  </div>

                  {duplicateMode === "update_confirmed" && (
                    <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmUpdateExisting}
                        onChange={(e) => setConfirmUpdateExisting(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#581C87]"
                      />
                      <span>
                        <strong>Explicit Confirmation:</strong> I confirm updating missing fields on{" "}
                        {validation.summary.duplicateExistingRows} existing{" "}
                        {type === "members" ? "member profile(s)" : "lead(s)"} while preserving all
                        prior history.
                      </span>
                    </label>
                  )}
                </div>
              )}

              {/* Filter Tabs & Row-Level Validation Table */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] p-0.5 text-xs">
                  {(
                    [
                      ["all", `All (${validation.summary.totalRows})`],
                      ["ready", `Ready (${validation.summary.readyRows})`],
                      ["duplicates", `Duplicates (${validation.summary.duplicateRows})`],
                      ["errors", `Errors (${validation.summary.invalidRows})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setValidationFilter(key)}
                      className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                        validationFilter === key
                          ? "bg-white text-[#18121F] shadow-xs"
                          : "text-[#716879] hover:text-[#18121F]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {validation.summary.duplicateInFileRows > 0 && (
                  <span className="text-[11px] text-amber-800">
                    {validation.summary.duplicateInFileRows} duplicate row(s) inside the file will be automatically skipped.
                  </span>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#EAE5EF] max-h-64 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-[#FAFAFC]">
                      <TableHead className="text-[11px]">Row</TableHead>
                      <TableHead className="text-[11px]">Record</TableHead>
                      <TableHead className="text-[11px]">Status</TableHead>
                      <TableHead className="text-[11px]">Details / Validation Notes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredValidationRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-6 text-xs text-[#716879]">
                          No rows in this filter category.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredValidationRows.slice(0, 100).map((row) => (
                        <TableRow key={row.rowNumber}>
                          <TableCell className="text-xs font-mono text-[#716879]">#{row.rowNumber}</TableCell>
                          <TableCell className="text-xs">
                            <div className="font-semibold text-[#18121F]">
                              {type === "member_payments"
                                ? (row as ValidatedPaymentRow).parsed?.member_name ||
                                  Object.values(row.rawValues)[0] ||
                                  "—"
                                : (row as ValidatedMemberRow | ValidatedLeadRow).parsed?.full_name ||
                                  Object.values(row.rawValues)[0] ||
                                  "—"}
                            </div>
                            <div className="text-[11px] font-mono text-[#716879]">
                              {row.parsed?.phone || "—"}
                            </div>
                          </TableCell>
                          <TableCell>
                            {row.outcome === "ready" && (
                              <Badge variant="success" className="text-[10px]">
                                Ready
                              </Badge>
                            )}
                            {row.outcome === "error" && (
                              <Badge variant="destructive" className="text-[10px]">
                                Invalid
                              </Badge>
                            )}
                            {row.outcome === "duplicate_in_file" && (
                              <Badge variant="warning" className="text-[10px]">
                                Duplicate in File
                              </Badge>
                            )}
                            {row.outcome === "duplicate_existing" && (
                              <Badge variant="warning" className="text-[10px]">
                                Already Exists
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-[11px]">
                            {row.errors.length > 0 && (
                              <div className="text-rose-700 font-medium">{row.errors.join(" ")}</div>
                            )}
                            {row.outcome === "duplicate_in_file" && (
                              <div className="text-amber-800">
                                Same mobile already appears on Row #{row.duplicateInfo?.firstRowNumber}.
                              </div>
                            )}
                            {row.outcome === "duplicate_existing" && type === "members" && (
                              <div className="text-amber-800">
                                Matches{" "}
                                <strong>
                                  {(row as ValidatedMemberRow).duplicateInfo?.existingMemberName}
                                </strong>{" "}
                                ({(row as ValidatedMemberRow).duplicateInfo?.existingMemberCode})
                                {((row as ValidatedMemberRow).duplicateInfo?.existingMembershipCount || 0) > 0 && (
                                  <span className="ml-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold">
                                    {(row as ValidatedMemberRow).duplicateInfo?.existingMembershipCount} past membership(s)
                                  </span>
                                )}
                              </div>
                            )}
                            {row.outcome === "duplicate_existing" && type === "leads" && (
                              <div className="text-amber-800">
                                Matches existing lead{" "}
                                <strong>
                                  {(row as ValidatedLeadRow).duplicateInfo?.existingLeadName}
                                </strong>{" "}
                                (Stage: {(row as ValidatedLeadRow).duplicateInfo?.existingLeadStatus}).
                              </div>
                            )}
                            {row.warnings.length > 0 && (
                              <div className="text-[#716879] mt-0.5">{row.warnings.join(" ")}</div>
                            )}
                            {row.outcome === "ready" && row.warnings.length === 0 && (
                              <span className="text-emerald-700">Valid and ready to import.</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EAE5EF]">
                <Button type="button" variant="outline" size="sm" onClick={() => setStep(3)}>
                  <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back to Preview
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    effectiveReadyCount === 0 ||
                    (duplicateMode === "update_confirmed" && !confirmUpdateExisting)
                  }
                  onClick={() => setStep(5)}
                >
                  Continue to Confirmation <ArrowRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 5: CONFIRM IMPORT */}
          {/* ============================================================== */}
          {step === 5 && validation && parsed && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-5 space-y-3">
                <div className="text-sm font-bold text-[#18121F]">
                  Ready to Import {entityTitle} from &ldquo;{parsed.fileName}&rdquo;
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-lg bg-white border border-[#EAE5EF] p-3">
                    <div className="text-[#716879]">New {entityTitle}</div>
                    <div className="text-lg font-bold text-emerald-700">
                      {validation.summary.readyRows}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#EAE5EF] p-3">
                    <div className="text-[#716879]">Existing Updates</div>
                    <div className="text-lg font-bold text-blue-700">
                      {duplicateMode === "update_confirmed" && confirmUpdateExisting
                        ? validation.summary.duplicateExistingRows
                        : 0}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#EAE5EF] p-3">
                    <div className="text-[#716879]">Skipped</div>
                    <div className="text-lg font-bold text-amber-700">
                      {validation.summary.duplicateInFileRows +
                        (duplicateMode === "update_confirmed" && confirmUpdateExisting
                          ? 0
                          : validation.summary.duplicateExistingRows)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#EAE5EF] p-3">
                    <div className="text-[#716879]">Invalid (Excluded)</div>
                    <div className="text-lg font-bold text-rose-700">
                      {validation.summary.invalidRows}
                    </div>
                  </div>
                </div>
              </div>

              {type === "members" && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950 flex items-start gap-2.5">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700" />
                  <div className="space-y-1">
                    <div className="font-semibold">Financial & Membership Integrity Guarantee</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-blue-900">
                      <li>
                        Imported <strong>Amount Paid</strong> values are stored as historical
                        opening balances on the membership record and will{" "}
                        <strong>NOT create synthetic MemSubs cash/UPI payment receipts</strong>.
                      </li>
                      <li>
                        Expired and incomplete records will keep their true date-derived or
                        profile-only status (never forced to Active).
                      </li>
                      <li>
                        Existing membership history, payments, attendance, and follow-ups will never
                        be overwritten.
                      </li>
                    </ul>
                  </div>
                </div>
              )}

              {type === "member_payments" && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950 flex items-start gap-2.5">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700" />
                  <div className="space-y-1">
                    <div className="font-semibold">Controlled Historical Payment Migration Safeguards</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-blue-900">
                      <li>
                        All imported payment rows are permanently tagged as{" "}
                        <strong>Imported Historical</strong> (<code>data_source = import</code>) and
                        separated from live MemSubs collections in Collection Reports.
                      </li>
                      <li>
                        Existing confirmed payments are never overwritten or deleted; duplicate rows
                        are automatically skipped.
                      </li>
                    </ul>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-[#EAE5EF]">
                <Button type="button" variant="outline" size="sm" onClick={() => setStep(4)} disabled={busy}>
                  <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back
                </Button>
                <Button type="button" size="sm" disabled={busy} onClick={() => void handleCommitImport()}>
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Importing Batch…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 mr-1.5" /> Confirm &amp; Import Now
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 6: IMPORT RESULTS & DOWNLOAD ERROR REPORT */}
          {/* ============================================================== */}
          {step === 6 && committedJob && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                <h3 className="text-base font-bold text-emerald-950">
                  Import Completed Successfully
                </h3>
                <p className="text-xs text-emerald-800">
                  File <strong>{committedJob.file_name}</strong> processed by{" "}
                  <strong>{committedJob.imported_by_name}</strong>.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl border border-[#EAE5EF] bg-white p-3 text-center">
                  <div className="text-[#716879]">Total Uploaded</div>
                  <div className="text-xl font-bold text-[#18121F] mt-0.5">
                    {committedJob.total_rows}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-center">
                  <div className="text-emerald-800">Imported</div>
                  <div className="text-xl font-bold text-emerald-700 mt-0.5">
                    {committedJob.imported_rows}
                    {committedJob.updated_rows > 0 && (
                      <span className="text-xs font-semibold text-blue-700 ml-1">
                        (+{committedJob.updated_rows} updated)
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-center">
                  <div className="text-amber-800">Skipped</div>
                  <div className="text-xl font-bold text-amber-700 mt-0.5">
                    {committedJob.skipped_rows}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-center">
                  <div className="text-rose-800">Failed</div>
                  <div className="text-xl font-bold text-rose-700 mt-0.5">
                    {committedJob.failed_rows}
                  </div>
                </div>
              </div>

              {(committedJob.error_report?.length || 0) > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-amber-950">
                    <div className="font-semibold">
                      {committedJob.error_report.length} row(s) were skipped or failed validation.
                    </div>
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      Download the error report with exact row numbers and reasons so you can fix
                      and re-upload only those rows.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={`/api/business/imports/${encodeURIComponent(committedJob.id)}/error-report?format=xlsx`}
                      download
                    >
                      <Button type="button" size="sm" variant="outline" className="text-xs gap-1.5 bg-white">
                        <Download className="w-3.5 h-3.5" /> Error Report (.xlsx)
                      </Button>
                    </a>
                    <a
                      href={`/api/business/imports/${encodeURIComponent(committedJob.id)}/error-report?format=csv`}
                      download
                    >
                      <Button type="button" size="sm" variant="outline" className="text-xs gap-1.5 bg-white">
                        <Download className="w-3.5 h-3.5" /> .csv
                      </Button>
                    </a>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-[#EAE5EF]">
                <Button type="button" variant="outline" size="sm" onClick={resetWizard}>
                  Import Another File
                </Button>
                <Button type="button" size="sm" onClick={() => handleClose(false)}>
                  Done
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
