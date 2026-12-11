import { describe, expect, it } from "vitest";
import {
  DEFAULT_MEMBER_DIRECTORY_SORT,
  sortMembersForDirectory,
  type MemberDirectorySort,
} from "@/lib/member-directory-sorting";
import type { Member } from "@/types";

type TestMember = Pick<Member, "full_name" | "join_date" | "created_at" | "status"> & {
  id: string;
  current_membership?: { end_date: string } | null;
};

const members: TestMember[] = [
  {
    id: "late",
    full_name: "Zoe",
    join_date: "2026-01-01",
    created_at: "2026-01-01T10:00:00Z",
    status: "active",
    current_membership: { end_date: "2026-12-20" },
  },
  {
    id: "soon",
    full_name: "Amy",
    join_date: "2026-03-01",
    created_at: "2026-03-01T10:00:00Z",
    status: "expiring_soon",
    current_membership: { end_date: "2026-12-10" },
  },
  {
    id: "upcoming",
    full_name: "Uma",
    join_date: "2026-06-15",
    created_at: "2026-06-15T10:00:00Z",
    status: "upcoming",
    current_membership: { end_date: "2027-01-01" },
  },
  {
    id: "grace",
    full_name: "Grace",
    join_date: "2026-04-01",
    created_at: "2026-04-01T10:00:00Z",
    status: "grace_period",
    current_membership: { end_date: "2026-12-05" },
  },
  {
    id: "paused",
    full_name: "Pau",
    join_date: "2026-05-01",
    created_at: "2026-05-01T10:00:00Z",
    status: "paused",
    current_membership: { end_date: "2026-12-18" },
  },
  {
    id: "expired",
    full_name: "Eve",
    join_date: "2026-06-01",
    created_at: "2026-06-01T10:00:00Z",
    status: "expired",
    current_membership: { end_date: "2026-12-19" },
  },
  {
    id: "no-expiry",
    full_name: "No Plan",
    join_date: "2026-07-01",
    created_at: "2026-07-01T10:00:00Z",
    status: "inactive",
  },
];

describe("sortMembersForDirectory", () => {
  it("defaults to nearest valid expiry and keeps grace, paused, expired, and missing dates after upcoming memberships", () => {
    expect(DEFAULT_MEMBER_DIRECTORY_SORT).toBe("expiry_nearest");
    const sorted = sortMembersForDirectory(members, DEFAULT_MEMBER_DIRECTORY_SORT, "2026-12-09");

    expect(sorted.map((member) => member.id)).toEqual([
      "soon",
      "late",
      "upcoming",
      "grace",
      "paused",
      "expired",
      "no-expiry",
    ]);
  });

  it.each([
    ["expiry_latest", ["upcoming", "late", "expired", "paused", "soon", "grace", "no-expiry"]],
    ["name_asc", ["soon", "expired", "grace", "no-expiry", "paused", "upcoming", "late"]],
    ["name_desc", ["late", "upcoming", "paused", "no-expiry", "grace", "expired", "soon"]],
    ["recently_added", ["no-expiry", "upcoming", "expired", "paused", "grace", "soon", "late"]],
    ["oldest_added", ["late", "soon", "grace", "paused", "expired", "upcoming", "no-expiry"]],
  ] satisfies Array<[Exclude<MemberDirectorySort, "expiry_nearest">, string[]]>)(
    "supports %s sorting",
    (sort, expectedIds) => {
      expect(sortMembersForDirectory(members, sort, "2026-12-09").map((member) => member.id)).toEqual(
        expectedIds
      );
    }
  );
});
