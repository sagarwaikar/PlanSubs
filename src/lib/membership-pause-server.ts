import "server-only";

import fs from "node:fs";
import path from "node:path";

interface LocalMembershipPauseEntry {
  business_id: string;
  member_id: string;
  membership_id: string;
}

const LOCAL_DIR = path.join(process.cwd(), ".waikora-local-data");
const LOCAL_FILE = path.join(LOCAL_DIR, "membership-pauses.json");

function isLocalPauseEntry(entry: unknown): entry is LocalMembershipPauseEntry {
  if (!entry || typeof entry !== "object") return false;
  const record = entry as Record<string, unknown>;
  return (
    typeof record.business_id === "string" &&
    typeof record.member_id === "string" &&
    typeof record.membership_id === "string"
  );
}

function readLocalMembershipPauses(): LocalMembershipPauseEntry[] {
  if (!fs.existsSync(LOCAL_FILE)) return [];
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(LOCAL_FILE, "utf-8"));
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("active" in parsed) ||
      !Array.isArray(parsed.active)
    ) {
      throw new Error("Local membership pause state is malformed.");
    }
    const active = parsed.active as unknown[];
    const validEntries = active.every(isLocalPauseEntry);
    if (!validEntries) throw new Error("Local membership pause state contains invalid entries.");
    return active;
  } catch (error) {
    console.error("Could not read local membership pause state.", error);
    throw new Error("Local membership pause state could not be loaded.");
  }
}

function writeLocalMembershipPauses(entries: LocalMembershipPauseEntry[]) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_FILE, JSON.stringify({ active: entries }, null, 2), "utf-8");
  } catch (error) {
    console.error("Could not persist local membership pause state.", error);
    throw new Error("Local membership pause state could not be saved.");
  }
}

export function isLocalMembershipPaused(businessId: string, memberId: string): boolean {
  return readLocalMembershipPauses().some(
    (entry) => entry.business_id === businessId && entry.member_id === memberId
  );
}

export function startLocalMembershipPause(entry: LocalMembershipPauseEntry): boolean {
  const active = readLocalMembershipPauses();
  if (
    active.some(
      (item) =>
        item.business_id === entry.business_id &&
        item.member_id === entry.member_id
    )
  ) {
    return false;
  }
  writeLocalMembershipPauses([...active, entry]);
  return true;
}

export function endLocalMembershipPause(entry: LocalMembershipPauseEntry): boolean {
  const active = readLocalMembershipPauses();
  const next = active.filter(
    (item) =>
      !(
        item.business_id === entry.business_id &&
        item.member_id === entry.member_id &&
        item.membership_id === entry.membership_id
      )
  );
  if (next.length === active.length) return false;
  writeLocalMembershipPauses(next);
  return true;
}
