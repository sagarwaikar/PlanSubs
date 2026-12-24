import { Suspense, cache } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getAuthContext } from "@/lib/supabase/auth";
import {
  buildCanonicalPublicUrl,
  buildPublicWebsiteMediaUrl,
  RESERVED_PUBLIC_USERNAMES,
} from "@/lib/public-website";
import { resolvePublicPageByUsername } from "@/lib/public-website-server";
import { PublicBusinessWebsite } from "@/components/public/public-business-website";

export const instant = false;

const getCachedResolution = cache(async (username: string) => {
  return resolvePublicPageByUsername(username);
});

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ preview?: string }>;
}): Promise<Metadata> {
  await connection();
  const { username } = await params;
  const { preview } = await searchParams;
  const clean = username.trim().toLowerCase();
  if (RESERVED_PUBLIC_USERNAMES.has(clean)) {
    return { title: "Page Not Found", robots: { index: false, follow: false } };
  }

  const res = await getCachedResolution(clean);
  if (res.kind !== "found") {
    return { title: "Page Not Found", robots: { index: false, follow: false } };
  }

  const data = res.data;
  const isPublishedWebsite =
    data.is_active && data.public_website_enabled && data.public_website_published;

  // Never expose unpublished or disabled business details in page metadata to unauthenticated visitors
  if (!isPublishedWebsite) {
    if (preview === "1") {
      const authCtx = await getAuthContext({ includeCapacity: false }).catch(() => null);
      const canPreview =
        authCtx?.role === "super_admin" ||
        (authCtx?.role === "business_admin" && authCtx.businessId === data.id);
      if (canPreview) {
        return {
          title: `Preview: ${data.business_name}`,
          robots: { index: false, follow: false },
        };
      }
    }
    return {
      title: "Page Not Found",
      robots: { index: false, follow: false },
    };
  }

  const canonical = buildCanonicalPublicUrl({
    publicUsername: data.public_username,
  });
  const description =
    data.tagline ||
    data.about.slice(0, 160) ||
    `Learn more about ${data.business_name} and send an enquiry.`;
  const ogImage = data.config.cover_image_filename
    ? buildPublicWebsiteMediaUrl(data.id, data.config.cover_image_filename)
    : data.logo_url && data.logo_url.startsWith("http")
      ? data.logo_url
      : undefined;

  return {
    title: `${data.business_name}${data.tagline ? ` — ${data.tagline}` : ""}`,
    description,
    alternates: { canonical },
    robots: { index: true, follow: true },
    openGraph: {
      type: "website",
      title: data.business_name,
      description,
      url: canonical,
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
    },
  };
}

async function PublicUsernameContent({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  await connection();
  const { username } = await params;
  const { preview } = await searchParams;
  const clean = username.trim().toLowerCase();

  if (RESERVED_PUBLIC_USERNAMES.has(clean)) {
    notFound();
  }

  const res = await getCachedResolution(clean);
  if (res.kind === "redirect") {
    permanentRedirect(`/${res.redirectToUsername}`);
  }
  if (res.kind !== "found") {
    notFound();
  }

  const data = res.data;

  // Authorized preview for unpublished websites (Super Admin or owning Business Admin only)
  let canPreview = false;
  if (preview === "1") {
    const authCtx = await getAuthContext({ includeCapacity: false }).catch(() => null);
    canPreview =
      authCtx?.role === "super_admin" ||
      (authCtx?.role === "business_admin" && authCtx.businessId === data.id);
  }

  // Strict 2-flag permission matrix: BOTH Super Admin (enabled) AND Business Admin (published) required
  const isPubliclyAccessible =
    data.is_active && data.public_website_enabled && data.public_website_published;

  if (!isPubliclyAccessible && !canPreview) {
    notFound();
  }

  return <PublicBusinessWebsite data={data} isPreview={canPreview} />;
}

export default function PublicUsernamePage(props: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ preview?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#FAFAFC] px-4 py-12 flex items-center justify-center">
          <div className="h-64 w-full max-w-2xl rounded-2xl border border-[#EAE5EF] bg-white animate-pulse" />
        </main>
      }
    >
      <PublicUsernameContent params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
