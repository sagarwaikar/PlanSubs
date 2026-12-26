"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  UserCheck,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  LogOut,
  ChevronDown,
  ChevronUp,
  X,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AttendanceStatusBadge, MemberAvatar } from "@/components/members/member-status-badge";
import {
  formatAttendanceDateLabel,
  formatAttendanceTime,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";
import { getMemberPhotoSrc } from "@/lib/member-photo";
import type { AttendanceStatus, Member, MemberAttendance } from "@/types";

interface QuickAttendanceBarProps {
  members: Member[];
  todayRecords: MemberAttendance[];
  todayDate: string;
  businessTimezone: string;
  loading: boolean;
  onCheckIn: (payload: {
    memberId: string;
    memberName?: string;
    memberCode?: string;
    membershipBusinessId?: string;
    status?: AttendanceStatus;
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
  onLogLocalActivity?: (member: Member, action: string, description: string) => void;
  embedded?: boolean;
}

export function QuickAttendanceBar({
  members,
  todayRecords,
  todayDate,
  businessTimezone,
  loading,
  onCheckIn,
  onCheckOut,
  onLogLocalActivity,
  embedded = false,
}: QuickAttendanceBarProps) {
  const effectiveToday = todayDate || getBusinessLocalDateString(new Date(), businessTimezone);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const [expanded, setExpanded] = useState(true);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState<string>("");
  const [status, setStatus] = useState<AttendanceStatus>("present");
  const [notes, setNotes] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkOutBusyId, setCheckOutBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "warning" | "error";
    message: string;
    existingRecord?: MemberAttendance | null;
  } | null>(null);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const todayRecordByMember = useMemo(() => {
    const map = new Map<string, MemberAttendance>();
    for (const r of todayRecords) {
      map.set(r.member_id, r);
    }
    return map;
  }, [todayRecords]);

  const matchingMembers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members.slice(0, 8);
    return members
      .filter(
        (m) =>
          m.full_name.toLowerCase().includes(q) ||
          m.phone.toLowerCase().includes(q) ||
          m.member_code.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [members, query]);

  const selectedMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId) || null,
    [members, selectedMemberId]
  );

  const selectedMemberTodayRecord = selectedMember
    ? todayRecordByMember.get(selectedMember.id) || null
    : null;

  async function handleConfirmCheckIn() {
    if (!selectedMember) return;
    setSubmitting(true);
    setFeedback(null);

    const res = await onCheckIn({
      memberId: selectedMember.id,
      memberName: selectedMember.full_name,
      memberCode: selectedMember.member_code,
      membershipBusinessId:
        selectedMember.current_membership?.business_id || selectedMember.business_id,
      status,
      notes: notes.trim() || undefined,
      timezone: businessTimezone,
    });

    setSubmitting(false);
    setConfirmOpen(false);

    if (res.ok && res.record) {
      setFeedback({
        type: "success",
        message: `${selectedMember.full_name} (${selectedMember.member_code}) checked in as ${res.record.status.toUpperCase()} at ${formatAttendanceTime(
          res.record.check_in_time,
          businessTimezone
        )}.`,
      });
      onLogLocalActivity?.(
        selectedMember,
        res.record.status === "present" || res.record.status === "late"
          ? "Attendance Check-In"
          : "Attendance Marked",
        `${selectedMember.full_name} (${selectedMember.member_code}) marked ${res.record.status} for ${res.record.attendance_date}`
      );
      setQuery("");
      setSelectedMemberId("");
      setNotes("");
      setStatus("present");
    } else if (res.duplicate) {
      setFeedback({
        type: "warning",
        message: res.error || "Member already checked in today.",
        existingRecord: res.existingRecord,
      });
    } else {
      setFeedback({
        type: "error",
        message: res.error || "Could not record attendance.",
      });
    }
  }

  async function handleCheckOut(rec: MemberAttendance) {
    setCheckOutBusyId(rec.id);
    const res = await onCheckOut(rec.id);
    setCheckOutBusyId(null);
    if (res.ok && res.record) {
      setFeedback({
        type: "success",
        message: `Check-out recorded for ${rec.member_name || "member"} at ${formatAttendanceTime(
          res.record.check_out_time,
          businessTimezone
        )}.`,
      });
    } else {
      setFeedback({
        type: "error",
        message: res.error || "Could not record check-out.",
      });
    }
  }

  const isBodyVisible = embedded || expanded;

  const bodyAndModal = (
    <>
      {isBodyVisible && (
        <div
          className={
            embedded
              ? "pt-4 border-t border-[#EAE5EF] space-y-3"
              : "px-4 pb-4 pt-1 border-t border-[#EAE5EF] space-y-3"
          }
        >
          {embedded && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#18121F]">Quick Check-In</span>
            </div>
          )}
          {feedback && (
            <div
              role="status"
              className={`rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                feedback.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : feedback.type === "warning"
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : "border-rose-200 bg-rose-50 text-rose-900"
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {feedback.type === "success" ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-[11px] font-semibold underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Single Sleek Horizontal Command Row */}
          <div
            className={`grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12 lg:items-center ${
              embedded
                ? "rounded-xl border border-[#EAE5EF] bg-[#FAFAFC]/90 p-3"
                : "pt-1"
            }`}
          >
            {/* 1. Member Combobox with Floating Popover Dropdown */}
            <div className="relative min-w-0 sm:col-span-2 lg:col-span-5" ref={dropdownRef}>
              {selectedMember ? (
                <div className="h-10 rounded-lg border border-[#C4B5D4] bg-[#FAF7FC] px-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <MemberAvatar
                      fullName={selectedMember.full_name}
                      photoUrl={getMemberPhotoSrc(selectedMember)}
                      size="sm"
                    />
                    <div className="min-w-0 flex items-center gap-1.5 text-xs">
                      <span className="font-semibold text-[#18121F] truncate">
                        {selectedMember.full_name}
                      </span>
                      <span className="font-mono text-[11px] text-[#716879] shrink-0">
                        ({selectedMember.member_code})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMemberId("");
                      setQuery("");
                      setDropdownOpen(true);
                    }}
                    className="p-1 rounded-md text-[#716879] hover:text-[#18121F] hover:bg-white cursor-pointer"
                    title="Clear selected member"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#716879]" />
                  <Input
                    value={query}
                    onFocus={() => setDropdownOpen(true)}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setDropdownOpen(true);
                      setFeedback(null);
                    }}
                    placeholder="Select member by name, mobile, or ID..."
                    aria-label="Search member for quick attendance check-in"
                    className="pl-9 h-10 text-xs border-[#EAE5EF] bg-white focus:border-[#A855F7]"
                  />
                </div>
              )}

              {dropdownOpen && !selectedMember && (
                <div className="absolute left-0 right-0 top-11 z-30 max-h-60 overflow-y-auto rounded-xl border border-[#EAE5EF] bg-white shadow-lg divide-y divide-[#EAE5EF]">
                  {matchingMembers.length === 0 ? (
                    <div className="p-3 text-xs text-[#716879] text-center">
                      No matching members found.
                    </div>
                  ) : (
                    matchingMembers.map((m) => {
                      const existingToday = todayRecordByMember.get(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setSelectedMemberId(m.id);
                            setDropdownOpen(false);
                            setFeedback(null);
                          }}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-[#FAF7FC] transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <MemberAvatar
                              fullName={m.full_name}
                              photoUrl={getMemberPhotoSrc(m)}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-[#18121F] truncate">
                                {m.full_name}
                              </div>
                              <div className="text-[11px] text-[#716879] truncate">
                                {m.member_code} • {m.phone}
                              </div>
                            </div>
                          </div>
                          {existingToday ? (
                            <AttendanceStatusBadge
                              status={existingToday.status}
                              className="text-[10px] shrink-0"
                            />
                          ) : (
                            <span className="text-[11px] font-semibold text-[#581C87] shrink-0">
                              Select
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* 2. Status Select */}
            <div className="min-w-0 lg:col-span-2">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AttendanceStatus)}
                aria-label="Check-in status"
                className="h-10 w-full min-w-0 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs font-medium text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
              >
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="absent">Absent</option>
                <option value="leave">Leave</option>
              </select>
            </div>

            {/* 3. Optional Note */}
            <div className="min-w-0 lg:col-span-3">
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Note (optional)..."
                aria-label="Optional attendance note"
                className="h-10 min-w-0 text-xs border-[#EAE5EF] bg-white"
              />
            </div>

            {/* 4. Confirm Action */}
            <div className="sm:col-span-2 lg:col-span-2">
              <Button
                type="button"
                disabled={!selectedMember || selectedMember.status === "paused" || submitting}
                onClick={() => setConfirmOpen(true)}
                className="w-full h-10 text-xs font-semibold gap-1.5"
                title={
                  selectedMember?.status === "paused"
                    ? "Resume the membership before recording attendance."
                    : undefined
                }
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {selectedMember ? `Check In` : "Check In"}
                </span>
              </Button>
              {selectedMember?.status === "paused" && (
                <p className="mt-1 text-[11px] text-amber-800">
                  This membership is paused. Resume it before recording attendance.
                </p>
              )}
            </div>
          </div>

          {/* Compact Inline Today's Check-Ins Strip */}
          {(loading || todayRecords.length > 0) && (
            <div className="pt-2.5 border-t border-[#EAE5EF] flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#716879] inline-flex items-center gap-1 mr-1">
                <Clock className="w-3 h-3 text-[#9333EA]" />
                Checked in today:
              </span>

              {loading ? (
                <div className="h-7 w-40 rounded-full bg-[#F3EFF7] animate-pulse" />
              ) : (
                todayRecords.slice(0, 8).map((rec) => {
                  const matched = members.find((m) => m.id === rec.member_id);
                  const displayName = rec.member_name || matched?.full_name || "Member";
                  return (
                    <div
                      key={rec.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE5EF] bg-[#FAFAFC] pl-2.5 pr-1.5 py-1 text-[11px]"
                    >
                      <Link
                        href={`/business/members/${rec.member_id}?tab=attendance`}
                        className="font-semibold text-[#18121F] hover:text-[#581C87]"
                      >
                        {displayName}
                      </Link>
                      <span className="text-[#716879]">
                        {formatAttendanceTime(rec.check_in_time, businessTimezone)}
                      </span>
                      <AttendanceStatusBadge status={rec.status} className="text-[9px] px-1.5 py-0" />
                      {(rec.status === "present" || rec.status === "late") &&
                        !rec.check_out_time && (
                          <button
                            type="button"
                            disabled={checkOutBusyId === rec.id}
                            onClick={() => handleCheckOut(rec)}
                            title="Record Check-Out"
                            aria-label={`Record check-out for ${displayName}`}
                            className="p-1 rounded-full text-[#716879] hover:text-[#581C87] hover:bg-[#F3EFF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A855F7]/40 cursor-pointer transition-colors"
                          >
                            <LogOut className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Confirm Attendance Dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogHeader>
          <DialogTitle>Confirm Manual Attendance</DialogTitle>
          <DialogDescription>
            Verify member details before saving today&apos;s attendance record.
          </DialogDescription>
        </DialogHeader>

        {selectedMember && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-[#FAF7FC] border border-[#EAE5EF] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#716879]">Member</span>
                <span className="font-semibold text-[#18121F]">
                  {selectedMember.full_name} ({selectedMember.member_code})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#716879]">Date</span>
                <span className="font-semibold text-[#18121F]">
                  {formatAttendanceDateLabel(effectiveToday)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[#716879]">Status</span>
                <AttendanceStatusBadge status={status} />
              </div>
              {notes.trim() && (
                <div className="flex justify-between">
                  <span className="text-[#716879]">Note</span>
                  <span className="font-medium text-[#18121F]">{notes.trim()}</span>
                </div>
              )}
            </div>

            {selectedMemberTodayRecord && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                This member already has an attendance entry today (
                <strong className="capitalize">{selectedMemberTodayRecord.status}</strong>).
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={submitting}
                onClick={handleConfirmCheckIn}
                className="bg-[#581C87] hover:bg-[#3B0764] text-white"
              >
                {submitting ? "Recording…" : "Confirm Check-In"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>
    </>
  );

  if (embedded) {
    return bodyAndModal;
  }

  return (
    <Card className="border-[#EAE5EF] bg-white shadow-2xs">
      {/* Compact Header Strip */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            style={{
              backgroundColor: "var(--brand-soft, #F3EFF7)",
              color: "var(--brand-primary, #581C87)",
            }}
            className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0"
          >
            <UserCheck className="w-4 h-4" />
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <h2 className="text-sm font-semibold text-[#18121F]">Quick Attendance Check-In</h2>
            <span className="text-xs text-[#716879]">
              {formatAttendanceDateLabel(effectiveToday)}
            </span>
            <Badge
              variant="secondary"
              className="text-[10px] bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1]"
            >
              {todayRecords.length} today
            </Badge>
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setExpanded((prev) => !prev)}
          className="h-8 px-2.5 text-xs gap-1 text-[#581C87] hover:bg-[#F3EFF7]"
        >
          {expanded ? (
            <>
              Collapse <ChevronUp className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              Quick Check-In <ChevronDown className="w-3.5 h-3.5" />
            </>
          )}
        </Button>
      </div>

      {bodyAndModal}
    </Card>
  );
}
