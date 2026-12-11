import { describe, expect, it } from "vitest";
import { getMemberPhotoSrc } from "@/lib/member-photo";

describe("Member photo source compatibility", () => {
  it("continues to display legacy HTTPS and data URL photos", () => {
    expect(
      getMemberPhotoSrc({
        id: "member-1",
        photo_url: "https://cdn.example.com/member.jpg",
        photo_storage_path: undefined,
      })
    ).toBe("https://cdn.example.com/member.jpg");

    expect(
      getMemberPhotoSrc({
        id: "member-2",
        photo_url: "data:image/png;base64,abc",
        photo_storage_path: undefined,
      })
    ).toBe("data:image/png;base64,abc");
  });

  it("uses the authenticated photo endpoint for managed photos", () => {
    expect(
      getMemberPhotoSrc({
        id: "member/3",
        photo_url: "https://legacy.example.com/member.jpg",
        photo_storage_path: "business-1/member/3/photo.webp",
      })
    ).toBe(
      "/api/business/members/member%2F3/photo?version=business-1%2Fmember%2F3%2Fphoto.webp"
    );
  });
});
