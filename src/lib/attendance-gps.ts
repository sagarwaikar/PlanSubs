export const QR_ATTENDANCE_ALLOWED_RADIUS_METRES = 100;
export const QR_ATTENDANCE_MAX_ACCURACY_METRES = 100;

export interface GpsReading {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export function isValidGpsReading(reading: GpsReading): boolean {
  return (
    Number.isFinite(reading.latitude) &&
    reading.latitude >= -90 &&
    reading.latitude <= 90 &&
    Number.isFinite(reading.longitude) &&
    reading.longitude >= -180 &&
    reading.longitude <= 180 &&
    Number.isFinite(reading.accuracy) &&
    reading.accuracy >= 0
  );
}

export function calculateHaversineDistanceMetres(
  first: Pick<GpsReading, "latitude" | "longitude">,
  second: Pick<GpsReading, "latitude" | "longitude">
): number {
  const earthRadiusMetres = 6_371_000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(second.latitude - first.latitude);
  const longitudeDelta = toRadians(second.longitude - first.longitude);
  const firstLatitude = toRadians(first.latitude);
  const secondLatitude = toRadians(second.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLatitude) * Math.cos(secondLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * earthRadiusMetres * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function verifyQrAttendanceGps(params: {
  reading: GpsReading;
  businessLatitude: number | null | undefined;
  businessLongitude: number | null | undefined;
}): { ok: true; distanceMetres: number } | { ok: false; error: string } {
  if (
    !Number.isFinite(params.businessLatitude) ||
    !Number.isFinite(params.businessLongitude) ||
    params.businessLatitude! < -90 ||
    params.businessLatitude! > 90 ||
    params.businessLongitude! < -180 ||
    params.businessLongitude! > 180
  ) {
    return { ok: false, error: "Business location has not been configured." };
  }
  if (!isValidGpsReading(params.reading)) {
    return { ok: false, error: "Unable to retrieve your location. Please try again." };
  }
  if (params.reading.accuracy > QR_ATTENDANCE_MAX_ACCURACY_METRES) {
    return {
      ok: false,
      error: "GPS accuracy is insufficient. Please try again outdoors.",
    };
  }

  const distanceMetres = calculateHaversineDistanceMetres(
    params.reading,
    { latitude: params.businessLatitude!, longitude: params.businessLongitude! }
  );
  if (distanceMetres > QR_ATTENDANCE_ALLOWED_RADIUS_METRES) {
    return { ok: false, error: "You are outside the business attendance area." };
  }
  return { ok: true, distanceMetres };
}
