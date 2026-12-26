import { describe, expect, it } from "vitest";
import {
  QR_ATTENDANCE_ALLOWED_RADIUS_METRES,
  QR_ATTENDANCE_MAX_ACCURACY_METRES,
  calculateHaversineDistanceMetres,
  verifyQrAttendanceGps,
} from "@/lib/attendance-gps";

const business = { latitude: 12.9716, longitude: 77.5946 };

describe("strict QR attendance GPS verification", () => {
  it("calculates a zero distance at the same coordinates", () => {
    expect(calculateHaversineDistanceMetres(business, business)).toBe(0);
  });

  it("accepts a reading inside the configured radius with sufficient accuracy", () => {
    const result = verifyQrAttendanceGps({
      businessLatitude: business.latitude,
      businessLongitude: business.longitude,
      reading: { ...business, accuracy: QR_ATTENDANCE_MAX_ACCURACY_METRES },
    });
    expect(result.ok).toBe(true);
  });

  it("rejects readings outside the configured radius", () => {
    const result = verifyQrAttendanceGps({
      businessLatitude: business.latitude,
      businessLongitude: business.longitude,
      reading: { latitude: 12.973, longitude: 12.5946, accuracy: 10 },
    });
    expect(result).toEqual({ ok: false, error: "You are outside the business attendance area." });
  });

  it("accepts a reading on the configured boundary", () => {
    const earthRadiusMetres = 6_371_000;
    const longitudeOffset =
      (QR_ATTENDANCE_ALLOWED_RADIUS_METRES / earthRadiusMetres) * (180 / Math.PI) /
      Math.cos((business.latitude * Math.PI) / 180);
    const result = verifyQrAttendanceGps({
      businessLatitude: business.latitude,
      businessLongitude: business.longitude,
      reading: {
        latitude: business.latitude,
        longitude: business.longitude + longitudeOffset,
        accuracy: 1,
      },
    });
    expect(result.ok).toBe(true);
  });

  it("rejects readings with insufficient accuracy", () => {
    const result = verifyQrAttendanceGps({
      businessLatitude: business.latitude,
      businessLongitude: business.longitude,
      reading: { ...business, accuracy: QR_ATTENDANCE_MAX_ACCURACY_METRES + 0.01 },
    });
    expect(result).toEqual({
      ok: false,
      error: "GPS accuracy is insufficient. Please try again outdoors.",
    });
  });

  it("rejects missing business coordinates and invalid member readings", () => {
    expect(
      verifyQrAttendanceGps({
        businessLatitude: null,
        businessLongitude: null,
        reading: { ...business, accuracy: 10 },
      })
    ).toEqual({ ok: false, error: "Business location has not been configured." });
    expect(
      verifyQrAttendanceGps({
        businessLatitude: business.latitude,
        businessLongitude: business.longitude,
        reading: { latitude: Number.NaN, longitude: business.longitude, accuracy: 10 },
      })
    ).toEqual({ ok: false, error: "Unable to retrieve your location. Please try again." });
  });

  it("keeps the allowed-radius threshold centralized", () => {
    expect(QR_ATTENDANCE_ALLOWED_RADIUS_METRES).toBe(100);
    expect(QR_ATTENDANCE_MAX_ACCURACY_METRES).toBe(100);
  });
});
