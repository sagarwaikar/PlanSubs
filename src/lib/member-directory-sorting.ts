import type { Member, Membership } from "@/types";

export type MemberDirectorySort =
  | "expiry_nearest"
  | "expiry_latest"
  | "name_asc"
  | "name_desc"
  | "recently_added"
  | "oldest_added";

export const DEFAULT_MEMBER_DIRECTORY_SORT: MemberDirectorySort = "expiry_nearest";

const NEAREST_EXPIRY_GROUP = {
  upcoming: 0,
  gracePeriod: 1,
  paused: 2,
  pastDue: 3,
  inactive: 4,
  noExpiry: 5,
} as const;

type SortableMember = Pick<Member, "full_name" | "join_date" | "created_at" | "status"> & {
  current_membership?: Pick<Membership, "end_date"> | null;
};

function expiryDate(member: SortableMember) {
  const date = member.current_membership?.end_date?.trim();
  return date || "";
}

function nearestExpiryGroup(member: SortableMember, today: string) {
  const date = expiryDate(member);
  if (!date) return NEAREST_EXPIRY_GROUP.noExpiry;

  switch (member.status) {
    case "grace_period":
      return NEAREST_EXPIRY_GROUP.gracePeriod;
    case "paused":
      return NEAREST_EXPIRY_GROUP.paused;
    case "expired":
      return NEAREST_EXPIRY_GROUP.pastDue;
    case "inactive":
      return NEAREST_EXPIRY_GROUP.inactive;
  }

  return date < today ? NEAREST_EXPIRY_GROUP.pastDue : NEAREST_EXPIRY_GROUP.upcoming;
}

function compareByName(a: SortableMember, b: SortableMember) {
  return a.full_name.localeCompare(b.full_name);
}

export function sortMembersForDirectory<T extends SortableMember>(
  members: readonly T[],
  sort: MemberDirectorySort,
  today: string
): T[] {
  return [...members].sort((a, b) => {
    if (sort === "name_asc") return compareByName(a, b);
    if (sort === "name_desc") return compareByName(b, a);

    if (sort === "recently_added" || sort === "oldest_added") {
      const direction = sort === "recently_added" ? -1 : 1;
      const aCreated = a.created_at || a.join_date;
      const bCreated = b.created_at || b.join_date;
      return aCreated.localeCompare(bCreated) * direction || compareByName(a, b);
    }

    const aExpiry = expiryDate(a);
    const bExpiry = expiryDate(b);
    if (!aExpiry || !bExpiry) {
      if (!aExpiry && !bExpiry) return compareByName(a, b);
      return aExpiry ? -1 : 1;
    }

    if (sort === "expiry_latest") {
      return bExpiry.localeCompare(aExpiry) || compareByName(a, b);
    }

    const groupDifference = nearestExpiryGroup(a, today) - nearestExpiryGroup(b, today);
    if (groupDifference !== 0) return groupDifference;

    const direction = nearestExpiryGroup(a, today) === 0 ? 1 : -1;
    return aExpiry.localeCompare(bExpiry) * direction || compareByName(a, b);
  });
}
