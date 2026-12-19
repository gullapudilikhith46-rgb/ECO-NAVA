import type { GeoPoint } from '../types/econova.ts';

export const BHIMAVARAM_CENTER: GeoPoint = {
  lat: 16.5449,
  lng: 81.5212,
};

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in kilometers between two coordinates using Haversine.
 */
export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);

  const h =
    sinHalfLat * sinHalfLat +
    Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;

  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

export function formatDistance(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '—';
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(1)} km`;
}

export function interpolatePosition(
  origin: GeoPoint,
  destination: GeoPoint,
  progress01: number
): GeoPoint {
  const t = Math.min(1, Math.max(0, progress01));
  return {
    lat: Number((origin.lat + (destination.lat - origin.lat) * t).toFixed(6)),
    lng: Number((origin.lng + (destination.lng - origin.lng) * t).toFixed(6)),
  };
}

export function estimateTravelMinutes(distanceKm: number, avgSpeedKmh = 28): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 1;
  return Math.max(1, Math.round((distanceKm / avgSpeedKmh) * 60));
}
