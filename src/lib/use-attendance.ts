"use client";

import { useCallback, useEffect, useState } from "react";
import type { AttendanceAuditLog, AttendanceStatus, MemberAttendance } from "@/types";

export interface AttendanceTodaySummary {
  present: number;
  late: number;
  absent: number;
  leave: number;
  total: number;
}

export interface UseAttendanceOptions {
  memberId?: string;
  date?: string;
  from?: string;
  to?: string;
  status?: string;
  includeLogs?: boolean;
  enabled?: boolean;
}

export function useAttendance(options: UseAttendanceOptions = {}) {
  const { memberId, date, from, to, status, includeLogs = false, enabled = true } = options;

  const [records, setRecords] = useState<MemberAttendance[]>([]);
  const [auditLogs, setAuditLogs] = useState<AttendanceAuditLog[]>([]);
  const [todayDate, setTodayDate] = useState<string>("");
  const [timezone, setTimezone] = useState<string>("Asia/Kolkata");
  const [todaySummary, setTodaySummary] = useState<AttendanceTodaySummary>({
    present: 0,
    late: 0,
    absent: 0,
    leave: 0,
    total: 0,
  });
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<string>("");

  const buildQueryString = useCallback(() => {
    const qs = new URLSearchParams();
    if (memberId) qs.set("memberId", memberId);
    if (date) qs.set("date", date);
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    if (status && status !== "all") qs.set("status", status);
    if (includeLogs) qs.set("includeLogs", "1");
    return qs.toString();
  }, [memberId, date, from, to, status, includeLogs]);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/business/attendance?${buildQueryString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not load attendance records.");
        return;
      }

      setRecords(Array.isArray(data.records) ? data.records : []);
      setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
      if (data.todayDate) setTodayDate(data.todayDate);
      if (data.timezone) setTimezone(data.timezone);
      if (data.todaySummary) setTodaySummary(data.todaySummary);
    } catch {
      setError("Network error while loading attendance records.");
    } finally {
      setLoading(false);
    }
  }, [enabled, buildQueryString]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const qs = buildQueryString();
    fetch(`/api/business/attendance?${qs}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setError(data.error || "Could not load attendance records.");
          setLoading(false);
          return;
        }
        setError("");
        setRecords(Array.isArray(data.records) ? data.records : []);
        setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
        if (data.todayDate) setTodayDate(data.todayDate);
        if (data.timezone) setTimezone(data.timezone);
        if (data.todaySummary) setTodaySummary(data.todaySummary);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("Network error while loading attendance records.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [enabled, buildQueryString]);

  const checkIn = useCallback(
    async (payload: {
      memberId: string;
      memberName?: string;
      memberCode?: string;
      membershipBusinessId?: string;
      status?: AttendanceStatus;
      attendanceDate?: string;
      notes?: string;
      timezone?: string;
    }): Promise<{
      ok: boolean;
      record?: MemberAttendance;
      duplicate?: boolean;
      existingRecord?: MemberAttendance | null;
      error?: string;
    }> => {
      try {
        const res = await fetch("/api/business/attendance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            memberId: payload.memberId,
            memberName: payload.memberName,
            memberCode: payload.memberCode,
            membershipBusinessId: payload.membershipBusinessId,
            status: payload.status ?? "present",
            attendanceDate: payload.attendanceDate,
            notes: payload.notes,
            timezone: payload.timezone,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            ok: false,
            duplicate: Boolean(data.duplicate),
            existingRecord: data.existingRecord ?? null,
            error: data.error || "Could not record attendance.",
          };
        }
        await refresh();
        return { ok: true, record: data.record };
      } catch {
        return { ok: false, error: "Network error while recording attendance." };
      }
    },
    [refresh]
  );

  const checkOut = useCallback(
    async (attendanceId: string): Promise<{ ok: boolean; record?: MemberAttendance; error?: string }> => {
      try {
        const res = await fetch(`/api/business/attendance/${encodeURIComponent(attendanceId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "check_out" }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || "Could not record check-out." };
        }
        await refresh();
        return { ok: true, record: data.record };
      } catch {
        return { ok: false, error: "Network error while recording check-out." };
      }
    },
    [refresh]
  );

  const correctAttendance = useCallback(
    async (
      attendanceId: string,
      payload: {
        status: AttendanceStatus;
        checkInTime?: string | null;
        checkOutTime?: string | null;
        notes?: string | null;
        correctionReason: string;
      }
    ): Promise<{ ok: boolean; record?: MemberAttendance; error?: string }> => {
      try {
        const res = await fetch(`/api/business/attendance/${encodeURIComponent(attendanceId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "correction",
            ...payload,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || "Could not save attendance correction." };
        }
        await refresh();
        return { ok: true, record: data.record };
      } catch {
        return { ok: false, error: "Network error while correcting attendance." };
      }
    },
    [refresh]
  );

  return {
    records,
    auditLogs,
    todayDate,
    timezone,
    todaySummary,
    loading,
    error,
    refresh,
    checkIn,
    checkOut,
    correctAttendance,
  };
}
