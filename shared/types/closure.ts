export type ClosureRequestStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "export_window"
  | "scheduled_deletion"
  | "completed"
  | "cancelled";

export interface BusinessClosureRequestRecord {
  id: string;
  businessId: string;
  businessName: string;
  status: ClosureRequestStatus;
  reason: string;
  requestedByName: string;
  exportWindowEndsAt: string | null;
  scheduledDeletionAt: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
}
