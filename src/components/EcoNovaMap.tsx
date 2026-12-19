import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Compass,
  LocateFixed,
  Play,
  Route as RouteIcon,
  Square,
  Truck,
} from 'lucide-react';
import type {
  BiogasFacility,
  FoodListing,
  GeoPoint,
  ReceiverOrg,
  TrackingItem,
} from '../types/econova.ts';
import {
  BHIMAVARAM_CENTER,
  estimateTravelMinutes,
  formatDistance,
  haversineDistanceKm,
  interpolatePosition,
} from '../utils/distance.ts';

export interface EcoNovaMapMarker {
  id: string;
  kind: 'food' | 'biogas' | 'pickup' | 'user';
  title: string;
  subtitle: string;
  statusLabel: string;
  position: GeoPoint;
  trackingId?: string;
  photoUrl?: string;
  destPosition?: GeoPoint;
  destTitle?: string;
}

interface EcoNovaMapProps {
  listings: FoodListing[];
  receivers: ReceiverOrg[];
  facilities: BiogasFacility[];
  trackingItems: TrackingItem[];
  selectedTrackingId?: string | null;
  userCoords: GeoPoint;
  liveTrackingCoords: Record<string, GeoPoint>;
  onUpdateUserCoords: (coords: GeoPoint) => void;
  onUpdateLiveCoords: (trackingId: string, coords: GeoPoint) => void;
  onSelectTrackingId: (trackingId: string) => void;
  onUsePickedAddress?: (address: string, coords: GeoPoint) => void;
}

interface RouteSummaryInfo {
  distanceMeters: number;
  durationMillis: number;
  viaSdk: boolean;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

/**
 * Renders the modern Routes API route between origin and destination using
 * `routesLib.Route.computeRoutes()` + `createPolylines()` with loop & quota protection.
 * Falls back to a clean geodesic polyline if the Routes library is unavailable or blocked.
 */
const RouteDisplay: React.FC<{
  origin: GeoPoint;
  destination: GeoPoint;
  originTitle: string;
  destTitle: string;
  onSummaryChange: (summary: RouteSummaryInfo | null) => void;
}> = ({ origin, destination, onSummaryChange }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onSummaryRef = useRef(onSummaryChange);

  useEffect(() => {
    onSummaryRef.current = onSummaryChange;
  });

  const oLat = origin.lat;
  const oLng = origin.lng;
  const dLat = destination.lat;
  const dLng = destination.lng;

  useEffect(() => {
    if (!map) return;

    const requestKey = `${oLat},${oLng}->${dLat},${dLng}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    const drawGeodesicFallback = () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      const fallbackLine = new google.maps.Polyline({
        path: [
          { lat: oLat, lng: oLng },
          { lat: dLat, lng: dLng },
        ],
        strokeColor: '#1B4332',
        strokeOpacity: 0.85,
        strokeWeight: 4,
      });
      fallbackLine.setMap(map);
      polylinesRef.current = [fallbackLine];

      const bounds = new google.maps.LatLngBounds();
      bounds.extend({ lat: oLat, lng: oLng });
      bounds.extend({ lat: dLat, lng: dLng });
      map.fitBounds(bounds, 56);

      const km = haversineDistanceKm({ lat: oLat, lng: oLng }, { lat: dLat, lng: dLng });
      onSummaryRef.current({
        distanceMeters: Math.round(km * 1000),
        durationMillis: estimateTravelMinutes(km) * 60000,
        viaSdk: false,
      });
    };

    if (!routesLib?.Route?.computeRoutes) {
      drawGeodesicFallback();
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: oLat, lng: oLng },
        destination: { lat: dLat, lng: dLng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (!routes || routes.length === 0) {
          drawGeodesicFallback();
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#1B4332',
            strokeOpacity: 0.92,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        onSummaryRef.current({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          viaSdk: true,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        const msg = String(err ?? '');
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        drawGeodesicFallback();
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, oLat, oLng, dLat, dLng]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

/**
 * Imperatively mounts Places API (New) `PlaceAutocompleteElement` inside React (CF8 compliant).
 */
const PlacesSearchControl: React.FC<{
  onPlaceChosen: (place: { name: string; address: string; coords: GeoPoint }) => void;
  onQuotaOrError: (msg: string) => void;
}> = ({ onPlaceChosen, onQuotaOrError }) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const containerRef = useRef<HTMLDivElement>(null);
  const onPlaceChosenRef = useRef(onPlaceChosen);
  const onErrorRef = useRef(onQuotaOrError);

  useEffect(() => {
    onPlaceChosenRef.current = onPlaceChosen;
    onErrorRef.current = onQuotaOrError;
  });

  useEffect(() => {
    if (!map || !placesLib?.PlaceAutocompleteElement || !containerRef.current) return;

    const autocomplete = new placesLib.PlaceAutocompleteElement();
    autocomplete.style.width = '100%';
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(autocomplete);

    const syncBounds = () => {
      const bounds = map.getBounds();
      if (bounds) {
        autocomplete.locationRestriction = bounds.toJSON();
      }
    };
    syncBounds();
    const boundsListener = map.addListener('bounds_changed', syncBounds);

    const handleSelect = (e: Event) => {
      const event = e as google.maps.places.PlacePredictionSelectEvent;
      if (!event.placePrediction) return;
      const place = event.placePrediction.toPlace();
      void place
        .fetchFields({
          fields: ['location', 'viewport', 'displayName', 'formattedAddress'],
        })
        .then(() => {
          if (place.viewport) {
            map.fitBounds(place.viewport);
          } else if (place.location) {
            map.setCenter(place.location);
            map.setZoom(14);
          }
          if (place.location) {
            onPlaceChosenRef.current({
              name: place.displayName ?? 'Selected Location',
              address: place.formattedAddress ?? 'Selected address',
              coords: {
                lat: place.location.lat(),
                lng: place.location.lng(),
              },
            });
          }
        })
        .catch((err: unknown) => {
          const msg = String(err ?? '');
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          onErrorRef.current('Unable to resolve selected place details.');
        });
    };

    autocomplete.addEventListener('gmp-select', handleSelect);

    return () => {
      google.maps.event.removeListener(boundsListener);
      autocomplete.removeEventListener('gmp-select', handleSelect);
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
  }, [map, placesLib]);

  return (
    <div className="w-full">
      <div ref={containerRef} className="w-full min-h-[42px]" />
    </div>
  );
};

const MarkerWithPopup: React.FC<{
  marker: EcoNovaMapMarker;
  isSelected: boolean;
  userCoords: GeoPoint;
  onSelect: () => void;
  onClose: () => void;
  onGetDirections: (marker: EcoNovaMapMarker) => void;
  onViewTracking: (trackingId: string) => void;
}> = ({
  marker,
  isSelected,
  userCoords,
  onSelect,
  onClose,
  onGetDirections,
  onViewTracking,
}) => {
  const [markerRef, markerInstance] = useAdvancedMarkerRef();

  const colors =
    marker.kind === 'food'
      ? { bg: '#1B4332', border: '#2D6A4F', glyph: '#FFFFFF', text: 'F' }
      : marker.kind === 'biogas'
      ? { bg: '#D97706', border: '#B45309', glyph: '#FFFFFF', text: 'B' }
      : marker.kind === 'pickup'
      ? { bg: '#2563EB', border: '#1D4ED8', glyph: '#FFFFFF', text: 'P' }
      : { bg: '#0F172A', border: '#334155', glyph: '#FFFFFF', text: 'U' };

  const distKm = haversineDistanceKm(userCoords, marker.position);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={marker.position}
        title={marker.title}
        onClick={onSelect}
      >
        <Pin
          background={colors.bg}
          borderColor={colors.border}
          glyphColor={colors.glyph}
          glyphText={colors.text}
          scale={isSelected ? 1.2 : 1}
        />
      </AdvancedMarker>

      {isSelected && markerInstance && (
        <InfoWindow anchor={markerInstance} maxWidth={270} onCloseClick={onClose}>
          <div className="p-1 space-y-2 text-[#0F172A]">
            {marker.photoUrl && (
              <img
                src={marker.photoUrl}
                alt={marker.title}
                className="w-full h-24 object-cover rounded-lg border border-slate-200"
              />
            )}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {marker.statusLabel} · {formatDistance(distKm)} away
              </p>
              <h4 className="font-bold text-sm leading-snug mt-0.5">{marker.title}</h4>
              <p className="text-xs text-slate-600 mt-0.5">{marker.subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => onGetDirections(marker)}
                className="px-2.5 py-1 rounded-md bg-[#1B4332] text-white text-[11px] font-medium cursor-pointer"
              >
                Get Directions
              </button>
              {marker.trackingId && (
                <button
                  type="button"
                  onClick={() => onViewTracking(marker.trackingId!)}
                  className="px-2.5 py-1 rounded-md border border-slate-300 text-[#0F172A] text-[11px] font-medium cursor-pointer"
                >
                  View Tracking Details
                </button>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const EcoNovaMap: React.FC<EcoNovaMapProps> = ({
  listings,
  receivers,
  facilities,
  trackingItems,
  selectedTrackingId,
  userCoords,
  liveTrackingCoords,
  onUpdateUserCoords,
  onUpdateLiveCoords,
  onSelectTrackingId,
  onUsePickedAddress,
}) => {
  const envObj = (import.meta as { env?: Record<string, string | undefined> }).env;
  const apiKey = envObj?.VITE_GOOGLE_MAPS_API_KEY?.trim() ?? '';

  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [searchedPlace, setSearchedPlace] = useState<{
    name: string;
    address: string;
    coords: GeoPoint;
  } | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [mapCenter, setMapCenter] = useState<GeoPoint>(BHIMAVARAM_CENTER);
  const [routeEndpoints, setRouteEndpoints] = useState<{
    origin: GeoPoint;
    destination: GeoPoint;
    originTitle: string;
    destTitle: string;
  } | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummaryInfo | null>(null);

  const [liveSimActive, setLiveSimActive] = useState(false);
  const [simProgress, setSimProgress] = useState(0.25);

  const activeTracking = useMemo(() => {
    if (selectedTrackingId) {
      const found = trackingItems.find((t) => t.trackingId === selectedTrackingId);
      if (found) return found;
    }
    return (
      trackingItems.find(
        (t) =>
          t.status !== 'Completed / Delivered' && t.status !== 'Cancelled / Rerouted'
      ) ?? trackingItems[0]
    );
  }, [trackingItems, selectedTrackingId]);

  // Sync route endpoints automatically when user switches selected tracking item
  useEffect(() => {
    if (!activeTracking) return;
    setRouteEndpoints({
      origin: activeTracking.originCoords,
      destination: activeTracking.destCoords,
      originTitle: activeTracking.donorOrGenerator,
      destTitle: activeTracking.destinationName,
    });
    setMapCenter(activeTracking.currentCoords);
  }, [activeTracking?.trackingId]);

  // Live Tracking simulation along active route
  useEffect(() => {
    if (!liveSimActive || !activeTracking) return;
    const timer = window.setInterval(() => {
      setSimProgress((prev) => {
        const next = prev >= 0.98 ? 0.1 : Number((prev + 0.08).toFixed(2));
        const pos = interpolatePosition(
          activeTracking.originCoords,
          activeTracking.destCoords,
          next
        );
        onUpdateLiveCoords(activeTracking.trackingId, pos);
        return next;
      });
    }, 1800);
    return () => window.clearInterval(timer);
  }, [liveSimActive, activeTracking, onUpdateLiveCoords]);

  const markers = useMemo<EcoNovaMapMarker[]>(() => {
    const list: EcoNovaMapMarker[] = [];

    // Verified NGOs / Community Kitchens (Green)
    receivers.forEach((r) => {
      if (!r.coords) return;
      list.push({
        id: `rec-${r.id}`,
        kind: 'food',
        title: r.name,
        subtitle: `${r.type} · ${r.neighborhood}`,
        statusLabel: 'Verified NGO Receiver',
        position: r.coords,
      });
    });

    // Active Food Listings (Green)
    listings
      .filter((l) => l.status !== 'Delivered' && l.coords)
      .forEach((l) => {
        list.push({
          id: `food-${l.id}`,
          kind: 'food',
          title: l.title,
          subtitle: `${l.donorName} · ${l.location}`,
          statusLabel: `Food Donation (${l.status})`,
          position: l.coords!,
          trackingId: l.trackingId,
          photoUrl: l.photos?.[0]?.url,
          destPosition: receivers.find((r) => r.id === l.matchedReceiverId)?.coords,
          destTitle: l.matchedReceiverName,
        });
      });

    // Authorized Biogas Facilities (Amber)
    facilities.forEach((f) => {
      if (!f.coords) return;
      list.push({
        id: `fac-${f.id}`,
        kind: 'biogas',
        title: f.name,
        subtitle: `${f.authorizationCode} · ${f.neighborhood}`,
        statusLabel: 'Biogas Facility',
        position: f.coords,
      });
    });

    // Active Courier / Live Pickups (Blue)
    trackingItems
      .filter(
        (t) =>
          t.status !== 'Completed / Delivered' && t.status !== 'Cancelled / Rerouted'
      )
      .forEach((t) => {
        const livePos = liveTrackingCoords[t.trackingId] ?? t.currentCoords;
        list.push({
          id: `trk-${t.trackingId}`,
          kind: 'pickup',
          title: `${t.trackingId} · Live Courier`,
          subtitle: `${t.donorOrGenerator} → ${t.destinationName}`,
          statusLabel: t.status,
          position: livePos,
          trackingId: t.trackingId,
          photoUrl: t.photos?.[0]?.url,
          destPosition: t.destCoords,
          destTitle: t.destinationName,
        });
      });

    return list;
  }, [receivers, listings, facilities, trackingItems, liveTrackingCoords]);

  const handleCenterOnMe = () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGeoMessage(
        'Geolocation is unavailable in this browser. Centered on Bhimavaram default sector.'
      );
      setMapCenter(BHIMAVARAM_CENTER);
      return;
    }
    setGeoMessage('Locating your current position...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        onUpdateUserCoords(coords);
        setMapCenter(coords);
        setGeoMessage(
          `Centered on your location (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}).`
        );
      },
      () => {
        setGeoMessage(
          'Location permission denied. Using Bhimavaram operational hub (16.5449, 81.5212).'
        );
        onUpdateUserCoords(BHIMAVARAM_CENTER);
        setMapCenter(BHIMAVARAM_CENTER);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleGetDirections = (marker: EcoNovaMapMarker) => {
    const origin = marker.destPosition ? marker.position : userCoords;
    const destination = marker.destPosition ?? marker.position;
    const originTitle = marker.destPosition ? marker.title : 'Your Location';
    const destTitle = marker.destTitle ?? marker.title;
    setRouteEndpoints({ origin, destination, originTitle, destTitle });
  };

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
      {/* Map Controls Header */}
      <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-bold text-[#0F172A]">
              Live Logistics &amp; Recovery Map
            </h3>
            <span className="text-[11px] font-mono bg-slate-100 text-[#475569] px-2 py-0.5 rounded-md">
              Bhimavaram Sector
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#475569] mt-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1B4332]" />
              Food &amp; NGOs
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" />
              Biogas Plants
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" />
              Active Courier / Pickup
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCenterOnMe}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] hover:bg-slate-50 text-xs font-medium text-[#0F172A] cursor-pointer"
          >
            <LocateFixed className="w-3.5 h-3.5 text-[#1B4332]" />
            <span>My Location</span>
          </button>

          {activeTracking && (
            <button
              type="button"
              onClick={() => setLiveSimActive((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                liveSimActive
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#D8F3DC] text-[#1B4332] hover:bg-[#1B4332] hover:text-white'
              }`}
            >
              {liveSimActive ? (
                <>
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop Live Tracking</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Live Tracking ({activeTracking.trackingId})</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {geoMessage && (
        <div className="px-5 py-2 bg-slate-50 border-b border-slate-100 text-xs text-[#475569] flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-[#1B4332]" />
            {geoMessage}
          </span>
          <button
            type="button"
            onClick={() => setGeoMessage(null)}
            className="underline text-[11px] cursor-pointer"
          >
            Hide
          </button>
        </div>
      )}

      {/* Map Viewport or Graceful Fallback */}
      {!apiKey ? (
        <div className="p-6 bg-[#F8FAFC] space-y-5">
          <div className="flex items-start gap-3 rounded-xl bg-[#FEF3C7] border border-amber-300 px-4 py-3 text-xs text-[#B45309]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Google Maps API key not detected in client bundle (`VITE_GOOGLE_MAPS_API_KEY`).
              </p>
              <p className="mt-0.5">
                Interactive marker directory &amp; Haversine route estimator remain active in
                fallback mode.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {markers.slice(0, 6).map((m) => (
              <div
                key={m.id}
                className="bg-white border border-[#E2E8F0] rounded-xl p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#0F172A]">{m.statusLabel}</span>
                  <span className="font-mono text-[#475569]">
                    {formatDistance(haversineDistanceKm(userCoords, m.position))}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#0F172A] truncate">{m.title}</p>
                <p className="text-xs text-[#475569] truncate">{m.subtitle}</p>
                {m.trackingId && (
                  <button
                    type="button"
                    onClick={() => onSelectTrackingId(m.trackingId!)}
                    className="text-xs font-semibold text-[#1B4332] hover:underline cursor-pointer"
                  >
                    Inspect {m.trackingId} →
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <APIProvider apiKey={apiKey} libraries={['marker', 'places', 'routes']}>
          <div className="p-4 border-b border-slate-100 bg-slate-50/70 flex flex-col md:flex-row md:items-center gap-3">
            <div className="flex-1">
              <PlacesSearchControl
                onPlaceChosen={(place) => {
                  setSearchedPlace(place);
                  setMapCenter(place.coords);
                }}
                onQuotaOrError={(msg) => setGeoMessage(msg)}
              />
            </div>

            {searchedPlace && onUsePickedAddress && (
              <button
                type="button"
                onClick={() => onUsePickedAddress(searchedPlace.address, searchedPlace.coords)}
                className="px-3.5 py-2 rounded-xl bg-[#1B4332] text-white text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                Use "{searchedPlace.name}"
              </button>
            )}
          </div>

          <div className="relative w-full h-[440px]">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={mapCenter}
              center={mapCenter}
              defaultZoom={13}
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              {markers.map((marker) => (
                <MarkerWithPopup
                  key={marker.id}
                  marker={marker}
                  isSelected={selectedMarkerId === marker.id}
                  userCoords={userCoords}
                  onSelect={() => setSelectedMarkerId(marker.id)}
                  onClose={() => setSelectedMarkerId(null)}
                  onGetDirections={handleGetDirections}
                  onViewTracking={(trkId) => onSelectTrackingId(trkId)}
                />
              ))}

              {searchedPlace && (
                <AdvancedMarker position={searchedPlace.coords} title={searchedPlace.name}>
                  <Pin background="#0F172A" borderColor="#334155" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              )}

              {routeEndpoints && (
                <RouteDisplay
                  origin={routeEndpoints.origin}
                  destination={routeEndpoints.destination}
                  originTitle={routeEndpoints.originTitle}
                  destTitle={routeEndpoints.destTitle}
                  onSummaryChange={setRouteSummary}
                />
              )}
            </GoogleMap>

            {/* Route & Distance Summary Overlay Card */}
            {routeEndpoints && (
              <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:max-w-sm bg-white/95 backdrop-blur-xs border border-[#E2E8F0] rounded-2xl p-4 shadow-lg space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1B4332]">
                    <RouteIcon className="w-3.5 h-3.5" />
                    Active Route Summary
                  </span>
                  {liveSimActive && activeTracking && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-[#2563EB] font-mono text-[11px] font-semibold">
                      <Truck className="w-3 h-3" />
                      Live ({Math.round(simProgress * 100)}%)
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#475569] truncate">
                  {routeEndpoints.originTitle} → {routeEndpoints.destTitle}
                </p>
                {routeSummary && (
                  <div className="flex items-center gap-4 pt-1 border-t border-slate-100 text-xs">
                    <div>
                      <span className="text-[#475569]">Distance: </span>
                      <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                        {(routeSummary.distanceMeters / 1000).toFixed(2)} km
                      </span>
                    </div>
                    <div>
                      <span className="text-[#475569]">ETA: </span>
                      <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                        {Math.max(1, Math.round(routeSummary.durationMillis / 60000))} mins
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </APIProvider>
      )}
    </div>
  );
};
