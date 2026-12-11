import type { Member } from "@/types";

export function getMemberPhotoSrc(
  member: Pick<Member, "id" | "photo_url" | "photo_storage_path">
): string {
  if (member.photo_storage_path) {
    return `/api/business/members/${encodeURIComponent(member.id)}/photo?version=${encodeURIComponent(
      member.photo_storage_path
    )}`;
  }
  return member.photo_url?.trim() || "";
}

export function readMemberPhotoAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Could not read the selected photo."));
    reader.onerror = () => reject(new Error("Could not read the selected photo."));
    reader.readAsDataURL(file);
  });
}
