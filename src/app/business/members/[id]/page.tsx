import React, { Suspense } from "react";
import { MemberProfileView } from "@/components/members/member-profile-view";

async function MemberProfileLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MemberProfileView memberId={id} />;
}

export default function MemberDetailPage(
  props: PageProps<"/business/members/[id]">
) {
  return (
    <Suspense
      fallback={
        <div
          className="space-y-4"
          aria-label="Loading member profile"
        >
          <div className="h-32 animate-pulse rounded-2xl bg-white border border-[#EAE5EF]" />
          <div className="h-64 animate-pulse rounded-2xl bg-white border border-[#EAE5EF]" />
        </div>
      }
    >
      <MemberProfileLoader params={props.params} />
    </Suspense>
  );
}
