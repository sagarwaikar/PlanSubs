"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  LogOut,
  AlertCircle,
  Download,
  FileSpreadsheet,
  Edit3,
  History,
  Calendar,
  UserCheck,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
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
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { AttendanceStatusBadge } from "@/components/members/member-status-badge";
import {
  calculateAttendanceSummary,
  formatAttendanceDateLabel,
  formatAttendanceDateTime,
  formatAttendanceTime,
  getBusinessLocalDateString,
  getDateRangeForPreset,
  type AttendanceDatePreset,
} from "@/lib/attendance-utils";
import { triggerBlobDownload } from "@/components/exports/export-dialog";
import type { AttendanceAuditLog, AttendanceStatus, Member, MemberAttendance } from "@/types";

interface MemberAttendanceTabProps {
  member: Member;
  businessTimezone: string;
  manualAttendanceEnabled?: boolean;
  records: MemberAttendance[];
  auditLogs: AttendanceAuditLog[];
  todayDate: string;
  loading: boolean;
  error: string;
  onCheckIn: (payload: {
    memberId: string;
    memberName?: string;
    memberCode?: string;
    membershipBusinessId?: string;
    status?: AttendanceStatus;
    attendanceDate?: string;
    notes?: string;
    timezone?: string;
  }) => Promise<{
    ok: boolean;
    record?: MemberAttendance;
    duplicate?: boolean;
    existingRecord?: MemberAttendance | null;
    error?: string;
  }>;
  onCheckOut: (attendanceId: string) => Promise<{
    ok: boolean;
    record?: MemberAttendance;
    error?: string;
  }>;
  onCorrect: (
    attendanceId: string,
    payload: {
      status: AttendanceStatus;
      checkInTime?: string | null;
      checkOutTime?: string | null;
      notes?: string | null;
      correctionReason: string;
    }
  ) => Promise<{ ok: boolean; record?: MemberAttendance; error?: string }>;
  onLogLocalActivity?: (action: string, description: string) => void;
}

function toLocalDateTimeInput(isoString: string | null | undefined): string {
  if (!isoString) return "";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function MemberAttendanceTab({
  member,
  businessTimezone,
  manualAttendanceEnabled = true,
  records,
  auditLogs,
  todayDate,
  loading,
  error,
  onCheckIn,
  onCheckOut,
  onCorrect,
  onLogLocalActivity,
}: MemberAttendanceTabProps) {
  const effectiveToday = todayDate || getBusinessLocalDateString(new Date(), businessTimezone);

  // Check-in / manual entry form state
  const [selectedStatus, setSelectedStatus] = useState<AttendanceStatus>("present");
  const [selectedDate, setSelectedDate] = useState<string>(effectiveToday);
  const [checkInNotes, setCheckInNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "warning" | "error";
    message: string;
    existingRecord?: MemberAttendance | null;
  } | null>(null);

  // Filter state
  const [datePreset, setDatePreset] = useState<AttendanceDatePreset>("month");
  const [customFrom, setCustomFrom] = useState<string>("");
  const [customTo, setCustomTo] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // Correction modal state
  const [correctModalRecord, setCorrectModalRecord] = useState<MemberAttendance | null>(null);
  const [correctionForm, setCorrectionForm] = useState<{
    status: AttendanceStatus;
    checkInInput: string;
    checkOutInput: string;
    notes: string;
    reason: string;
  }>({
    status: "present",
    checkInInput: "",
    checkOutInput: "",
    notes: "",
    reason: "",
  });
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [checkOutBusyId, setCheckOutBusyId] = useState<string | null>(null);

  const todayRecord = useMemo(
    () => records.find((r) => r.attendance_date === effectiveToday) || null,
    [records, effectiveToday]
  );

  const selectedDateRecord = useMemo(
    () => records.find((r) => r.attendance_date === selectedDate) || null,
    [records, selectedDate]
  );

  const activeRange = useMemo(
    () => getDateRangeForPreset(datePreset, businessTimezone, customFrom, customTo),
    [datePreset, businessTimezone, customFrom, customTo]
  );

  // Period-filtered records (used for summary & percentage calculation)
  const periodRecords = useMemo(() => {
    return records.filter((r) => {
      if (activeRange.from && r.attendance_date < activeRange.from) return false;
      if (activeRange.to && r.attendance_date > activeRange.to) return false;
      return true;
    });
  }, [records, activeRange]);

  // Table-filtered records (period + status)
  const filteredRecords = useMemo(() => {
    return periodRecords.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      return true;
    });
  }, [periodRecords, statusFilter]);

  const summary = useMemo(() => calculateAttendanceSummary(periodRecords), [periodRecords]);

  async function handleRecordAttendance(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    const res = await onCheckIn({
      memberId: member.id,
      memberName: member.full_name,
      memberCode: member.member_code,
      membershipBusinessId: member.current_membership?.business_id || member.business_id,
      status: selectedStatus,
      attendanceDate: selectedDate || effectiveToday,
      notes: checkInNotes.trim() || undefined,
      timezone: businessTimezone,
    });

    setSubmitting(false);

    if (res.ok && res.record) {
      const verb =
        res.record.status === "present" || res.record.status === "late"
          ? `Checked in (${res.record.status.toUpperCase()}) at ${formatAttendanceTime(
              res.record.check_in_time,
              businessTimezone
            )}`
          : `Marked ${res.record.status.toUpperCase()} for ${formatAttendanceDateLabel(
              res.record.attendance_date
            )}`;
      setFeedback({
        type: "success",
        message: `${member.full_name} — ${verb}.`,
      });
      setCheckInNotes("");
      onLogLocalActivity?.(
        res.record.status === "present" || res.record.status === "late"
          ? "Attendance Check-In"
          : "Attendance Marked",
        `${member.full_name} (${member.member_code}) marked ${res.record.status} for ${res.record.attendance_date}`
      );
    } else if (res.duplicate) {
      setFeedback({
        type: "warning",
        message: res.error || "Attendance is already recorded for this date.",
        existingRecord: res.existingRecord,
      });
    } else {
      setFeedback({
        type: "error",
        message: res.error || "Unable to record attendance.",
      });
    }
  }

  async function handleQuickCheckOut(rec: MemberAttendance) {
    setCheckOutBusyId(rec.id);
    setFeedback(null);
    const res = await onCheckOut(rec.id);
    setCheckOutBusyId(null);

    if (res.ok && res.record) {
      setFeedback({
        type: "success",
        message: `Check-out recorded at ${formatAttendanceTime(
          res.record.check_out_time,
          businessTimezone
        )} for ${formatAttendanceDateLabel(res.record.attendance_date)}.`,
      });
      onLogLocalActivity?.(
        "Attendance Check-Out",
        `Recorded check-out for ${member.full_name} on ${res.record.attendance_date}`
      );
    } else {
      setFeedback({
        type: "error",
        message: res.error || "Could not record check-out.",
      });
    }
  }

  function openCorrectionModal(rec: MemberAttendance) {
    setCorrectModalRecord(rec);
    setCorrectionError("");
    setCorrectionForm({
      status: rec.status,
      checkInInput: toLocalDateTimeInput(rec.check_in_time),
      checkOutInput: toLocalDateTimeInput(rec.check_out_time),
      notes: rec.notes || "",
      reason: "",
    });
  }

  async function handleSubmitCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!correctModalRecord) return;
    if (!correctionForm.reason.trim()) {
      setCorrectionError("Please enter a brief reason for this authorized correction.");
      return;
    }

    setCorrectionBusy(true);
    setCorrectionError("");

    const isPresentOrLate = correctionForm.status === "present" || correctionForm.status === "late";
    const checkInIso =
      isPresentOrLate && correctionForm.checkInInput
        ? new Date(correctionForm.checkInInput).toISOString()
        : isPresentOrLate
          ? correctModalRecord.check_in_time || new Date().toISOString()
          : null;
    const checkOutIso =
      isPresentOrLate && correctionForm.checkOutInput
        ? new Date(correctionForm.checkOutInput).toISOString()
        : null;

    const res = await onCorrect(correctModalRecord.id, {
      status: correctionForm.status,
      checkInTime: checkInIso,
      checkOutTime: checkOutIso,
      notes: correctionForm.notes.trim() || null,
      correctionReason: correctionForm.reason.trim(),
    });

    setCorrectionBusy(false);

    if (!res.ok) {
      setCorrectionError(res.error || "Could not save correction.");
      return;
    }

    setFeedback({
      type: "success",
      message: `Attendance record for ${formatAttendanceDateLabel(
        correctModalRecord.attendance_date
      )} updated and logged.`,
    });
    onLogLocalActivity?.(
      "Attendance Corrected",
      `Corrected ${member.full_name} (${correctModalRecord.attendance_date}) to ${correctionForm.status}. Reason: ${correctionForm.reason.trim()}`
    );
    setCorrectModalRecord(null);
  }

  return (
    <div className="space-y-6">
      {/* 1. Manual Check-In / Today's Status Card */}
      <Card className="border-[#EAE5EF] bg-white">
        <CardHeader className="p-5 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#581C87]" />
              Manual Check-In & Attendance Entry
            </CardTitle>
            <CardDescription className="text-xs text-[#716879]">
              Business date: <strong className="text-[#18121F]">{formatAttendanceDateLabel(effectiveToday)}</strong> • Timezone: {businessTimezone}
            </CardDescription>
          </div>
          {todayRecord && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#716879]">Today:</span>
              <AttendanceStatusBadge status={todayRecord.status} />
            </div>
          )}
        </CardHeader>

        <CardContent className="p-5 pt-2 space-y-4">
          {member.status === "expired" && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                This member&apos;s membership is currently <strong>Expired</strong>. Historical attendance remains preserved; you can still record manual attendance if permitted by your desk policy.
              </span>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-xs space-y-1.5 ${
                feedback.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : feedback.type === "warning"
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : "border-rose-200 bg-rose-50 text-rose-900"
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {feedback.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
              {feedback.existingRecord && (
                <div className="pl-6 text-[11px] flex flex-wrap items-center gap-3 text-amber-800">
                  <span>Status: <strong className="capitalize">{feedback.existingRecord.status}</strong></span>
                  <span>Check-in: <strong>{formatAttendanceTime(feedback.existingRecord.check_in_time, businessTimezone)}</strong></span>
                  <span>Check-out: <strong>{formatAttendanceTime(feedback.existingRecord.check_out_time, businessTimezone)}</strong></span>
                  <span>Recorded by: <strong>{feedback.existingRecord.recorded_by_name}</strong></span>
                </div>
              )}
            </div>
          )}

          {/* Existing Record Banner when selectedDate already has attendance */}
          {selectedDateRecord ? (
            <div className="rounded-xl border border-[#E4D8F3] bg-[#FAF7FC] p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[#581C87]">
                    Already recorded for {formatAttendanceDateLabel(selectedDateRecord.attendance_date)}
                  </span>
                  <AttendanceStatusBadge status={selectedDateRecord.status} />
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#716879]">
                  <span>
                    Check-in:{" "}
                    <strong className="text-[#18121F]">
                      {formatAttendanceTime(selectedDateRecord.check_in_time, businessTimezone)}
                    </strong>
                  </span>
                  <span>
                    Check-out:{" "}
                    <strong className="text-[#18121F]">
                      {formatAttendanceTime(selectedDateRecord.check_out_time, businessTimezone)}
                    </strong>
                  </span>
                  <span>
                    Recorded by:{" "}
                    <strong className="text-[#18121F]">{selectedDateRecord.recorded_by_name}</strong>
                  </span>
                </div>
                {selectedDateRecord.notes && (
                  <p className="text-xs text-[#716879]">Note: {selectedDateRecord.notes}</p>
                )}
              </div>

              {manualAttendanceEnabled && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(selectedDateRecord.status === "present" || selectedDateRecord.status === "late") &&
                    !selectedDateRecord.check_out_time && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={checkOutBusyId === selectedDateRecord.id}
                        onClick={() => handleQuickCheckOut(selectedDateRecord)}
                        className="text-xs gap-1.5 border-[#D8C9EC] text-[#581C87] hover:bg-[#F3EFF7]"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        {checkOutBusyId === selectedDateRecord.id ? "Saving…" : "Record Check-Out"}
                      </Button>
                    )}

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openCorrectionModal(selectedDateRecord)}
                    className="text-xs gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Correct Record
                  </Button>

                  {selectedDate !== effectiveToday && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelectedDate(effectiveToday)}
                      className="text-xs"
                    >
                      Back to Today
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : null}

          {/* Manual Check-In Form */}
          {manualAttendanceEnabled ? (
            <form onSubmit={handleRecordAttendance} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3 space-y-1">
                <label className="text-xs font-semibold text-[#18121F] block">
                  Attendance Date
                </label>
                <Input
                  type="date"
                  value={selectedDate}
                  max={effectiveToday}
                  onChange={(e) => {
                    setSelectedDate(e.target.value);
                    setFeedback(null);
                  }}
                  className="h-10 text-xs border-[#EAE5EF]"
                />
              </div>

              <div className="md:col-span-3 space-y-1">
                <label className="text-xs font-semibold text-[#18121F] block">
                  Status
                </label>
                <select
                  value={selectedStatus}
                  onChange={(e) => setSelectedStatus(e.target.value as AttendanceStatus)}
                  className="w-full h-10 rounded-lg border border-[#EAE5EF] bg-white px-3 text-xs text-[#18121F] font-medium"
                >
                  <option value="present">Present (Default Check-In)</option>
                  <option value="late">Late (Check-In)</option>
                  <option value="absent">Absent (Manual Entry)</option>
                  <option value="leave">Leave (Manual Entry)</option>
                </select>
              </div>

              <div className="md:col-span-4 space-y-1">
                <label className="text-xs font-semibold text-[#18121F] block">
                  Notes (Optional)
                </label>
                <Input
                  value={checkInNotes}
                  onChange={(e) => setCheckInNotes(e.target.value)}
                  placeholder="e.g. Morning batch, medical leave..."
                  className="h-10 text-xs border-[#EAE5EF]"
                />
              </div>

              <div className="md:col-span-2">
                <Button
                  type="submit"
                  disabled={submitting || member.status === "paused"}
                  className="w-full h-10 text-xs font-semibold gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting
                    ? "Saving…"
                    : selectedStatus === "present" || selectedStatus === "late"
                      ? "Check In"
                      : `Mark ${selectedStatus === "absent" ? "Absent" : "Leave"}`}
                </Button>
              </div>
            </form>
          ) : (
            <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3 text-xs text-[#716879]">
              Manual attendance entry is currently disabled by WAIKORA Super Admin. QR check-ins and existing attendance history remain visible below.
            </div>
          )}

          {member.status === "paused" && (
            <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              This membership is paused. Resume it before recording attendance.
            </div>
          )}

          <p className="text-[11px] text-[#716879] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#9333EA] shrink-0" />
            Duplicate entries on the same business date are automatically prevented. Unrecorded members are never auto-marked Absent.
          </p>
        </CardContent>
      </Card>

      {/* 2. Attendance Summary Metrics (Strictly based on actual recorded days in selected period) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#18121F]">
            Attendance Summary — <span className="text-[#581C87]">{activeRange.label}</span>
          </h3>
          <span className="text-[11px] text-[#716879]">
            Calculated strictly from {summary.totalRecorded} recorded day{summary.totalRecorded === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <Card className="border-[#EAE5EF]">
            <CardContent className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#716879]">
                Present
              </span>
              <div className="mt-1 text-2xl font-bold text-emerald-700">{summary.present}</div>
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF]">
            <CardContent className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#716879]">
                Late
              </span>
              <div className="mt-1 text-2xl font-bold text-amber-700">{summary.late}</div>
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF]">
            <CardContent className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#716879]">
                Absent
              </span>
              <div className="mt-1 text-2xl font-bold text-rose-700">{summary.absent}</div>
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF]">
            <CardContent className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#716879]">
                Leave
              </span>
              <div className="mt-1 text-2xl font-bold text-blue-700">{summary.leave}</div>
            </CardContent>
          </Card>

          <Card className="border-[#E4D8F3] bg-[#FAF7FC] col-span-2 sm:col-span-1">
            <CardContent className="p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#581C87]">
                Attendance %
              </span>
              <div className="mt-1 text-2xl font-bold text-[#581C87]">
                {summary.attendancePercentage !== null ? `${summary.attendancePercentage}%` : "—"}
              </div>
              <div className="text-[11px] text-[#716879] mt-0.5">
                {summary.totalRecorded > 0
                  ? `${summary.attendedDays} attended / ${summary.totalRecorded} recorded`
                  : "No records in period"}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* 3. Filters & Export + Attendance History Table */}
      <Card className="border-[#EAE5EF]">
        <CardHeader className="p-5 pb-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle className="text-base font-bold text-[#18121F]">
                Attendance History
              </CardTitle>
              <CardDescription className="text-xs text-[#716879]">
                Complete manual attendance log for {member.full_name} ({member.member_code}).
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={filteredRecords.length === 0}
                onClick={async () => {
                  const res = await fetch("/api/business/exports/generate", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      module: "attendance",
                      format: "csv",
                      memberId: member.id,
                      dateFrom: activeRange.from || undefined,
                      dateTo: activeRange.to || undefined,
                    }),
                  });
                  if (!res.ok) return;
                  const blob = await res.blob();
                  const fname =
                    res.headers.get("X-Export-File-Name") ||
                    `${member.member_code}_Attendance.csv`;
                  triggerBlobDownload(blob, fname);
                }}
                className="text-xs gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </Button>

              <Button
                size="sm"
                variant="outline"
                disabled={filteredRecords.length === 0}
                onClick={async () => {
                  const res = await fetch("/api/business/exports/generate", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      module: "attendance",
                      format: "xlsx",
                      memberId: member.id,
                      dateFrom: activeRange.from || undefined,
                      dateTo: activeRange.to || undefined,
                    }),
                  });
                  if (!res.ok) return;
                  const blob = await res.blob();
                  const fname =
                    res.headers.get("X-Export-File-Name") ||
                    `${member.member_code}_Attendance.xlsx`;
                  triggerBlobDownload(blob, fname);
                }}
                className="text-xs gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#581C87]" /> Export Excel (.xlsx)
              </Button>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <div className="inline-flex flex-wrap items-center rounded-lg bg-[#F3EFF7] p-1 gap-0.5">
              {(
                [
                  ["today", "Today"],
                  ["week", "This Week"],
                  ["month", "This Month"],
                  ["all", "All Time"],
                  ["custom", "Custom Range"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDatePreset(key)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                    datePreset === key
                      ? "bg-white text-[#581C87] shadow-2xs font-semibold"
                      : "text-[#716879] hover:text-[#18121F]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {datePreset === "custom" && (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-9 w-36 text-xs"
                  aria-label="From date"
                />
                <span className="text-xs text-[#716879]">to</span>
                <Input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-9 w-36 text-xs"
                  aria-label="To date"
                />
              </div>
            )}

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
            >
              <option value="all">All Statuses</option>
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="absent">Absent</option>
              <option value="leave">Leave</option>
            </select>
          </div>
        </CardHeader>

        <CardContent className="p-5 pt-2">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-2 py-6">
              <div className="h-10 rounded-lg bg-[#F3EFF7]/70 animate-pulse" />
              <div className="h-10 rounded-lg bg-[#F3EFF7]/50 animate-pulse" />
              <div className="h-10 rounded-lg bg-[#F3EFF7]/30 animate-pulse" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Check-in Time</TableHead>
                  <TableHead>Check-out Time</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Recorded By</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecords.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center text-[#716879]">
                      <div className="flex flex-col items-center justify-center gap-1">
                        <Calendar className="w-7 h-7 text-[#C4B5D4] mb-1" />
                        <p className="text-sm font-medium text-[#18121F]">
                          No attendance records found
                        </p>
                        <p className="text-xs text-[#716879]">
                          Use the Check In button above or adjust your date/status filters.
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRecords.map((rec) => (
                    <TableRow key={rec.id}>
                      <TableCell>
                        <div className="font-medium text-[#18121F] text-xs">
                          {formatAttendanceDateLabel(rec.attendance_date)}
                        </div>
                        {rec.notes && (
                          <div className="text-[11px] text-[#716879] mt-0.5 max-w-xs truncate">
                            {rec.notes}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs font-medium text-[#18121F]">
                        {formatAttendanceTime(rec.check_in_time, businessTimezone)}
                      </TableCell>
                      <TableCell className="text-xs text-[#716879]">
                        {formatAttendanceTime(rec.check_out_time, businessTimezone)}
                      </TableCell>
                      <TableCell>
                        <AttendanceStatusBadge status={rec.status} />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-medium text-[#18121F]">
                            {rec.recorded_by_name}
                          </span>
                          <Badge
                            variant={rec.source === "qr" ? "default" : "secondary"}
                            className={`text-[9px] uppercase px-1.5 py-0 ${
                              rec.source === "qr" ? "bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1]" : ""
                            }`}
                          >
                            {rec.source === "qr" ? "QR" : "Manual"}
                          </Badge>
                        </div>
                        {rec.updated_by_name && (
                          <div className="text-[10px] text-[#716879]">
                            Updated by {rec.updated_by_name}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {manualAttendanceEnabled ? (
                          <div className="flex items-center justify-end gap-1.5">
                            {(rec.status === "present" || rec.status === "late") &&
                              !rec.check_out_time && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={checkOutBusyId === rec.id}
                                  onClick={() => handleQuickCheckOut(rec)}
                                  className="h-7 px-2.5 text-[11px] gap-1 text-[#581C87]"
                                >
                                  <LogOut className="w-3 h-3" />
                                  Check Out
                                </Button>
                              )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openCorrectionModal(rec)}
                              className="h-7 px-2 text-[11px] gap-1 text-[#716879] hover:text-[#581C87]"
                            >
                              <Edit3 className="w-3 h-3" /> Correct
                            </Button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#716879]">Read-only</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* 4. Attendance Activity & Correction Audit History */}
      <Card className="border-[#EAE5EF]">
        <CardHeader className="p-5 pb-3">
          <CardTitle className="text-sm font-bold text-[#18121F] flex items-center gap-2">
            <History className="w-4 h-4 text-[#9333EA]" />
            Attendance Activity History
          </CardTitle>
          <CardDescription className="text-xs text-[#716879]">
            Immutable audit log of check-ins, check-outs, and authorized manual corrections.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-5 pt-2">
          {auditLogs.length === 0 ? (
            <p className="text-xs text-[#716879] py-4 text-center">
              No attendance activity logged yet.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="text-[10px] capitalize">
                        {log.action.replace(/_/g, " ")}
                      </Badge>
                      <span className="font-semibold text-[#18121F]">
                        {log.previous_status
                          ? `${log.previous_status.toUpperCase()} → ${log.new_status.toUpperCase()}`
                          : log.new_status.toUpperCase()}
                      </span>
                      <span className="text-[#716879]">by {log.performed_by_name}</span>
                    </div>
                    {log.reason && (
                      <p className="text-[11px] text-[#716879]">Note/Reason: {log.reason}</p>
                    )}
                  </div>
                  <span className="text-[11px] text-[#716879] flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3" />
                    {formatAttendanceDateTime(log.created_at, businessTimezone)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Authorized Manual Correction Dialog */}
      <Dialog
        open={!!correctModalRecord}
        onOpenChange={(open) => !open && setCorrectModalRecord(null)}
      >
        <DialogHeader>
          <DialogTitle>Correct Attendance Record</DialogTitle>
          <DialogDescription>
            {member.full_name} ({member.member_code}) •{" "}
            {correctModalRecord
              ? formatAttendanceDateLabel(correctModalRecord.attendance_date)
              : ""}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmitCorrection} className="space-y-4">
          {correctionError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {correctionError}
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Attendance Status *</label>
            <select
              value={correctionForm.status}
              onChange={(e) =>
                setCorrectionForm({
                  ...correctionForm,
                  status: e.target.value as AttendanceStatus,
                })
              }
              className="w-full h-10 rounded-lg border border-[#EAE5EF] bg-white px-3 text-xs text-[#18121F]"
            >
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="absent">Absent</option>
              <option value="leave">Leave</option>
            </select>
          </div>

          {(correctionForm.status === "present" || correctionForm.status === "late") && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Check-in Time</label>
                <Input
                  type="datetime-local"
                  value={correctionForm.checkInInput}
                  onChange={(e) =>
                    setCorrectionForm({ ...correctionForm, checkInInput: e.target.value })
                  }
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">
                  Check-out Time (Optional)
                </label>
                <Input
                  type="datetime-local"
                  value={correctionForm.checkOutInput}
                  onChange={(e) =>
                    setCorrectionForm({ ...correctionForm, checkOutInput: e.target.value })
                  }
                  className="text-xs"
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Notes</label>
            <Input
              value={correctionForm.notes}
              onChange={(e) => setCorrectionForm({ ...correctionForm, notes: e.target.value })}
              placeholder="Optional attendance note"
              className="text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">
              Reason for Correction *
            </label>
            <Input
              required
              value={correctionForm.reason}
              onChange={(e) => setCorrectionForm({ ...correctionForm, reason: e.target.value })}
              placeholder="e.g. Marked Late instead of Present by mistake"
              className="text-xs"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCorrectModalRecord(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={correctionBusy}>
              {correctionBusy ? "Saving Correction…" : "Save Correction"}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
