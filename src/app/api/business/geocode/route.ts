import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson } from "@/lib/security";

interface GeocodeItem {
  latitude: number;
  longitude: number;
  displayName: string;
}

const geocodeCache = new Map<string, { items: GeocodeItem[]; expiresAt: number }>();
const lastBusinessRequestAt = new Map<string, number>();
let lastUpstreamRequestAt = 0;

const CACHE_TTL_MS = 15 * 60 * 1000;
const MIN_BUSINESS_INTERVAL_MS = 1000;
const MIN_UPSTREAM_INTERVAL_MS = 1100;

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;

  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const rawQuery = request.nextUrl.searchParams.get("q") || "";
  const query = rawQuery.trim().replace(/\s+/g, " ").slice(0, 200);
  if (query.length < 3) {
    return noStoreJson(
      { error: "Enter at least 3 characters to search for an address or place." },
      { status: 400 }
    );
  }

  const cacheKey = query.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return noStoreJson({ ok: true, results: cached.items, cached: true });
  }

  const now = Date.now();
  const lastForBiz = lastBusinessRequestAt.get(businessId) || 0;
  if (now - lastForBiz < MIN_BUSINESS_INTERVAL_MS) {
    return noStoreJson(
      { error: "Please wait a second before searching again." },
      { status: 429 }
    );
  }
  lastBusinessRequestAt.set(businessId, now);

  // Respect OpenStreetMap Nominatim usage limit (max 1 req/sec globally)
  const waitMs = Math.max(0, MIN_UPSTREAM_INTERVAL_MS - (Date.now() - lastUpstreamRequestAt));
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastUpstreamRequestAt = Date.now();

  try {
    const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`;
    const response = await fetch(nominatimUrl, {
      headers: {
        Accept: "application/json",
        "User-Agent": "MemSubs-Attendance-Locator/1.0 (https://memsubs.plansubs.com)",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      return noStoreJson(
        { error: "Location search is temporarily unavailable. Enter coordinates or place the pin on the map." },
        { status: 502 }
      );
    }

    const rawResults = (await response.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
    }>;

    const results: GeocodeItem[] = (Array.isArray(rawResults) ? rawResults : [])
      .map((item) => ({
        latitude: Number(item.lat),
        longitude: Number(item.lon),
        displayName: String(item.display_name || "").trim(),
      }))
      .filter(
        (item) =>
          Number.isFinite(item.latitude) &&
          item.latitude >= -90 &&
          item.latitude <= 90 &&
          Number.isFinite(item.longitude) &&
          item.longitude >= -180 &&
          item.longitude <= 180 &&
          item.displayName.length > 0
      );

    if (geocodeCache.size > 200) {
      const oldestKey = geocodeCache.keys().next().value;
      if (oldestKey) geocodeCache.delete(oldestKey);
    }
    geocodeCache.set(cacheKey, { items: results, expiresAt: Date.now() + CACHE_TTL_MS });

    return noStoreJson({ ok: true, results });
  } catch {
    return noStoreJson(
      { error: "Location search is unavailable. Enter coordinates or place the pin on the map." },
      { status: 502 }
    );
  }
}
