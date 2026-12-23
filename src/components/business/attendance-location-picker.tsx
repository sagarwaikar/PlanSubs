"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import type { LatLngExpression } from "leaflet";
import { QR_ATTENDANCE_ALLOWED_RADIUS_METRES } from "@/lib/attendance-gps";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface AttendanceLocationValue {
  latitude: number;
  longitude: number;
  address?: string;
  accuracy?: number | null;
}

interface SearchMatch {
  latitude: number;
  longitude: number;
  displayName: string;
}

interface AttendanceLocationPickerProps {
  value: AttendanceLocationValue | null;
  onChange: (value: AttendanceLocationValue) => void;
}

function LocationClickHandler({
  onChange,
}: {
  onChange: (value: AttendanceLocationValue) => void;
}) {
  useMapEvents({
    click(event) {
      onChange({
        latitude: Number(event.latlng.lat.toFixed(6)),
        longitude: Number(event.latlng.lng.toFixed(6)),
        accuracy: null,
      });
    },
  });
  return null;
}

function MapViewportSync({ value }: { value: AttendanceLocationValue | null }) {
  const map = useMap();
  const prevRef = useRef<string>("");

  useEffect(() => {
    if (!value) return;
    if (!Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) return;
    const key = `${value.latitude.toFixed(6)},${value.longitude.toFixed(6)}`;
    if (prevRef.current === key) return;
    prevRef.current = key;
    const targetZoom = Math.max(map.getZoom(), 16);
    map.setView([value.latitude, value.longitude], targetZoom, { animate: true });
  }, [map, value]);

  return null;
}

export function AttendanceLocationPicker({
  value,
  onChange,
}: AttendanceLocationPickerProps) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [matches, setMatches] = useState<SearchMatch[]>([]);

  const hasValidValue =
    value !== null &&
    Number.isFinite(value.latitude) &&
    value.latitude >= -90 &&
    value.latitude <= 90 &&
    Number.isFinite(value.longitude) &&
    value.longitude >= -180 &&
    value.longitude <= 180;

  const center: LatLngExpression = hasValidValue
    ? [value!.latitude, value!.longitude]
    : [20.5937, 78.9629];

  // Inline SVG pin via divIcon avoids broken external marker PNG assets under Next.js bundling
  const pinIcon = useMemo(
    () =>
      L.divIcon({
        className: "",
        html: `<div style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;transform:translate(-50%,-100%);">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="#581C87" stroke="#FFFFFF" stroke-width="2">
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
            <circle cx="12" cy="10" r="3" fill="#FFFFFF"/>
          </svg>
        </div>`,
        iconSize: [28, 28],
        iconAnchor: [0, 0],
      }),
    []
  );

  const searchAddress = async () => {
    const clean = query.trim();
    if (clean.length < 3) {
      setSearchError("Enter at least 3 characters to search for a location.");
      return;
    }
    setSearching(true);
    setSearchError("");
    setMatches([]);
    try {
      const response = await fetch(
        `/api/business/geocode?q=${encodeURIComponent(clean)}`,
        { cache: "no-store" }
      );
      const payload = (await response.json().catch(() => ({}))) as {
        results?: SearchMatch[];
        error?: string;
      };
      if (!response.ok) {
        setSearchError(
          payload.error ||
            "Location search is unavailable. Enter coordinates or place the pin on the map."
        );
        return;
      }
      const results = Array.isArray(payload.results) ? payload.results : [];
      if (results.length === 0) {
        setSearchError("No matching location found. Try a more specific address or place the pin manually.");
        return;
      }
      setMatches(results);
      const first = results[0];
      onChange({
        latitude: Number(first.latitude.toFixed(6)),
        longitude: Number(first.longitude.toFixed(6)),
        address: first.displayName,
        accuracy: null,
      });
    } catch {
      setSearchError("Location search is unavailable. Enter coordinates or place the pin on the map.");
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void searchAddress();
            }
          }}
          placeholder="Search business address, landmark, or area"
          aria-label="Search business address or place"
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => void searchAddress()}
          disabled={searching}
          className="shrink-0"
        >
          {searching ? "Searching…" : "Search Map"}
        </Button>
      </div>

      {searchError && (
        <p role="alert" className="text-xs text-rose-700">
          {searchError}
        </p>
      )}

      {matches.length > 1 && (
        <div className="rounded-lg border border-[#EAE5EF] bg-white p-2 space-y-1 max-h-32 overflow-y-auto">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#716879] px-1">
            Select matching result
          </div>
          {matches.map((m, idx) => (
            <button
              key={`${m.latitude}-${m.longitude}-${idx}`}
              type="button"
              onClick={() =>
                onChange({
                  latitude: Number(m.latitude.toFixed(6)),
                  longitude: Number(m.longitude.toFixed(6)),
                  address: m.displayName,
                  accuracy: null,
                })
              }
              className="block w-full text-left rounded px-2 py-1 text-xs text-[#18121F] hover:bg-[#F3EFF7] truncate"
            >
              {m.displayName}
            </button>
          ))}
        </div>
      )}

      <div className="relative z-0 isolate h-64 overflow-hidden rounded-xl border border-[#EAE5EF]">
        <MapContainer
          center={center}
          zoom={hasValidValue ? 16 : 5}
          scrollWheelZoom
          className="h-full w-full"
        >
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapViewportSync value={hasValidValue ? value : null} />
          <LocationClickHandler onChange={onChange} />
          {hasValidValue && value && (
            <>
              <Circle
                center={[value.latitude, value.longitude]}
                radius={QR_ATTENDANCE_ALLOWED_RADIUS_METRES}
                pathOptions={{
                  color: "#581C87",
                  fillColor: "#9333EA",
                  fillOpacity: 0.14,
                  weight: 1.5,
                }}
              />
              <Marker
                position={[value.latitude, value.longitude]}
                icon={pinIcon}
                draggable
                eventHandlers={{
                  dragend(event) {
                    const marker = event.target as L.Marker;
                    const pos = marker.getLatLng();
                    onChange({
                      latitude: Number(pos.lat.toFixed(6)),
                      longitude: Number(pos.lng.toFixed(6)),
                      accuracy: null,
                    });
                  },
                }}
              />
            </>
          )}
        </MapContainer>
      </div>

      <p className="text-[11px] text-[#716879]">
        Search for your business, click anywhere on the map to place the pin, or drag the pin to your exact entrance. Shaded circle shows the {QR_ATTENDANCE_ALLOWED_RADIUS_METRES} m attendance radius.
      </p>
    </div>
  );
}
