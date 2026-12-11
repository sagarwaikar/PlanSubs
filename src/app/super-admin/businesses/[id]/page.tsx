import React, { Suspense } from "react";
import { BusinessDetailsView } from "@/components/super-admin/business-details-view";

async function BusinessDetailsLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BusinessDetailsView businessId={id} />;
}

export default function SuperAdminBusinessDetailPage(
  props: PageProps<"/super-admin/businesses/[id]">
) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4" aria-label="Loading business details">
          <div className="h-36 animate-pulse rounded-2xl bg-white border border-[#EAE5EF]" />
          <div className="h-72 animate-pulse rounded-2xl bg-white border border-[#EAE5EF]" />
        </div>
      }
    >
      <BusinessDetailsLoader params={props.params} />
    </Suspense>
  );
}
