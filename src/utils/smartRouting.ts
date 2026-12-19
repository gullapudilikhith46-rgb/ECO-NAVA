import type {
  BiogasFacility,
  FoodListing,
  GeoPoint,
  ReceiverOrg,
  TrackingItem,
  WasteType,
} from '../types/econova.ts';
import {
  BHIMAVARAM_CENTER,
  estimateTravelMinutes,
  haversineDistanceKm,
} from './distance.ts';

export interface SmartReceiverRecommendation {
  receiver: ReceiverOrg;
  distanceKm: number;
  etaMinutes: number;
  categoryMatch: boolean;
  reason: string;
}

export interface SmartFacilityRecommendation {
  facility: BiogasFacility;
  distanceKm: number;
  etaMinutes: number;
  reason: string;
}

export interface BundledStop {
  trackingId: string;
  pathway: TrackingItem['pathway'];
  title: string;
  originLabel: string;
  destinationName: string;
  coords: GeoPoint;
  legDistanceKm: number;
  cumulativeKm: number;
  etaMinutes: number;
}

export interface RouteBundleSummary {
  stops: BundledStop[];
  totalDistanceKm: number;
  estimatedTotalMinutes: number;
  savingsNote: string;
}

export function recommendNearestReceiver(
  listing: FoodListing,
  receivers: ReceiverOrg[]
): SmartReceiverRecommendation | null {
  const verified = receivers.filter((r) => r.verified);
  const pool = verified.length > 0 ? verified : receivers;
  if (pool.length === 0) return null;

  const origin = listing.coords ?? BHIMAVARAM_CENTER;
  const scored = pool.map((receiver) => {
    const dest = receiver.coords ?? BHIMAVARAM_CENTER;
    const distanceKm = Number(haversineDistanceKm(origin, dest).toFixed(2));
    const categoryMatch = receiver.preferredCategories.includes(listing.category);
    const capacityFits = receiver.dailyCapacityMeals >= listing.estimatedMeals;
    const score =
      (categoryMatch ? 100 : 0) +
      (capacityFits ? 40 : 0) -
      distanceKm * 12;

    return {
      receiver,
      distanceKm,
      etaMinutes: estimateTravelMinutes(distanceKm),
      categoryMatch,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  return {
    receiver: best.receiver,
    distanceKm: best.distanceKm,
    etaMinutes: best.etaMinutes,
    categoryMatch: best.categoryMatch,
    reason: best.categoryMatch
      ? `Verified NGO partner (${best.distanceKm} km, ~${best.etaMinutes} min) matching ${listing.category}`
      : `Closest verified partner (${best.distanceKm} km, ~${best.etaMinutes} min)`,
  };
}

export function recommendNearestBiogasFacility(
  originCoords: GeoPoint,
  weightKg: number,
  wasteType: WasteType,
  facilities: BiogasFacility[]
): SmartFacilityRecommendation | null {
  if (facilities.length === 0) return null;
  const candidates = facilities.filter(
    (f) => f.acceptedWasteTypes.includes(wasteType) && f.availableCapacityKg >= weightKg
  );
  const pool = candidates.length > 0 ? candidates : facilities;

  const ranked = pool
    .map((facility) => {
      const distanceKm = Number(
        haversineDistanceKm(originCoords, facility.coords ?? BHIMAVARAM_CENTER).toFixed(2)
      );
      return {
        facility,
        distanceKm,
        etaMinutes: estimateTravelMinutes(distanceKm),
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const top = ranked[0];
  return {
    facility: top.facility,
    distanceKm: top.distanceKm,
    etaMinutes: top.etaMinutes,
    reason: `${top.facility.authorizationCode} · ${top.distanceKm} km · ${top.facility.availableCapacityKg} kg open capacity`,
  };
}

/**
 * Multi-stop greedy nearest-neighbor route bundler across active Bhimavaram pickups.
 */
export function buildMultiStopBundles(
  trackingItems: TrackingItem[],
  startCoords: GeoPoint = BHIMAVARAM_CENTER
): RouteBundleSummary {
  const active = trackingItems.filter(
    (t) =>
      t.status !== 'Completed / Delivered' &&
      t.status !== 'Cancelled / Rerouted'
  );

  const remaining = [...active];
  const stops: BundledStop[] = [];
  let cursor = startCoords;
  let cumulativeKm = 0;

  while (remaining.length > 0 && stops.length < 6) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const dist = haversineDistanceKm(cursor, remaining[i].originCoords);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const chosen = remaining.splice(bestIdx, 1)[0];
    const legKm = Number(bestDist.toFixed(2));
    cumulativeKm = Number((cumulativeKm + legKm).toFixed(2));
    stops.push({
      trackingId: chosen.trackingId,
      pathway: chosen.pathway,
      title: chosen.title,
      originLabel: chosen.originLabel,
      destinationName: chosen.destinationName,
      coords: chosen.originCoords,
      legDistanceKm: legKm,
      cumulativeKm,
      etaMinutes: estimateTravelMinutes(cumulativeKm),
    });
    cursor = chosen.originCoords;
  }

  const totalDistanceKm = cumulativeKm;
  const estimatedTotalMinutes = estimateTravelMinutes(totalDistanceKm);
  const savingsNote =
    stops.length >= 2
      ? `Bundling ${stops.length} active stops reduces single-trip deadhead travel across Bhimavaram.`
      : 'Add another active pickup to unlock multi-stop route consolidation.';

  return {
    stops,
    totalDistanceKm,
    estimatedTotalMinutes,
    savingsNote,
  };
}
