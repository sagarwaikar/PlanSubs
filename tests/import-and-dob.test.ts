import { describe, it, expect } from "vitest";
import {
  DOB_FUTURE_ERROR,
  isFutureDateOfBirth,
  validateDateOfBirth,
} from "@/lib/member-validation";
import {
  sanitizeSpreadsheetCell,
  validateMemberRows,
} from "@/lib/import-engine";

describe("Date of Birth Validation (Frontend & Backend Shared Guard)", () => {
  const todayIso = "2026-12-06";

  it("accepts empty/optional DOB, valid past DOB, and today's DOB", () => {
    expect(validateDateOfBirth("", { todayIso })).toEqual({ ok: true, value: undefined });
    expect(validateDateOfBirth("1994-04-30", { todayIso })).toEqual({
      ok: true,
      value: "1994-04-30",
    });
    expect(validateDateOfBirth(todayIso, { todayIso })).toEqual({
      ok: true,
      value: todayIso,
    });
  });

  it("rejects tomorrow and far-future DOBs with exact required message", () => {
    const tomorrow = validateDateOfBirth("2026-12-07", { todayIso });
    expect(tomorrow).toEqual({ ok: false, error: DOB_FUTURE_ERROR });

    const farFuture = validateDateOfBirth("2099-01-01", { todayIso });
    expect(farFuture).toEqual({ ok: false, error: DOB_FUTURE_ERROR });
    expect(DOB_FUTURE_ERROR).toBe("Date of birth cannot be in the future.");
  });

  it("flags existing legacy future DOB records without mutating them", () => {
    expect(isFutureDateOfBirth("2099-05-01", { todayIso })).toBe(true);
    expect(isFutureDateOfBirth("1994-04-30", { todayIso })).toBe(false);
    expect(isFutureDateOfBirth(null, { todayIso })).toBe(false);
  });
});

describe("Spreadsheet Formula Injection & Import Validation", () => {
  it("neutralizes direct, whitespace-prefixed, pipe, and newline formula triggers", () => {
    expect(sanitizeSpreadsheetCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeSpreadsheetCell("+1+1")).toBe("'+1+1");
    expect(sanitizeSpreadsheetCell("-2+3")).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell("@SUM(A1:A5)")).toBe("'@SUM(A1:A5)");
    expect(sanitizeSpreadsheetCell("  =HYPERLINK(\"http://evil.com\")")).toBe(
      "'  =HYPERLINK(\"http://evil.com\")"
    );
    expect(sanitizeSpreadsheetCell("\n=1+1")).toBe("'\n=1+1");
    expect(sanitizeSpreadsheetCell("|calc")).toBe("'|calc");
    expect(sanitizeSpreadsheetCell("Aarav Sharma")).toBe("Aarav Sharma");
  });

  it("rejects future DOB rows during Excel/CSV member import validation", () => {
    const { results } = validateMemberRows({
      rows: [
        {
          "Full Name": "Valid Member",
          "Mobile Number": "9811111111",
          "Date of Birth": "1995-05-10",
        },
        {
          "Full Name": "Future DOB Member",
          "Mobile Number": "9822222222",
          "Date of Birth": "2099-05-15",
        },
      ],
      columnMapping: {
        "Full Name": "full_name",
        "Mobile Number": "phone",
        "Date of Birth": "date_of_birth",
      },
      existingMembers: [],
      plans: [],
      todayIso: "2026-12-06",
    });

    expect(results[0].outcome).toBe("ready");
    expect(results[0].errors).toHaveLength(0);
    expect(results[1].outcome).toBe("error");
    expect(results[1].errors.some((e) => e.includes(DOB_FUTURE_ERROR))).toBe(true);
  });
});
