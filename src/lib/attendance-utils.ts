import type { AttendanceStatus, MemberAttendance } from "@/types";

function neutralizeFormulaCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/^[\s]*[=+\-@|\t\r\n]/.test(str) && str.trim().length > 0) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvField(value: unknown): string {
  const safe = neutralizeFormulaCell(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export const DEFAULT_BUSINESS_TIMEZONE = "Asia/Kolkata";

export const COMMON_TIMEZONES = [
  { value: "Asia/Kolkata", label: "India Standard Time (Asia/Kolkata, UTC+5:30)" },
  { value: "Asia/Dubai", label: "Gulf Standard Time (Asia/Dubai, UTC+4:00)" },
  { value: "Asia/Singapore", label: "Singapore Time (Asia/Singapore, UTC+8:00)" },
  { value: "Europe/London", label: "London (Europe/London)" },
  { value: "America/New_York", label: "Eastern Time (America/New_York)" },
  { value: "UTC", label: "UTC" },
] as const;

export function getSafeTimezone(tz?: string | null): string {
  if (!tz || typeof tz !== "string" || !tz.trim()) return DEFAULT_BUSINESS_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
    return tz.trim();
  } catch {
    return DEFAULT_BUSINESS_TIMEZONE;
  }
}

/**
 * Returns YYYY-MM-DD in the business's configured IANA timezone (defaults to Asia/Kolkata).
 */
export function getBusinessLocalDateString(
  date: Date = new Date(),
  timeZone?: string | null
): string {
  const tz = getSafeTimezone(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function formatAttendanceTime(
  isoString: string | null | undefined,
  timeZone?: string | null
): string {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  const tz = getSafeTimezone(timeZone);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatAttendanceDateTime(
  isoString: string | null | undefined,
  timeZone?: string | null
): string {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  const tz = getSafeTimezone(timeZone);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatAttendanceDateLabel(dateStr: string): string {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export type AttendanceDatePreset = "today" | "week" | "month" | "all" | "custom";

export function getDateRangeForPreset(
  preset: AttendanceDatePreset,
  timeZone?: string | null,
  customFrom?: string,
  customTo?: string
): { from?: string; to?: string; label: string } {
  const todayStr = getBusinessLocalDateString(new Date(), timeZone);
  const [y, m, d] = todayStr.split("-").map(Number);
  const todayUtc = new Date(Date.UTC(y, m - 1, d));

  if (preset === "today") {
    return { from: todayStr, to: todayStr, label: `Today (${formatAttendanceDateLabel(todayStr)})` };
  }

  if (preset === "week") {
    // Monday-based week start
    const dayOfWeek = todayUtc.getUTCDay(); // 0=Sun..6=Sat
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const weekStart = new Date(todayUtc);
    weekStart.setUTCDate(todayUtc.getUTCDate() - diffToMonday);
    const from = weekStart.toISOString().slice(0, 10);
    return { from, to: todayStr, label: "This Week" };
  }

  if (preset === "month") {
    const from = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
    return { from, to: todayStr, label: "This Month" };
  }

  if (preset === "custom") {
    return {
      from: customFrom || undefined,
      to: customTo || undefined,
      label:
        customFrom && customTo
          ? `${customFrom} to ${customTo}`
          : customFrom
            ? `From ${customFrom}`
            : customTo
              ? `Up to ${customTo}`
              : "Custom Range",
    };
  }

  return { from: undefined, to: undefined, label: "All Recorded Dates" };
}

export interface AttendanceSummaryMetrics {
  present: number;
  late: number;
  absent: number;
  leave: number;
  totalRecorded: number;
  attendedDays: number;
  /**
   * Calculated strictly from actual recorded days in the selected reporting period:
   * (Present + Late) / Total Recorded Days * 100.
   * Returns null when totalRecorded === 0 so no fabricated percentage is shown.
   */
  attendancePercentage: number | null;
}

export function calculateAttendanceSummary(records: MemberAttendance[]): AttendanceSummaryMetrics {
  let present = 0;
  let late = 0;
  let absent = 0;
  let leave = 0;

  for (const rec of records) {
    if (rec.status === "present") present++;
    else if (rec.status === "late") late++;
    else if (rec.status === "absent") absent++;
    else if (rec.status === "leave") leave++;
  }

  const totalRecorded = present + late + absent + leave;
  const attendedDays = present + late;
  const attendancePercentage =
    totalRecorded > 0 ? Math.round((attendedDays / totalRecorded) * 1000) / 10 : null;

  return {
    present,
    late,
    absent,
    leave,
    totalRecorded,
    attendedDays,
    attendancePercentage,
  };
}

export function getAttendanceStatusLabel(status: AttendanceStatus): string {
  switch (status) {
    case "present":
      return "Present";
    case "late":
      return "Late";
    case "absent":
      return "Absent";
    case "leave":
      return "Leave";
  }
}

export function exportAttendanceToCSV(params: {
  records: MemberAttendance[];
  memberName: string;
  memberCode: string;
  timeZone?: string | null;
  periodLabel: string;
}) {
  const { records, memberName, memberCode, timeZone, periodLabel } = params;
  const headers = [
    "Member ID",
    "Member Name",
    "Date",
    "Check-in Time",
    "Check-out Time",
    "Status",
    "Recorded By",
    "Notes",
    "Source",
  ];
  const csvLines = [
    headers.map(escapeCsvField).join(","),
    ...records.map((rec) =>
      [
        memberCode,
        memberName,
        rec.attendance_date,
        formatAttendanceTime(rec.check_in_time, timeZone),
        formatAttendanceTime(rec.check_out_time, timeZone),
        getAttendanceStatusLabel(rec.status),
        rec.recorded_by_name,
        rec.notes || "",
        rec.source === "qr" ? "QR" : "Manual",
      ]
        .map(escapeCsvField)
        .join(",")
    ),
  ];

  const csv = "\uFEFF" + csvLines.join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeCode = memberCode.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safePeriod = periodLabel.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
  a.href = url;
  a.download = `${safeCode}_Attendance_${safePeriod}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Generates an Excel-compatible SpreadsheetML (.xls) file client-side with zero heavy libraries.
 */
export function exportAttendanceToExcel(params: {
  records: MemberAttendance[];
  memberName: string;
  memberCode: string;
  timeZone?: string | null;
  periodLabel: string;
}) {
  const { records, memberName, memberCode, timeZone, periodLabel } = params;
  const escapeXml = (val: string) =>
    neutralizeFormulaCell(val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const headers = [
    "Member ID",
    "Member Name",
    "Date",
    "Check-in Time",
    "Check-out Time",
    "Status",
    "Recorded By",
    "Notes",
  ];

  const dataRows = records.map((rec) => [
    memberCode,
    memberName,
    rec.attendance_date,
    formatAttendanceTime(rec.check_in_time, timeZone),
    formatAttendanceTime(rec.check_out_time, timeZone),
    getAttendanceStatusLabel(rec.status),
    rec.recorded_by_name,
    rec.notes || "",
  ]);

  const toRowXml = (cells: string[], isHeader = false) =>
    `<Row>${cells
      .map(
        (cell) =>
          `<Cell${isHeader ? ' ss:StyleID="header"' : ""}><Data ss:Type="String">${escapeXml(
            cell
          )}</Data></Cell>`
      )
      .join("")}</Row>`;

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#581C87" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Attendance">
  <Table>
   ${toRowXml(headers, true)}
   ${dataRows.map((row) => toRowXml(row)).join("\n   ")}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeCode = memberCode.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safePeriod = periodLabel.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
  a.href = url;
  a.download = `${safeCode}_Attendance_${safePeriod}.xls`;
  a.click();
  URL.revokeObjectURL(url);
}
