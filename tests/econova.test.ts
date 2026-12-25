import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_BIOGAS_FACILITIES,
  INITIAL_BIOGAS_MONTHLY,
  INITIAL_DONATION_RECORDS,
  INITIAL_FOOD_LISTINGS,
  INITIAL_FORECAST_ITEMS,
  INITIAL_RECEIVERS,
  INITIAL_TRACKING_ITEMS,
  INITIAL_WASTE_REQUESTS,
} from '../src/data/mockData.ts';
import {
  BHIMAVARAM_CENTER,
  estimateTravelMinutes,
  formatDistance,
  haversineDistanceKm,
  interpolatePosition,
} from '../src/utils/distance.ts';
import {
  evaluateListingPriority,
  exportRecordsToCsv,
  FOOD_SAFETY_RULES,
  MANDATORY_SAFETY_CHECKLIST,
  mapFoodCategoryToWasteType,
  WASTE_TYPE_YIELD_RATES,
} from '../src/utils/safetyAndPriority.ts';
import { FoodCategory, FoodListing } from '../src/types/econova.ts';

test('1. Strict Negative Constraint: zero temperature fields or strings in rules & seed data', () => {
  const serialized = JSON.stringify({
    FOOD_SAFETY_RULES,
    MANDATORY_SAFETY_CHECKLIST,
    INITIAL_FOOD_LISTINGS,
    INITIAL_DONATION_RECORDS,
    INITIAL_FORECAST_ITEMS,
    INITIAL_WASTE_REQUESTS,
    INITIAL_BIOGAS_FACILITIES,
    INITIAL_TRACKING_ITEMS,
  }).toLowerCase();

  assert.equal(/temp|thermometer|celsius|fahrenheit|cold-chain|refrigerat|degrees|°c|°f/.test(serialized), false);
});

test('2. Category storage-duration limits & 3-item safety checklist match specification', () => {
  assert.equal(FOOD_SAFETY_RULES['cooked-meals'].maxSafeHours, 4);
  assert.equal(FOOD_SAFETY_RULES['fresh-produce'].maxSafeHours, 24);
  assert.equal(FOOD_SAFETY_RULES['baked-goods'].maxSafeHours, 36);
  assert.equal(FOOD_SAFETY_RULES['packaged-items'].maxSafeHours, 72);

  assert.equal(MANDATORY_SAFETY_CHECKLIST.length, 3);
  assert.match(MANDATORY_SAFETY_CHECKLIST[0], /sealed\/covered/i);
  assert.match(MANDATORY_SAFETY_CHECKLIST[1], /spoilage/i);
  assert.match(MANDATORY_SAFETY_CHECKLIST[2], /safe time window/i);
});

test('3. Urgency ranking engine prioritizes expired & < 2 hrs listings ahead of long-window items', () => {
  const now = Date.now();
  const expiredListing: FoodListing = {
    ...INITIAL_FOOD_LISTINGS[0],
    id: 'TEST-EXP',
    status: 'Listed',
    expiresAtMs: now - 10 * 60 * 1000,
  };
  const urgentListing: FoodListing = {
    ...INITIAL_FOOD_LISTINGS[1],
    id: 'TEST-URG',
    status: 'Listed',
    expiresAtMs: now + 60 * 60 * 1000,
    estimatedMeals: 48,
  };
  const safeHighQtyListing: FoodListing = {
    ...INITIAL_FOOD_LISTINGS[3],
    id: 'TEST-SAFE',
    status: 'Listed',
    expiresAtMs: now + 30 * 60 * 60 * 1000,
    estimatedMeals: 84,
  };

  const pExp = evaluateListingPriority(expiredListing, now);
  const pUrg = evaluateListingPriority(urgentListing, now);
  const pSafe = evaluateListingPriority(safeHighQtyListing, now);

  assert.equal(pExp.tier, 'expired');
  assert.equal(pUrg.urgencyBadge, 'Urgent – < 2 hrs left');
  assert.equal(pUrg.quantityBadge, 'High Quantity');
  assert.equal(pSafe.urgencyBadge, 'Safe Window Active');
  assert.equal(pSafe.quantityBadge, 'High Quantity');

  assert.ok(pExp.priorityScore > pUrg.priorityScore);
  assert.ok(pUrg.priorityScore > pSafe.priorityScore);
});

test('4. Fallback routing maps food categories to appropriate biogas waste types & yields', () => {
  const cases: { cat: FoodCategory; expectedWaste: string }[] = [
    { cat: 'cooked-meals', expectedWaste: 'Expired Cooked Food' },
    { cat: 'baked-goods', expectedWaste: 'Bakery Waste' },
    { cat: 'fresh-produce', expectedWaste: 'Vegetable Peels & Trimmings' },
    { cat: 'packaged-items', expectedWaste: 'Mixed Organic' },
  ];

  for (const c of cases) {
    const wasteType = mapFoodCategoryToWasteType(c.cat);
    assert.equal(wasteType, c.expectedWaste);
    const rate = WASTE_TYPE_YIELD_RATES[wasteType];
    assert.ok(rate.m3PerKg >= 0.1 && rate.m3PerKg <= 0.2);
  }
});

test('5. Seed data populates receivers, biogas plants, forecasts, and both pathway records', () => {
  assert.ok(INITIAL_RECEIVERS.length >= 4);
  assert.ok(INITIAL_BIOGAS_FACILITIES.length >= 3);
  assert.ok(INITIAL_FORECAST_ITEMS.length >= 4);
  assert.ok(INITIAL_FOOD_LISTINGS.some((l) => l.status === 'Listed'));
  assert.ok(INITIAL_WASTE_REQUESTS.some((w) => w.status === 'Biogas Verified'));
  assert.ok(INITIAL_DONATION_RECORDS.some((r) => r.pathway === 'Food Donation'));
  assert.ok(INITIAL_DONATION_RECORDS.some((r) => r.pathway === 'Waste-to-Biogas'));
  assert.equal(INITIAL_BIOGAS_MONTHLY.length, 6);
});

test('6. CSV export utility properly escapes commas, quotes, and newlines for filtered rows', () => {
  let capturedCsv = '';
  const origBlob = globalThis.Blob;
  const origUrl = globalThis.URL;
  const origDocument = globalThis.document;

  (globalThis as unknown as { Blob: unknown }).Blob = class MockBlob {
    constructor(parts: string[]) {
      capturedCsv = parts.join('');
    }
  };
  (globalThis as unknown as { URL: unknown }).URL = {
    createObjectURL: () => 'blob:mock',
    revokeObjectURL: () => {},
  };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => ({
      setAttribute: () => {},
      click: () => {},
    }),
    body: {
      appendChild: () => {},
      removeChild: () => {},
    },
  };

  try {
    exportRecordsToCsv(
      [
        {
          date: '2026-12-18',
          id: 'REC-1',
          item: 'Sourdough, "Artisan" Loaves',
          qty: '10 kg',
        },
      ],
      [
        { key: 'date', label: 'Date' },
        { key: 'id', label: 'Record ID' },
        { key: 'item', label: 'Item/Waste Type' },
        { key: 'qty', label: 'Quantity' },
      ],
      'test.csv'
    );

    assert.equal(
      capturedCsv,
      'Date,Record ID,Item/Waste Type,Quantity\n2026-12-18,REC-1,"Sourdough, ""Artisan"" Loaves",10 kg'
    );
  } finally {
    globalThis.Blob = origBlob;
    globalThis.URL = origUrl;
    globalThis.document = origDocument;
  }
});

test('7. Dev server responds HTTP 200 on port 3000 with EcoNova HTML shell', async () => {
  const res = await fetch('http://localhost:3000');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /EcoNova/i);
  assert.match(html, /\/src\/main\.tsx/);
});

test('8. All 5 EcoNova page components and Navbar render cleanly without runtime errors', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { Navbar } = await import('../src/components/Navbar.tsx');
  const { OverviewPage } = await import('../src/components/OverviewPage.tsx');
  const { FoodDonationPage } = await import('../src/components/FoodDonationPage.tsx');
  const { DemandForecastPage } = await import('../src/components/DemandForecastPage.tsx');
  const { BiogasPortalPage } = await import('../src/components/BiogasPortalPage.tsx');
  const { DonationRecordsPage } = await import('../src/components/DonationRecordsPage.tsx');

  const now = Date.now();

  const navHtml = renderToStaticMarkup(
    React.createElement(Navbar, {
      activeTab: 'overview',
      onSelectTab: () => {},
      role: 'admin',
      onChangeRole: () => {},
    })
  );
  assert.match(navHtml, /EcoNova/);
  assert.match(navHtml, /by team econova/);

  const overviewHtml = renderToStaticMarkup(
    React.createElement(OverviewPage, {
      listings: INITIAL_FOOD_LISTINGS,
      records: INITIAL_DONATION_RECORDS,
      wasteRequests: INITIAL_WASTE_REQUESTS,
      monthlyBiogas: INITIAL_BIOGAS_MONTHLY,
      forecasts: INITIAL_FORECAST_ITEMS,
      role: 'donor',
      nowMs: now,
      onNavigate: () => {},
      onResetDemo: () => {},
    })
  );
  assert.match(overviewHtml, /Donate Surplus Food/);
  assert.match(overviewHtml, /Convert Waste to Biogas/);

  const donationFeedHtml = renderToStaticMarkup(
    React.createElement(FoodDonationPage, {
      listings: INITIAL_FOOD_LISTINGS,
      receivers: INITIAL_RECEIVERS,
      role: 'receiver',
      nowMs: now,
      onCreateListing: () => {},
      onClaimListing: () => {},
      onAdvanceStatus: () => {},
      onRerouteToBiogas: () => {},
      onGoToBiogas: () => {},
    })
  );
  assert.match(donationFeedHtml, /Reroute to Biogas/);
  assert.match(donationFeedHtml, /Claim &amp; Assign NGO/);

  const donationFormHtml = renderToStaticMarkup(
    React.createElement(FoodDonationPage, {
      listings: INITIAL_FOOD_LISTINGS,
      receivers: INITIAL_RECEIVERS,
      role: 'donor',
      nowMs: now,
      initialShowForm: true,
      onCreateListing: () => {},
      onClaimListing: () => {},
      onAdvanceStatus: () => {},
      onRerouteToBiogas: () => {},
      onGoToBiogas: () => {},
    })
  );
  assert.match(donationFormHtml, /Mandatory 3-Item Safety Checklist/);

  const forecastHtml = renderToStaticMarkup(
    React.createElement(DemandForecastPage, {
      forecasts: INITIAL_FORECAST_ITEMS,
      role: 'donor',
      onPreScheduleDonation: () => {},
    })
  );
  assert.match(forecastHtml, /At-Risk Surplus Forecast/);
  assert.match(forecastHtml, /Pre-List for Donation/);

  const biogasHtml = renderToStaticMarkup(
    React.createElement(BiogasPortalPage, {
      requests: INITIAL_WASTE_REQUESTS,
      facilities: INITIAL_BIOGAS_FACILITIES,
      monthlyMetrics: INITIAL_BIOGAS_MONTHLY,
      role: 'biogas-operator',
      onCreateWasteRequest: () => {},
      onAdvanceWasteStatus: () => {},
    })
  );
  assert.match(biogasHtml, /Organic Waste-to-Biogas Portal/);
  assert.match(biogasHtml, /Schedule Biogas Pickup/);

  const recordsHtml = renderToStaticMarkup(
    React.createElement(DonationRecordsPage, {
      records: INITIAL_DONATION_RECORDS,
    })
  );
  assert.match(recordsHtml, /Export to CSV/);
  assert.match(recordsHtml, /REC-8921/);

  const { TrackingSystemPage } = await import('../src/components/TrackingSystemPage.tsx');
  const { NotificationCenter } = await import('../src/components/NotificationCenter.tsx');
  const { PhotoUploader } = await import('../src/components/PhotoUploader.tsx');
  const { AuthPortalPage } = await import('../src/components/auth/AuthPortalPage.tsx');
  const { HandoffVerificationModal } = await import('../src/components/HandoffVerificationModal.tsx');

  const trackingHtml = renderToStaticMarkup(
    React.createElement(TrackingSystemPage, {
      trackingItems: INITIAL_TRACKING_ITEMS,
      listings: INITIAL_FOOD_LISTINGS,
      receivers: INITIAL_RECEIVERS,
      facilities: INITIAL_BIOGAS_FACILITIES,
      role: 'admin',
      selectedTrackingId: 'ECO-2026-1047',
      userCoords: BHIMAVARAM_CENTER,
      liveTrackingCoords: {},
      onSelectTrackingId: () => {},
      onUpdateUserCoords: () => {},
      onUpdateLiveCoords: () => {},
      onUpdateTrackingStatus: async () => {},
    })
  );
  assert.match(trackingHtml, /Real-Time Logistics/);
  assert.match(trackingHtml, /ECO-2026-1047/);
  assert.match(trackingHtml, /Live Logistics/);

  const notifHtml = renderToStaticMarkup(
    React.createElement(NotificationCenter, {
      notifications: [],
      unreadCount: 0,
      preferences: {
        radiusKm: 2,
        soundEnabled: false,
        browserAlertsEnabled: false,
        quietHoursEnabled: false,
        quietStartHour: 22,
        quietEndHour: 7,
      },
      browserPermission: 'default',
      onUpdatePreferences: () => {},
      onRequestBrowserPermission: () => {},
      onMarkRead: () => {},
      onMarkAllRead: () => {},
      onDismiss: () => {},
      onSnooze: () => {},
      onResetDemoAlerts: () => {},
      onOpenOnMap: () => {},
      onViewTracking: () => {},
    })
  );
  assert.match(notifHtml, /proximity notifications/i);

  const photoHtml = renderToStaticMarkup(
    React.createElement(PhotoUploader, {
      photos: [],
      onChange: () => {},
    })
  );
  assert.match(photoHtml, /take instant photo/i);

  const authHtml = renderToStaticMarkup(
    React.createElement(AuthPortalPage, {
      view: 'login',
      onSwitchView: () => {},
      onAuthComplete: () => {},
      onBackToOverview: () => {},
    })
  );
  assert.match(authHtml, /Sign in to EcoNova/);
  assert.match(authHtml, /Continue with Google/);

  const handoffHtml = renderToStaticMarkup(
    React.createElement(HandoffVerificationModal, {
      trackingId: 'ECO-2026-1047',
      title: 'Vegetable Biryani Trays',
      donorOrGenerator: 'Saffron Table Bistro',
      destinationName: 'Bhimavaram Annadanam Trust',
      currentLocation: 'JP Road, Bhimavaram',
      onClose: () => {},
    })
  );
  assert.match(handoffHtml, /QR \+ 4-Digit OTP Chain-of-Custody/);
  assert.match(handoffHtml, /One-Tap Masked Status Updates/);
});

test('9. Express backend API enforces auth, RBAC, safety rules, rejects temperature payloads, persists tracking/audit logs & photo uploads, and exports CSV', async () => {
  const os = await import('node:os');
  const path = await import('node:path');
  const fs = await import('node:fs');
  const http = await import('node:http');
  const { EcoNovaStore } = await import('../server/store.ts');
  const { createApiApp } = await import('../server.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-test-'));
  const tmpDb = path.join(tmpDir, 'db.json');
  const tmpUploads = path.join(tmpDir, 'uploads');
  const store = new EcoNovaStore(tmpDb);
  const app = createApiApp(store, tmpUploads);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const extractSessionCookie = (res: Response): string => {
    const rawCookies =
      typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
        ? (res.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : [res.headers.get('set-cookie') ?? ''];
    const match = rawCookies
      .map((entry) => entry.match(/econova_session=[^;]+/)?.[0])
      .find(Boolean);
    assert.ok(match, 'Expected econova_session cookie in Set-Cookie response');
    return match!;
  };

  try {
    // 1. Health & bootstrap checks + unauthenticated guards
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { status: string };
    assert.equal(health.status, 'ok');

    const bootRes = await fetch(`${baseUrl}/api/auth/bootstrap-status`);
    assert.equal(bootRes.status, 200);
    const bootJson = (await bootRes.json()) as { hasUsers: boolean };
    assert.equal(bootJson.hasUsers, false);

    const unauthListingRes = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Should Fail 401' }),
    });
    assert.equal(unauthListingRes.status, 401);

    const unauthAuditRes = await fetch(`${baseUrl}/api/audit-logs`);
    assert.equal(unauthAuditRes.status, 401);

    // 1b. Register initial Admin user, block post-bootstrap Admin self-registration, verify Donor RBAC
    const adminRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Likhith Admin',
        email: 'admin@econova.local',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        role: 'admin',
        organization: 'EcoNova HQ',
      }),
    });
    assert.equal(adminRegRes.status, 201);
    const adminCookie = extractSessionCookie(adminRegRes);

    const secondAdminAttemptRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Blocked Admin',
        email: 'blocked-admin@econova.local',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        role: 'admin',
      }),
    });
    assert.equal(secondAdminAttemptRes.status, 403);

    const donorRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Bhimavaram Donor',
        email: 'donor@econova.local',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        role: 'donor',
      }),
    });
    assert.equal(donorRegRes.status, 201);
    const donorCookie = extractSessionCookie(donorRegRes);

    const donorResetRes = await fetch(`${baseUrl}/api/reset`, {
      method: 'POST',
      headers: { Cookie: donorCookie, 'X-Requested-With': 'EcoNovaClient' },
    });
    assert.equal(donorResetRes.status, 403);

    const donorTrackRes = await fetch(`${baseUrl}/api/tracking/ECO-2026-1047/status`, {
      method: 'PATCH',
      headers: {
        Cookie: donorCookie,
        'X-Requested-With': 'EcoNovaClient',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        nextStatus: 'In Transit / Picked Up',
        location: 'Unauthorized Donor Attempt',
      }),
    });
    assert.equal(donorTrackRes.status, 403);

    const adminJsonHeaders = {
      Cookie: adminCookie,
      'X-Requested-With': 'EcoNovaClient',
      'Content-Type': 'application/json',
    };

    // 2. Reject temperature field injection
    const tempRes = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        donorName: 'Saffron Table Bistro',
        donorType: 'Restaurant',
        title: 'Soup Batch',
        category: 'cooked-meals',
        quantityValue: 20,
        quantityUnit: 'meals',
        location: '412 Elm Ave',
        pickupWindow: 'Today 16:00',
        preparedHoursAgo: 1,
        checklistVerified: true,
        temperature: '4C',
      }),
    });
    assert.equal(tempRes.status, 400);

    // 3. Reject missing checklist confirmation
    const unverifiedRes = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        donorName: 'Saffron Table Bistro',
        donorType: 'Restaurant',
        title: 'Soup Batch',
        category: 'cooked-meals',
        quantityValue: 20,
        quantityUnit: 'meals',
        location: '412 Elm Ave',
        pickupWindow: 'Today 16:00',
        preparedHoursAgo: 1,
        checklistVerified: false,
      }),
    });
    assert.equal(unverifiedRes.status, 400);

    // 4. Create valid listing -> Claim -> Picked Up -> Delivered
    const createRes = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        donorName: 'Saffron Table Bistro',
        donorType: 'Restaurant',
        title: 'Roasted Veg Lentil Bowls',
        category: 'cooked-meals',
        quantityValue: 25,
        quantityUnit: 'meals',
        location: '412 Elm Ave',
        pickupWindow: 'Today 16:00',
        preparedHoursAgo: 1,
        checklistVerified: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as { listing: FoodListing };
    assert.equal(createdJson.listing.maxSafeHours, 4);

    const claimRes = await fetch(`${baseUrl}/api/listings/${createdJson.listing.id}/claim`, {
      method: 'PATCH',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        receiverId: 'rec-1',
        scheduledPickupTime: 'Within 45 minutes',
      }),
    });
    assert.equal(claimRes.status, 200);

    const pickRes = await fetch(`${baseUrl}/api/listings/${createdJson.listing.id}/status`, {
      method: 'PATCH',
      headers: adminJsonHeaders,
      body: JSON.stringify({ nextStatus: 'Picked Up' }),
    });
    assert.equal(pickRes.status, 200);

    const delivRes = await fetch(`${baseUrl}/api/listings/${createdJson.listing.id}/status`, {
      method: 'PATCH',
      headers: adminJsonHeaders,
      body: JSON.stringify({ nextStatus: 'Delivered' }),
    });
    assert.equal(delivRes.status, 200);
    const delivJson = (await delivRes.json()) as { createdRecord?: { pathway: string } };
    assert.equal(delivJson.createdRecord?.pathway, 'Food Donation');

    // 5. Fallback reroute expired listing FD-1051 -> Pathway 2
    const rerouteRes = await fetch(`${baseUrl}/api/listings/FD-1051/reroute-biogas`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-Requested-With': 'EcoNovaClient' },
    });
    assert.equal(rerouteRes.status, 201);
    const rerouteJson = (await rerouteRes.json()) as {
      removedListingId: string;
      wasteRequest: { id: string; sourceListingId?: string };
    };
    assert.equal(rerouteJson.removedListingId, 'FD-1051');
    assert.equal(rerouteJson.wasteRequest.sourceListingId, 'FD-1051');

    // 6. Advance rerouted waste batch to Biogas Verified
    for (const nextStatus of ['Collected', 'Processing', 'Biogas Verified']) {
      const stepRes = await fetch(
        `${baseUrl}/api/waste-requests/${rerouteJson.wasteRequest.id}/status`,
        {
          method: 'PATCH',
          headers: adminJsonHeaders,
          body: JSON.stringify({ nextStatus }),
        }
      );
      assert.equal(stepRes.status, 200);
    }

    // 7. Filtered CSV export (authenticated)
    const csvRes = await fetch(`${baseUrl}/api/records/export?pathway=Waste-to-Biogas`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.match(csvText, /Date,Record ID,Pathway/);
    assert.match(csvText, /Waste-to-Biogas/);
    assert.equal(csvText.includes('Food Donation'), false);

    // 8. Tracking endpoints: list, lookup, 404, status update, CSV export
    const trkListRes = await fetch(`${baseUrl}/api/tracking`);
    assert.equal(trkListRes.status, 200);

    const trkNotFoundRes = await fetch(`${baseUrl}/api/tracking/ECO-9999-0000`);
    assert.equal(trkNotFoundRes.status, 404);

    const trkGetRes = await fetch(`${baseUrl}/api/tracking/ECO-2026-1047`);
    assert.equal(trkGetRes.status, 200);
    const trkGetJson = (await trkGetRes.json()) as {
      trackingItem: { trackingId: string; status: string };
    };
    assert.equal(trkGetJson.trackingItem.trackingId, 'ECO-2026-1047');

    const trkPatchRes = await fetch(`${baseUrl}/api/tracking/ECO-2026-1047/status`, {
      method: 'PATCH',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        nextStatus: 'In Transit / Picked Up',
        location: 'JP Road Checkpoint',
        note: 'Sealed trays picked up by NGO driver.',
        updatedByRole: 'NGO Receiver',
      }),
    });
    assert.equal(trkPatchRes.status, 200);
    const trkPatchJson = (await trkPatchRes.json()) as {
      trackingItem: { status: string; timeline: { location: string }[] };
    };
    assert.equal(trkPatchJson.trackingItem.status, 'In Transit / Picked Up');
    assert.equal(trkPatchJson.trackingItem.timeline.at(-1)?.location, 'JP Road Checkpoint');

    const trkCsvRes = await fetch(`${baseUrl}/api/tracking/export`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(trkCsvRes.status, 200);
    const trkCsvText = await trkCsvRes.text();
    assert.match(trkCsvText, /Tracking ID,Linked ID,Pathway,Title/);
    assert.match(trkCsvText, /ECO-2026-1047/);

    // 9. Photo upload endpoint: magic-byte validation + safe serving
    const validPngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const validForm = new FormData();
    validForm.append('photos', new Blob([validPngHeader], { type: 'image/png' }), 'crate.png');
    validForm.append('captions', JSON.stringify(['Sealed crate check']));

    const uploadOkRes = await fetch(`${baseUrl}/api/uploads`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-Requested-With': 'EcoNovaClient' },
      body: validForm,
    });
    assert.equal(uploadOkRes.status, 201);
    const uploadOkJson = (await uploadOkRes.json()) as {
      photos: { url: string; caption?: string }[];
    };
    assert.equal(uploadOkJson.photos.length, 1);
    assert.equal(uploadOkJson.photos[0].caption, 'Sealed crate check');

    const serveRes = await fetch(`${baseUrl}${uploadOkJson.photos[0].url}`);
    assert.equal(serveRes.status, 200);
    assert.equal(serveRes.headers.get('x-content-type-options'), 'nosniff');

    const badForm = new FormData();
    badForm.append('photos', new Blob([Buffer.from('not-an-image-bytes')], { type: 'image/png' }), 'fake.png');
    const badUploadRes = await fetch(`${baseUrl}/api/uploads`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-Requested-With': 'EcoNovaClient' },
      body: badForm,
    });
    assert.equal(badUploadRes.status, 400);

    // 9b. Audit logs contain lifecycle actions
    const auditListRes = await fetch(`${baseUrl}/api/audit-logs`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(auditListRes.status, 200);
    const auditListJson = (await auditListRes.json()) as {
      auditLogs: { action: string }[];
    };
    const actions = new Set(auditListJson.auditLogs.map((a) => a.action));
    assert.ok(actions.has('LISTING_CREATED'));
    assert.ok(actions.has('REROUTED_TO_BIOGAS'));
    assert.ok(actions.has('TRACKING_STATUS_UPDATED'));

    // 10. Reset demo data (Admin only) & verify DEMO_DATA_RESET audit entry
    const resetRes = await fetch(`${baseUrl}/api/reset`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-Requested-With': 'EcoNovaClient' },
    });
    assert.equal(resetRes.status, 200);
    const resetJson = (await resetRes.json()) as {
      auditLogs?: { action: string }[];
    };
    assert.ok(resetJson.auditLogs?.some((entry) => entry.action === 'DEMO_DATA_RESET'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('10. Haversine distance utility accurately calculates proximity, formatting, and route interpolation', () => {
  const same = haversineDistanceKm(BHIMAVARAM_CENTER, BHIMAVARAM_CENTER);
  assert.equal(same, 0);

  const nearby = haversineDistanceKm(BHIMAVARAM_CENTER, { lat: 16.5484, lng: 81.5186 });
  assert.ok(nearby > 0.3 && nearby < 0.7);
  assert.match(formatDistance(nearby), /m$/);
  assert.equal(formatDistance(2.45), '2.5 km');

  const mid = interpolatePosition({ lat: 16.54, lng: 81.52 }, { lat: 16.56, lng: 81.54 }, 0.5);
  assert.equal(mid.lat, 16.55);
  assert.equal(mid.lng, 81.53);
  assert.ok(estimateTravelMinutes(5) >= 5);
});

test('11. Smart routing engine recommends nearest NGO/biogas plant, bundles stops, and derives 4-digit handoff OTP', async () => {
  const {
    recommendNearestReceiver,
    recommendNearestBiogasFacility,
    buildMultiStopBundles,
  } = await import('../src/utils/smartRouting.ts');
  const { deriveFallbackOtp } = await import('../src/components/HandoffVerificationModal.tsx');

  const recMatch = recommendNearestReceiver(INITIAL_FOOD_LISTINGS[0], INITIAL_RECEIVERS);
  assert.ok(recMatch);
  assert.ok(recMatch.receiver.verified);
  assert.ok(recMatch.distanceKm >= 0);
  assert.ok(recMatch.etaMinutes >= 2);

  const biogasMatch = recommendNearestBiogasFacility(
    BHIMAVARAM_CENTER,
    40,
    'Expired Cooked Food',
    INITIAL_BIOGAS_FACILITIES
  );
  assert.ok(biogasMatch);
  assert.ok(biogasMatch.facility.availableCapacityKg >= 40);

  const bundle = buildMultiStopBundles(INITIAL_TRACKING_ITEMS, BHIMAVARAM_CENTER);
  assert.ok(bundle.stops.length >= 1);
  assert.ok(bundle.totalDistanceKm >= 0);

  const otpA = deriveFallbackOtp('ECO-2026-1047');
  const otpB = deriveFallbackOtp('ECO-2026-1047');
  assert.match(otpA, /^[0-9]{4}$/);
  assert.equal(otpA, otpB);
});

test('12. Cloud SQL Drizzle schema and Firebase Admin verifier enforce relational tables without temperature fields', async () => {
  const { getTableColumns } = await import('drizzle-orm');
  const schema = await import('../src/db/schema.ts');
  const { adminAuth } = await import('../src/lib/firebase-admin.ts');

  assert.ok(adminAuth);
  const allColumns = [
    ...Object.keys(getTableColumns(schema.users)),
    ...Object.keys(getTableColumns(schema.passwordResets)),
    ...Object.keys(getTableColumns(schema.foodListings)),
    ...Object.keys(getTableColumns(schema.wasteRequests)),
    ...Object.keys(getTableColumns(schema.donationRecords)),
    ...Object.keys(getTableColumns(schema.trackingItems)),
    ...Object.keys(getTableColumns(schema.auditLogs)),
  ]
    .join(',')
    .toLowerCase();

  assert.ok(allColumns.includes('uid'));
  assert.ok(allColumns.includes('maxsafe'));
  assert.equal(/temp|thermometer|celsius|fahrenheit|cold.?chain|refrigerat/.test(allColumns), false);
});

test('13. Server Gemini AI endpoints require auth, reject thermal queries, never fake responses, and isolate @google/genai from src/', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');

  // Verify no client-side file imports @google/genai or reads GEMINI_API_KEY
  const walkSrc = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkSrc(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  for (const file of walkSrc(path.resolve(process.cwd(), 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(content.includes('@google/genai'), false, `Client file ${file} must not import @google/genai`);
    assert.equal(content.includes('GEMINI_API_KEY'), false, `Client file ${file} must not reference GEMINI_API_KEY`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-ai-test-'));
  const store = new EcoNovaStore(path.join(tmpDir, 'db.json'));
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const prevKey = process.env.GEMINI_API_KEY;
  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Unauthenticated AI requests must return 401
    const unauthGround = await fetch(`${baseUrl}/api/ai/grounded-advisor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'Bhimavaram food NGOs', mode: 'search' }),
    });
    assert.equal(unauthGround.status, 401);

    const unauthDecision = await fetch(`${baseUrl}/api/ai/decision-triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Biryani batch', category: 'Cooked Meals' }),
    });
    assert.equal(unauthDecision.status, 401);

    // Register test user
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'AI Tester',
        email: 'aitester@econova.org',
        role: 'donor',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(regRes.status, 201);
    const cookie = regRes.headers.get('set-cookie')?.split(';')[0] ?? '';

    // Policy check blocks thermal queries even before calling upstream Gemini
    const thermalRes = await fetch(`${baseUrl}/api/ai/grounded-advisor`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        'X-Requested-With': 'EcoNovaClient',
      },
      body: JSON.stringify({ query: 'What thermometer celsius target should we log?', mode: 'search' }),
    });
    assert.equal(thermalRes.status, 400);

    // Missing GEMINI_API_KEY surfaces explicit 503 error (never mocked/simulated AI result)
    delete process.env.GEMINI_API_KEY;
    const missingKeyRes = await fetch(`${baseUrl}/api/ai/decision-triage`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        'X-Requested-With': 'EcoNovaClient',
      },
      body: JSON.stringify({ title: 'Vegetable Biryani', category: 'Cooked Meals' }),
    });
    assert.equal(missingKeyRes.status, 503);
    const missingKeyJson = (await missingKeyRes.json()) as { error?: string };
    assert.match(missingKeyJson.error ?? '', /GEMINI_API_KEY/i);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('14. ECO NOVA AI Layer endpoints enforce auth, validation, zero-temperature policy, and explicit 503 when key is absent', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-ai-layer-test-'));
  const store = new EcoNovaStore(path.join(tmpDir, 'db.json'));
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const prevKey = process.env.GEMINI_API_KEY;
  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. All 5 new AI Layer endpoints require auth
    for (const endpoint of [
      '/api/ai/chat',
      '/api/ai/analyze-photo',
      '/api/ai/recommend',
      '/api/ai/summarize',
      '/api/ai/smart-search',
    ]) {
      const r = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(r.status, 401, `${endpoint} should require authentication`);
    }

    // 2. Register user
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'ECO NOVA Tester',
        email: 'econova-layer@econova.org',
        role: 'donor',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(regRes.status, 201);
    const cookie = regRes.headers.get('set-cookie')?.split(';')[0] ?? '';
    const authHeaders = {
      'Content-Type': 'application/json',
      Cookie: cookie,
      'X-Requested-With': 'EcoNovaClient',
    };

    // 3. Reject thermal policy terms across chat, recommend, and smart search
    const thermalChat = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'What celsius thermometer value do we need?', history: [] }),
    });
    assert.equal(thermalChat.status, 400);

    const thermalRecommend = await fetch(`${baseUrl}/api/ai/recommend`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        entry: { title: 'Cold-chain probe batch', category: 'cooked-meals' },
        candidates: {},
      }),
    });
    assert.equal(thermalRecommend.status, 400);

    const thermalSearch = await fetch(`${baseUrl}/api/ai/smart-search`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ query: 'show pickups with fahrenheit temperature under 4' }),
    });
    assert.equal(thermalSearch.status, 400);

    // 4. Reject invalid payloads
    const badPhoto = await fetch(`${baseUrl}/api/ai/analyze-photo`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ photoUrl: '/api/uploads/../../etc/passwd' }),
    });
    assert.equal(badPhoto.status, 400);

    const emptyChat = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: '   ', history: [] }),
    });
    assert.equal(emptyChat.status, 400);

    // 5. Missing GEMINI_API_KEY surfaces explicit 503 (never mocked/fake outputs)
    delete process.env.GEMINI_API_KEY;
    const missingChat = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'How many meals were saved?', history: [] }),
    });
    assert.equal(missingChat.status, 503);

    const missingSummary = await fetch(`${baseUrl}/api/ai/summarize`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ scope: 'dashboard', metricsSnapshot: { totalMealsSaved: 100 } }),
    });
    assert.equal(missingSummary.status, 503);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('15. Smart Waste Platform end-to-end: booking, duplicate guard, driver assign, verified EcoPoints once, complaints, impact analytics, and waste-scan 503 guard', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-platform-e2e-'));
  const store = new EcoNovaStore(path.join(tmpDir, 'db.json'));
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const prevKey = process.env.GEMINI_API_KEY;
  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Register admin (first user in fresh store becomes admin) and customer
    const adminReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'Platform Admin',
        email: 'platform-admin@econova.org',
        role: 'admin',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(adminReg.status, 201);
    const adminCookie = adminReg.headers.get('set-cookie')?.split(';')[0] ?? '';

    const custReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'Ravi Kumar',
        email: 'ravi@econova.org',
        role: 'donor',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(custReg.status, 201);
    const custCookie = custReg.headers.get('set-cookie')?.split(';')[0] ?? '';

    const adminHeaders = { 'Content-Type': 'application/json', Cookie: adminCookie, 'X-Requested-With': 'EcoNovaClient' };
    const custHeaders = { 'Content-Type': 'application/json', Cookie: custCookie, 'X-Requested-With': 'EcoNovaClient' };

    // 2. Customer creates a smart booking
    const pickupDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const bookingPayload = {
      wasteCategory: 'Plastic',
      estimatedQtyKg: 6.5,
      segregated: true,
      pickupAddress: '12-4-9 Main Road, Bhimavaram',
      serviceArea: 'Bhimavaram Central',
      pickupDate,
      timeSlot: '08:00 - 10:00',
      customerPhone: '+91 98765 00011',
    };
    const bookRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify(bookingPayload),
    });
    assert.equal(bookRes.status, 201);
    const bookJson = (await bookRes.json()) as { booking: { id: string; status: string } };
    assert.match(bookJson.booking.id, /^BK-\d{4}-\d{4}(-[A-F0-9]{4})?$/);
    const bookingId = bookJson.booking.id;

    // 3. Duplicate booking for same user + date + slot is blocked with 409
    const dupRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify(bookingPayload),
    });
    assert.equal(dupRes.status, 409);

    // 4. Customer cannot access admin reports overview (403)
    const forbiddenRep = await fetch(`${baseUrl}/api/reports/overview`, { headers: custHeaders });
    assert.equal(forbiddenRep.status, 403);

    // 5. Admin creates driver & assigns to booking
    const drvRes = await fetch(`${baseUrl}/api/drivers`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        fullName: 'Suresh EV Driver',
        phone: '+91 98765 11122',
        vehicleNumber: 'AP-37-EV-2026',
        vehicleType: 'Electric Waste Van',
        zone: 'Bhimavaram Central',
        active: true,
        status: 'Available',
      }),
    });
    assert.equal(drvRes.status, 201);
    const drvJson = (await drvRes.json()) as { driver: { id: string } };

    const assignRes = await fetch(`${baseUrl}/api/bookings/${bookingId}/assign-driver`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ driverId: drvJson.driver.id }),
    });
    assert.equal(assignRes.status, 200);

    // 6. Complete booking -> awards EcoPoints exactly once
    const completeRes1 = await fetch(`${baseUrl}/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        status: 'Completed',
        trackingStage: 'Collection completed',
        actualQuantityKg: 8,
        note: 'Verified weight at collection',
      }),
    });
    assert.equal(completeRes1.status, 200);
    const completeJson1 = (await completeRes1.json()) as { awardedTransaction?: { points: number } };
    assert.ok(completeJson1.awardedTransaction && completeJson1.awardedTransaction.points > 0);
    const firstPoints = completeJson1.awardedTransaction.points;

    // Duplicate completion must NOT credit points again
    const completeRes2 = await fetch(`${baseUrl}/api/bookings/${bookingId}/status`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'Completed', trackingStage: 'Collection completed', actualQuantityKg: 8 }),
    });
    assert.equal(completeRes2.status, 200);
    const completeJson2 = (await completeRes2.json()) as { awardedTransaction?: { points: number } };
    assert.equal(completeJson2.awardedTransaction, undefined);

    const ecoRes = await fetch(`${baseUrl}/api/ecopoints`, { headers: custHeaders });
    assert.equal(ecoRes.status, 200);
    const ecoJson = (await ecoRes.json()) as { totalPoints: number; transactions: unknown[] };
    assert.equal(ecoJson.totalPoints, firstPoints);
    assert.equal(ecoJson.transactions.length, 1);

    // 7. Complaint submit -> admin resolve -> customer rate
    const compRes = await fetch(`${baseUrl}/api/complaints`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({
        category: 'Delayed Collection',
        bookingId,
        description: 'Driver arrived 20 minutes after slot start.',
      }),
    });
    assert.equal(compRes.status, 201);
    const compJson = (await compRes.json()) as { complaint: { id: string } };
    assert.match(compJson.complaint.id, /^CMP-\d{4}-\d{4}(-[A-F0-9]{4})?$/);

    const resolveRes = await fetch(`${baseUrl}/api/complaints/${compJson.complaint.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        status: 'Resolved',
        priority: 'Normal',
        adminResponse: 'Apologies for the traffic delay — we have logged it.',
      }),
    });
    assert.equal(resolveRes.status, 200);

    const rateRes = await fetch(`${baseUrl}/api/complaints/${compJson.complaint.id}/rate`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({ rating: 5, feedback: 'Prompt support!' }),
    });
    assert.equal(rateRes.status, 200);

    // 8. Impact analytics reflects real 8 kg completed plastic pickup
    const impactRes = await fetch(`${baseUrl}/api/impact`);
    assert.equal(impactRes.status, 200);
    const impactJson = (await impactRes.json()) as {
      measured: { totalWasteKg: number; recyclableKg: number; completedCollections: number };
    };
    assert.equal(impactJson.measured.totalWasteKg, 8);
    assert.equal(impactJson.measured.recyclableKg, 8);
    assert.equal(impactJson.measured.completedCollections, 1);

    // 9. Waste scanner returns 503 when GEMINI_API_KEY is absent (no fake classifications)
    delete process.env.GEMINI_API_KEY;
    const scanRes = await fetch(`${baseUrl}/api/ai/waste-scan`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({
        imageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      }),
    });
    assert.equal(scanRes.status, 503);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('16. EcoNova AI Voice Assistant enforces auth, zero secret leakage, fake-phone rejection, opt-out blocking, explicit 503 without Exotel/Gemini creds, and fail-closed webhook signing', async () => {
  const crypto = await import('node:crypto');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');

  // 1. Verify no client-side file references Exotel/Gemini secrets or prohibited thermal terms
  const walkSrc = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkSrc(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  for (const file of walkSrc(path.resolve(process.cwd(), 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    for (const forbidden of [
      'EXOTEL_API_KEY',
      'EXOTEL_API_TOKEN',
      'EXOTEL_WEBHOOK_SECRET',
      'GEMINI_API_KEY',
      '@google/genai',
    ]) {
      assert.equal(content.includes(forbidden), false, `Client file ${file} must not reference ${forbidden}`);
    }
    assert.equal(
      /thermometer|fahrenheit|celsius|cold.?chain/i.test(content),
      false,
      `Client file ${file} must not contain thermal terminology`
    );
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-voice-test-'));
  const store = new EcoNovaStore(path.join(tmpDir, 'db.json'));
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const savedEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    EXOTEL_API_KEY: process.env.EXOTEL_API_KEY,
    EXOTEL_API_TOKEN: process.env.EXOTEL_API_TOKEN,
    EXOTEL_SID: process.env.EXOTEL_SID,
    EXOTEL_CALLER_ID: process.env.EXOTEL_CALLER_ID,
    EXOTEL_APP_URL: process.env.EXOTEL_APP_URL,
    EXOTEL_WEBHOOK_SECRET: process.env.EXOTEL_WEBHOOK_SECRET,
  };

  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.EXOTEL_API_KEY;
    delete process.env.EXOTEL_API_TOKEN;
    delete process.env.EXOTEL_SID;
    delete process.env.EXOTEL_CALLER_ID;
    delete process.env.EXOTEL_APP_URL;
    delete process.env.EXOTEL_WEBHOOK_SECRET;

    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 2. Unauthenticated requests must return 401
    for (const [method, endpoint] of [
      ['GET', '/api/voice/status'],
      ['GET', '/api/voice/consent'],
      ['GET', '/api/voice/calls'],
      ['POST', '/api/voice/calls/test'],
      ['POST', '/api/voice/tts'],
    ] as const) {
      const r = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        body: method === 'POST' ? JSON.stringify({}) : undefined,
      });
      assert.equal(r.status, 401, `${method} ${endpoint} should require auth`);
    }

    // 3. Unsigned webhook must fail closed (401)
    const unsignedWebhook = await fetch(`${baseUrl}/api/voice/webhooks/exotel/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ CallSid: 'sid-test', Status: 'completed', Duration: 18 }),
    });
    assert.equal(unsignedWebhook.status, 401);

    // Register admin (first user) and customer
    const adminReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'Voice Admin',
        email: 'voice-admin@econova.org',
        role: 'admin',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(adminReg.status, 201);
    const adminCookie = adminReg.headers.get('set-cookie')?.split(';')[0] ?? '';

    const custReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'Lakshmi Devi',
        email: 'lakshmi@econova.org',
        role: 'donor',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(custReg.status, 201);
    const custCookie = custReg.headers.get('set-cookie')?.split(';')[0] ?? '';

    const adminHeaders = { 'Content-Type': 'application/json', Cookie: adminCookie, 'X-Requested-With': 'EcoNovaClient' };
    const custHeaders = { 'Content-Type': 'application/json', Cookie: custCookie, 'X-Requested-With': 'EcoNovaClient' };

    // 4. GET /api/voice/status exposes booleans only and zero secret keys
    const statusRes = await fetch(`${baseUrl}/api/voice/status`, { headers: adminHeaders });
    assert.equal(statusRes.status, 200);
    const statusRaw = await statusRes.text();
    const statusJson = JSON.parse(statusRaw) as {
      exotelConfigured: boolean;
      geminiVoiceConfigured: boolean;
      webhookSecretConfigured: boolean;
    };
    assert.equal(statusJson.exotelConfigured, false);
    assert.equal(statusJson.geminiVoiceConfigured, false);
    assert.equal(statusJson.webhookSecretConfigured, false);
    assert.equal(/apiKey|apiToken|webhookSecret":/i.test(statusRaw), false);

    // 5. Reject fake/placeholder phone numbers on consent save
    for (const fakePhone of ['9876543210', '0000000000', '1234567890']) {
      const badPhoneRes = await fetch(`${baseUrl}/api/voice/consent`, {
        method: 'PATCH',
        headers: custHeaders,
        body: JSON.stringify({ phone: fakePhone, preferredLanguage: 'te', voiceCallConsent: true }),
      });
      assert.equal(badPhoneRes.status, 400, `Fake phone ${fakePhone} must be rejected`);
    }

    // 6. Save valid E.164 phone, Telugu language, and explicit consent
    const goodConsentRes = await fetch(`${baseUrl}/api/voice/consent`, {
      method: 'PATCH',
      headers: custHeaders,
      body: JSON.stringify({
        phone: '+919440281937',
        preferredLanguage: 'te',
        voiceCallConsent: true,
        allowBookingConfirmation: true,
        allowReminders: true,
        allowDriverAlerts: true,
        allowSurveys: true,
        allowCallRecording: false,
        optedOut: false,
      }),
    });
    assert.equal(goodConsentRes.status, 200);
    const goodConsentJson = (await goodConsentRes.json()) as {
      preferences: { preferredLanguage: string; voiceCallConsent: boolean; phone: string };
    };
    assert.equal(goodConsentJson.preferences.preferredLanguage, 'te');
    assert.equal(goodConsentJson.preferences.voiceCallConsent, true);

    // 7. Booking succeeds honestly with voiceCall.status === 'provider-unconfigured' (never simulated success)
    const pickupDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const bookRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({
        wasteCategory: 'Food waste',
        estimatedQtyKg: 4,
        segregated: true,
        pickupAddress: '24-1-8 Juvvalapalem Road, Bhimavaram',
        serviceArea: 'Bhimavaram Central',
        pickupDate,
        timeSlot: '08:00 - 10:00',
        customerPhone: '+919440281937',
      }),
    });
    assert.equal(bookRes.status, 201);
    const bookJson = (await bookRes.json()) as {
      booking: { id: string; voiceConfirmationStatus?: string };
      voiceCall?: { callId?: string; status: string };
    };
    assert.equal(bookJson.booking.voiceConfirmationStatus, 'provider-unconfigured');
    assert.equal(bookJson.voiceCall?.status, 'provider-unconfigured');
    assert.ok(bookJson.voiceCall?.callId);

    // 8. Admin test call returns explicit 503 when Exotel credentials are absent and logs blocked-unconfigured
    const testCallRes = await fetch(`${baseUrl}/api/voice/calls/test`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        phone: '+919440281937',
        language: 'en',
      }),
    });
    assert.equal(testCallRes.status, 503);

    const callsListRes = await fetch(`${baseUrl}/api/voice/calls`, { headers: adminHeaders });
    assert.equal(callsListRes.status, 200);
    const callsListJson = (await callsListRes.json()) as {
      calls: { isTestCall: boolean; status: string }[];
    };
    assert.ok(callsListJson.calls.some((c) => c.isTestCall && c.status === 'blocked-unconfigured'));

    // 9. TTS returns explicit 503 when GEMINI_API_KEY is absent (no fake audio)
    const ttsRes = await fetch(`${baseUrl}/api/voice/tts`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({ text: 'Hello from EcoNova', language: 'en' }),
    });
    assert.equal(ttsRes.status, 503);

    // 10. Opt-out forces consent=false and blocks admin trigger with 403
    const optOutRes = await fetch(`${baseUrl}/api/voice/consent`, {
      method: 'PATCH',
      headers: custHeaders,
      body: JSON.stringify({ optedOut: true, voiceCallConsent: true }),
    });
    assert.equal(optOutRes.status, 200);
    const optOutJson = (await optOutRes.json()) as {
      preferences: { optedOut: boolean; voiceCallConsent: boolean };
    };
    assert.equal(optOutJson.preferences.optedOut, true);
    assert.equal(optOutJson.preferences.voiceCallConsent, false);

    const blockedTriggerRes = await fetch(`${baseUrl}/api/voice/calls/trigger`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        bookingId: bookJson.booking.id,
        callType: 'appointment-reminder',
      }),
    });
    assert.equal(blockedTriggerRes.status, 403);

    // 11. Webhook signature check: reject invalid secret/HMAC, accept valid HMAC-SHA256
    process.env.EXOTEL_WEBHOOK_SECRET = 'test-webhook-secret-value-12345';
    const webhookBody = JSON.stringify({
      CallSid: 'NON-EXISTENT-SID-CHECK',
      Status: 'completed',
      CallDuration: '24',
    });

    const badSigRes = await fetch(`${baseUrl}/api/voice/webhooks/exotel/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-exotel-signature': 'invalid-hmac-signature',
      },
      body: webhookBody,
    });
    assert.equal(badSigRes.status, 401);

    const validSig = crypto
      .createHmac('sha256', process.env.EXOTEL_WEBHOOK_SECRET)
      .update(webhookBody)
      .digest('hex');

    const goodSigRes = await fetch(`${baseUrl}/api/voice/webhooks/exotel/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-exotel-signature': validSig,
      },
      body: webhookBody,
    });
    // Signature passes auth (returns 404 for unknown CallSid or 200 if ignored; never 401)
    assert.notEqual(goodSigRes.status, 401);
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('17. Advanced multilingual AI voice calling supports TE/HI/TA/KN/EN, saves registration language, handles unsupported-language fallback, and escalates repeated unclear speech to human support', async () => {
  const crypto = await import('node:crypto');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');
  const { buildOpeningDisclosure, buildLanguageSelectionPrompt } = await import('../server/exotel.ts');

  // 1. All 5 languages have native-script opening disclosures without thermal terms
  for (const lang of ['te', 'hi', 'ta', 'kn', 'en'] as const) {
    const d = buildOpeningDisclosure({
      language: lang,
      callType: 'booking-confirmation',
      customerName: 'Ananya',
      bookingId: 'BK-2026-1001',
      pickupDate: '2026-12-20',
      timeSlot: '08:00 - 10:00',
      recordingAllowed: false,
    });
    assert.ok(d.length > 20, `Disclosure missing for ${lang}`);
    assert.equal(/temperature|celsius|fahrenheit|thermometer/i.test(d), false);
  }
  assert.match(buildLanguageSelectionPrompt('french'), /Telugu/i);
  assert.match(buildLanguageSelectionPrompt('french'), /Tamil/i);
  assert.match(buildLanguageSelectionPrompt('french'), /Kannada/i);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-multilang-voice-'));
  const store = new EcoNovaStore(path.join(tmpDir, 'db.json'));
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const savedSecret = process.env.EXOTEL_WEBHOOK_SECRET;
  try {
    process.env.EXOTEL_WEBHOOK_SECRET = 'multilang-webhook-secret-999';
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 2. Register customer selecting Tamil ('ta') during sign-up
    const regTa = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'Karthik Rajan',
        email: 'karthik@econova.org',
        role: 'donor',
        preferredLanguage: 'ta',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(regTa.status, 201);
    const regTaJson = (await regTa.json()) as { preferredLanguage?: string };
    assert.equal(regTaJson.preferredLanguage, 'ta');
    const custCookie = regTa.headers.get('set-cookie')?.split(';')[0] ?? '';
    const custHeaders = { 'Content-Type': 'application/json', Cookie: custCookie, 'X-Requested-With': 'EcoNovaClient' };

    // 3. Verify saved preference persisted as 'ta'
    const getConsentRes = await fetch(`${baseUrl}/api/voice/consent`, { headers: custHeaders });
    assert.equal(getConsentRes.status, 200);
    const getConsentJson = (await getConsentRes.json()) as { preferences: { preferredLanguage: string } };
    assert.equal(getConsentJson.preferences.preferredLanguage, 'ta');

    // 4. Switch customer preference to Kannada ('kn')
    const patchKn = await fetch(`${baseUrl}/api/voice/consent`, {
      method: 'PATCH',
      headers: custHeaders,
      body: JSON.stringify({ preferredLanguage: 'kn', phone: '+919440281937', voiceCallConsent: true }),
    });
    assert.equal(patchKn.status, 200);
    const patchKnJson = (await patchKn.json()) as { preferences: { preferredLanguage: string } };
    assert.equal(patchKnJson.preferences.preferredLanguage, 'kn');

    // 5. Unsupported language returns polite prompt asking customer to choose Telugu/Hindi/Tamil/Kannada/English
    const unsupportedConsent = await fetch(`${baseUrl}/api/voice/consent`, {
      method: 'PATCH',
      headers: custHeaders,
      body: JSON.stringify({ preferredLanguage: 'fr' }),
    });
    assert.equal(unsupportedConsent.status, 400);
    const unsupportedConsentJson = (await unsupportedConsent.json()) as { error?: string };
    assert.match(unsupportedConsentJson.error ?? '', /Telugu/i);
    assert.match(unsupportedConsentJson.error ?? '', /Kannada/i);

    const unsupportedTurn = await fetch(`${baseUrl}/api/voice/conversation/turn`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({ language: 'de', utterance: 'Hallo' }),
    });
    assert.equal(unsupportedTurn.status, 200);
    const unsupportedTurnJson = (await unsupportedTurn.json()) as {
      languageUnavailable?: boolean;
      replyText?: string;
    };
    assert.equal(unsupportedTurnJson.languageUnavailable, true);
    assert.match(unsupportedTurnJson.replyText ?? '', /Tamil/i);

    // 6. Verify /api/voice/status lists all 5 supported languages
    const statusRes = await fetch(`${baseUrl}/api/voice/status`, { headers: custHeaders });
    const statusJson = (await statusRes.json()) as { supportedLanguages: { code: string }[] };
    const codes = statusJson.supportedLanguages.map((l) => l.code);
    for (const c of ['te', 'hi', 'ta', 'kn', 'en']) {
      assert.ok(codes.includes(c), `Missing supported language ${c}`);
    }

    // 7. Create a booking (automatically logs a voice call in customer's preferred language 'kn')
    const pickupDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const bookRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({
        wasteCategory: 'Paper',
        estimatedQtyKg: 3,
        segregated: true,
        pickupAddress: '5-2-10 MG Road, Bhimavaram',
        serviceArea: 'Bhimavaram Central',
        pickupDate,
        timeSlot: '10:00 - 12:00',
        customerPhone: '+919440281937',
      }),
    });
    assert.equal(bookRes.status, 201);
    const bookJson = (await bookRes.json()) as {
      booking: { id: string };
      voiceCall?: { callId?: string };
    };
    const callId = bookJson.voiceCall?.callId ?? '';
    assert.ok(callId);

    // Confirm call inherited Kannada ('kn') automatically
    const callRes = await fetch(`${baseUrl}/api/voice/calls/${callId}`, { headers: custHeaders });
    assert.equal(callRes.status, 200);
    const callJson = (await callRes.json()) as { call: { language: string } };
    assert.equal(callJson.call.language, 'kn');

    // 8. Two consecutive unclear/empty speech turns via signed gather webhook -> retry in Kannada, then escalate to human support
    const postGather = async (bodyObj: Record<string, unknown>) => {
      const raw = JSON.stringify(bodyObj);
      const sig = crypto
        .createHmac('sha256', process.env.EXOTEL_WEBHOOK_SECRET!)
        .update(raw)
        .digest('hex');
      return fetch(`${baseUrl}/api/voice/webhooks/exotel/gather`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-exotel-signature': sig },
        body: raw,
      });
    };

    const unclear1 = await postGather({ CustomField: callId, SpeechResult: '' });
    assert.equal(unclear1.status, 200);
    const unclear1Json = (await unclear1.json()) as {
      unclearSpeech: boolean;
      escalateToHuman: boolean;
      consecutiveUnclearCount: number;
      language: string;
      replyText: string;
    };
    assert.equal(unclear1Json.unclearSpeech, true);
    assert.equal(unclear1Json.escalateToHuman, false);
    assert.equal(unclear1Json.consecutiveUnclearCount, 1);
    assert.equal(unclear1Json.language, 'kn');
    assert.match(unclear1Json.replyText, /ಕ್ಷಮಿಸಿ/);

    const unclear2 = await postGather({ CustomField: callId, SpeechResult: '' });
    assert.equal(unclear2.status, 200);
    const unclear2Json = (await unclear2.json()) as {
      unclearSpeech: boolean;
      escalateToHuman: boolean;
      consecutiveUnclearCount: number;
      intent: string;
      intentConfirmed: boolean;
    };
    assert.equal(unclear2Json.unclearSpeech, true);
    assert.equal(unclear2Json.escalateToHuman, true);
    assert.equal(unclear2Json.consecutiveUnclearCount, 2);
    assert.equal(unclear2Json.intent, 'human-handoff');
    assert.equal(unclear2Json.intentConfirmed, false);

    // Booking must NOT be marked confirmed/cancelled after unclear speech
    const bookingsAfter = await fetch(`${baseUrl}/api/bookings`, { headers: custHeaders });
    const bookingsAfterJson = (await bookingsAfter.json()) as {
      bookings: { id: string; status: string; voiceConfirmationStatus?: string }[];
    };
    const sameBooking = bookingsAfterJson.bookings.find((b) => b.id === bookJson.booking.id);
    assert.equal(sameBooking?.status, 'Pending');
    assert.notEqual(sameBooking?.voiceConfirmationStatus, 'confirmed');
  } finally {
    if (savedSecret === undefined) delete process.env.EXOTEL_WEBHOOK_SECRET;
    else process.env.EXOTEL_WEBHOOK_SECRET = savedSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('18. EcoNova AI Intelligence Center enforces safe deterministic math (zero eval), hides mock test answers mid-test, scores server-side, returns 503 for Gemini without key, and blocks thermal payloads', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');
  const {
    evaluateSafeArithmetic,
    solveDeterministicStructured,
    solveNumberSeries,
  } = await import('../server/reasoningEngine.ts');

  // 1. Safe parser precedence & zero eval
  assert.equal(evaluateSafeArithmetic('(10 + 5) * 2 - 4^2 / 4'), 26);
  assert.equal(evaluateSafeArithmetic('25% * 200'), 50);
  assert.throws(() => evaluateSafeArithmetic('process.exit(1)'));

  // 2. Deterministic solvers
  const pct = solveDeterministicStructured({ mode: 'percentage', params: { operation: 'percent-of', a: 15, b: 200 } });
  assert.equal(pct.finalAnswer, '30');
  const frac = solveDeterministicStructured({ mode: 'fraction', params: { n1: 1, d1: 2, n2: 1, d2: 3, op: '+' } });
  assert.match(frac.finalAnswer, /^5\/6/);
  const si = solveDeterministicStructured({ mode: 'interest', params: { interestType: 'simple', principal: 1000, rate: 10, time: 2 } });
  assert.match(si.finalAnswer, /SI = 200/);
  const tw = solveDeterministicStructured({ mode: 'time-work', params: { daysA: 6, daysB: 12 } });
  assert.equal(tw.finalAnswer, '4 days');
  const prob = solveDeterministicStructured({ mode: 'probability', params: { probMode: 'nCr', n: 5, r: 2 } });
  assert.equal(prob.finalAnswer, '10');

  // 3. Number series (arithmetic, geometric, squares, ambiguity detection)
  assert.equal(solveNumberSeries([2, 4, 8, 16])?.nextTerm, 32);
  assert.equal(solveNumberSeries([1, 4, 9, 16])?.nextTerm, 25);
  assert.equal(solveNumberSeries([2, 6, 12, 20, 30])?.nextTerm, 42);
  const fib = solveNumberSeries([1, 1, 2, 3, 5, 8]);
  assert.equal(fib?.nextTerm, 13);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-intel-test-'));
  const store = new EcoNovaStore(path.join(tmpDir, 'db.json'));
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const savedKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 4. Unauthenticated guard
    const unauth = await fetch(`${baseUrl}/api/intelligence/dashboard`);
    assert.equal(unauth.status, 401);

    // Register user (first user is admin)
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'Intel Tester',
        email: 'intel@econova.org',
        role: 'admin',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(reg.status, 201);
    const cookie = reg.headers.get('set-cookie')?.split(';')[0] ?? '';
    const headers = { 'Content-Type': 'application/json', Cookie: cookie, 'X-Requested-With': 'EcoNovaClient' };

    // 5. Offline deterministic math works via /api/intelligence/solve even without GEMINI_API_KEY
    const solveMath = await fetch(`${baseUrl}/api/intelligence/solve`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ question: '12 + 8 * 5', language: 'en' }),
    });
    assert.equal(solveMath.status, 200);
    const solveMathJson = (await solveMath.json()) as { solution: { finalAnswer: string; engine: string }; record: { id: string } };
    assert.equal(solveMathJson.solution.finalAnswer, '52');
    assert.equal(solveMathJson.solution.engine, 'deterministic');

    // 6. Bookmark toggle
    const bm = await fetch(`${baseUrl}/api/intelligence/history/${solveMathJson.record.id}/save`, {
      method: 'POST',
      headers,
    });
    assert.equal(bm.status, 200);
    const bmJson = (await bm.json()) as { record: { saved: boolean } };
    assert.equal(bmJson.record.saved, true);

    // 7. Strict zero-temperature guard
    const thermal = await fetch(`${baseUrl}/api/intelligence/solve`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ question: 'Convert 25 celsius temperature to fahrenheit' }),
    });
    assert.equal(thermal.status, 400);

    // 8. Question generator returns explicit 503 without GEMINI_API_KEY (never fake questions)
    const genRes = await fetch(`${baseUrl}/api/intelligence/generate-questions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ subject: 'Math', topic: 'Ratios', difficulty: 'Beginner', count: 3, types: ['mcq'] }),
    });
    assert.equal(genRes.status, 503);

    // 9. Mock test hides correctAnswer/explanation mid-test and scores server-side
    const pStore = app.locals.platformStore as import('../server/platformStore.ts').PlatformStore;
    const created = pStore.createGeneratedQuestionsAndTest({
      userId: (JSON.parse(await (await fetch(`${baseUrl}/api/auth/me`, { headers })).text()) as { user: { id: string } }).user.id,
      title: 'Aptitude Check',
      subject: 'Aptitude',
      topic: 'Percentages',
      difficulty: 'Beginner',
      durationMinutes: 5,
      drafts: [
        {
          subject: 'Aptitude',
          topic: 'Percentages',
          difficulty: 'Beginner',
          type: 'mcq',
          prompt: 'What is 20% of 150?',
          options: ['20', '25', '30', '35'],
          correctAnswer: '30',
          explanation: '0.20 × 150 = 30',
        },
        {
          subject: 'Aptitude',
          topic: 'Series',
          difficulty: 'Beginner',
          type: 'short-answer',
          prompt: 'Next in 3, 6, 9, 12, ?',
          correctAnswer: '15',
          explanation: 'Add 3 each step.',
        },
      ],
    });
    const publicTest = await fetch(`${baseUrl}/api/intelligence/mock-tests/${created.test.id}`, { headers });
    assert.equal(publicTest.status, 200);
    const publicText = await publicTest.text();
    assert.equal(publicText.includes('correctAnswer'), false, 'Correct answers must never leak mid-test');
    assert.equal(publicText.includes('explanation'), false, 'Explanations must never leak mid-test');

    const submitRes = await fetch(`${baseUrl}/api/intelligence/mock-tests/${created.test.id}/submit`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        timeTakenSec: 42,
        answers: [
          { questionId: created.questions[0].id, answer: '30' },
          { questionId: created.questions[1].id, answer: '14' },
        ],
      }),
    });
    assert.equal(submitRes.status, 201);
    const submitJson = (await submitRes.json()) as { attempt: { scorePct: number; correctCount: number; totalQuestions: number } };
    assert.equal(submitJson.attempt.correctCount, 1);
    assert.equal(submitJson.attempt.totalQuestions, 2);
    assert.equal(submitJson.attempt.scorePct, 50);

    // 10. Operational decisions read live EcoNova records
    const decRes = await fetch(`${baseUrl}/api/intelligence/decisions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'slot-availability', pickupDate: '2026-12-25' }),
    });
    assert.equal(decRes.status, 200);
    const decJson = (await decRes.json()) as { decision: { items: unknown[] } };
    assert.ok(decJson.decision.items.length > 0);
  } finally {
    if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = savedKey;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('19. EcoNova Next-Gen Ecosystem enforces honest IoT empty state, fail-closed telemetry auth, dumping report workflow, completed-booking certificates, honest payment status, and maintenance flags', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-nextgen-test-'));
  const store = new EcoNovaStore(path.join(tmpDir, 'db.json'));
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const savedIot = process.env.IOT_INGEST_KEY;
  const savedStripe = process.env.STRIPE_SECRET_KEY;
  const savedRazor = process.env.RAZORPAY_KEY_SECRET;
  try {
    process.env.IOT_INGEST_KEY = 'secret-iot-test-key-42';
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.RAZORPAY_KEY_SECRET;
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Unauthenticated telemetry fails closed (401)
    const unauthSnap = await fetch(`${baseUrl}/api/nextgen/snapshot`);
    assert.equal(unauthSnap.status, 401);
    const badIot = await fetch(`${baseUrl}/api/nextgen/bins/bin-x/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-iot-api-key': 'wrong' },
      body: JSON.stringify({ fillPct: 90, sourceDeviceId: 'dev-1' }),
    });
    assert.equal(badIot.status, 401);

    // Register admin
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'NextGen Admin',
        email: 'nextgen@econova.org',
        role: 'admin',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    const cookie = reg.headers.get('set-cookie')?.split(';')[0] ?? '';
    const headers = { 'Content-Type': 'application/json', Cookie: cookie, 'X-Requested-With': 'EcoNovaClient' };

    // 1. Register smart bin -> starts honestly in awaiting-data with zero fake readings
    const binRes = await fetch(`${baseUrl}/api/nextgen/bins`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        label: 'BIN-CENTRAL-01',
        locationName: 'Town Hall Plaza',
        serviceArea: 'Bhimavaram Central',
        wasteStream: 'Plastic',
        capacityLiters: 240,
        overflowThresholdPct: 80,
      }),
    });
    assert.equal(binRes.status, 201);
    const binJson = (await binRes.json()) as { bin: { id: string; status: string; recentReadings: unknown[] } };
    assert.equal(binJson.bin.status, 'awaiting-data');
    assert.equal(binJson.bin.recentReadings.length, 0);

    // 2. Real authenticated IoT push triggers overflow status
    const pushRes = await fetch(`${baseUrl}/api/nextgen/bins/${binJson.bin.id}/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-iot-api-key': 'secret-iot-test-key-42' },
      body: JSON.stringify({ fillPct: 88, weightKg: 14.5, batteryPct: 92, sourceDeviceId: 'esp32-th-01' }),
    });
    assert.equal(pushRes.status, 200);
    const pushJson = (await pushRes.json()) as { bin: { status: string; lastTelemetry: { fillPct: number } } };
    assert.equal(pushJson.bin.status, 'overflow');
    assert.equal(pushJson.bin.lastTelemetry.fillPct, 88);

    // 3. Illegal dumping report -> admin updates status to Cleaned Up
    const dmpRes = await fetch(`${baseUrl}/api/nextgen/dumping-reports`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'Canal road plastic pile',
        description: 'Approx 20 kg unsegregated waste',
        locationLabel: 'Canal Road Bridge',
        serviceArea: 'Bhimavaram Central',
        severity: 'High',
      }),
    });
    assert.equal(dmpRes.status, 201);
    const dmpJson = (await dmpRes.json()) as { report: { id: string; status: string } };
    assert.equal(dmpJson.report.status, 'Reported');

    const updDmp = await fetch(`${baseUrl}/api/nextgen/dumping-reports/${dmpJson.report.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'Cleaned Up', adminNote: 'Cleared by morning crew' }),
    });
    assert.equal(updDmp.status, 200);
    const updDmpJson = (await updDmp.json()) as { report: { status: string } };
    assert.equal(updDmpJson.report.status, 'Cleaned Up');

    // 4. Subscription honestly reports payment gateway not configured
    const subRes = await fetch(`${baseUrl}/api/nextgen/subscriptions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ planId: 'plan-household' }),
    });
    assert.equal(subRes.status, 201);
    const subJson = (await subRes.json()) as { subscription: { paymentStatus: string }; paymentGatewayConfigured: boolean };
    assert.equal(subJson.paymentGatewayConfigured, false);
    assert.equal(subJson.subscription.paymentStatus, 'pending-gateway-config');

    // 5. Maintenance predictive flag computed from real odometer reading
    const mntRes = await fetch(`${baseUrl}/api/nextgen/maintenance`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        vehicleNumber: 'AP37EV1001',
        driverName: 'Ramesh',
        odometerKm: 14800,
        serviceType: 'Brake inspection',
        nextServiceKm: 15000,
        nextServiceDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      }),
    });
    assert.equal(mntRes.status, 201);
    const mntJson = (await mntRes.json()) as { log: { predictiveFlag: string } };
    assert.equal(mntJson.log.predictiveFlag, 'due-soon');

    // 6. Corporate account + partner + campaign join + referral code
    const corpRes = await fetch(`${baseUrl}/api/nextgen/corporate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        companyName: 'GreenLeaf Hotels',
        industry: 'Hospitality',
        contactEmail: 'ops@greenleaf.example',
        contactPhone: '+919440281937',
        estimatedMonthlyKg: 800,
        locations: [{ name: 'HQ', address: 'MG Road', serviceArea: 'Bhimavaram Central', contactName: 'Priya', contactPhone: '+919440281937' }],
      }),
    });
    assert.equal(corpRes.status, 201);

    const campRes = await fetch(`${baseUrl}/api/nextgen/campaigns`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: 'Zero Plastic Week', description: 'Divert plastic bottles', serviceArea: 'Bhimavaram Central', targetKg: 100, rewardPoints: 50 }),
    });
    assert.equal(campRes.status, 201);
    const campJson = (await campRes.json()) as { campaign: { id: string } };

    const joinRes = await fetch(`${baseUrl}/api/nextgen/campaigns/${campJson.campaign.id}/join`, { method: 'POST', headers });
    assert.equal(joinRes.status, 200);
    const joinJson = (await joinRes.json()) as { campaign: { participantIds: string[] } };
    assert.equal(joinJson.campaign.participantIds.length, 1);

    // 7. Certificate rejects non-completed booking honestly
    const bookRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        wasteCategory: 'Plastic',
        estimatedQtyKg: 6,
        segregated: true,
        pickupAddress: '10 Main Road',
        serviceArea: 'Bhimavaram Central',
        pickupDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        timeSlot: '08:00 - 10:00',
      }),
    });
    const bookJson = (await bookRes.json()) as { booking: { id: string } };
    const certFail = await fetch(`${baseUrl}/api/nextgen/certificates`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ bookingId: bookJson.booking.id, partnerName: 'EcoPartner' }),
    });
    assert.equal(certFail.status, 400);

    // Snapshot includes referral code
    const snapRes = await fetch(`${baseUrl}/api/nextgen/snapshot`, { headers });
    const snapJson = (await snapRes.json()) as { snapshot: { referral: { referralCode: string } } };
    assert.match(snapJson.snapshot.referral.referralCode, /^ECO-[A-F0-9]{6}$/);
  } finally {
    if (savedIot === undefined) delete process.env.IOT_INGEST_KEY;
    else process.env.IOT_INGEST_KEY = savedIot;
    if (savedStripe === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = savedStripe;
    if (savedRazor === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = savedRazor;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('20. P0 Smart Meal Allocation: 80 meals split across NGOs (35 + 20 -> 25 remaining), prevents duplicates/over-allocation/races, enforces food safety & expiry, restores released meals, and persists to disk', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-alloc-test-'));
  const dbPath = path.join(tmpDir, 'econova-db.json');
  const uploadsDir = path.join(tmpDir, 'uploads');
  const store = new EcoNovaStore(dbPath);
  const app = createApiApp(store, uploadsDir, { enableSql: false });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Register Admin first (bootstrap admin), then Donor (cannot allocate)
    const adminReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'EcoNova Admin',
        email: 'gullapudilikhith46@gmail.com',
        role: 'admin',
        password: 'StrongPassword#2026',
        confirmPassword: 'StrongPassword#2026',
      }),
    });
    assert.equal(adminReg.status, 201);
    const adminCookie = adminReg.headers.get('set-cookie')?.split(';')[0] ?? '';

    const donorReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Donor Chef',
        email: 'donor-alloc@econova.example',
        role: 'donor',
        password: 'StrongPassword#2026',
        confirmPassword: 'StrongPassword#2026',
      }),
    });
    assert.equal(donorReg.status, 201);
    const donorCookie = donorReg.headers.get('set-cookie')?.split(';')[0] ?? '';
    const adminHeaders = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EcoNovaClient',
      Cookie: adminCookie,
    };
    const donorHeaders = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EcoNovaClient',
      Cookie: donorCookie,
    };

    // 1. Food safety validation: unverified checklist blocked
    const unsafeCreate = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: donorHeaders,
      body: JSON.stringify({
        donorName: 'Test Kitchen',
        donorType: 'Catering Kitchen',
        title: '80 Veg Biryani Meal Boxes',
        category: 'cooked-meals',
        quantityValue: 80,
        quantityUnit: 'meals',
        location: '10 MG Road, Bhimavaram',
        preparedHoursAgo: 0.5,
        pickupWindow: 'Today, 17:00 – 19:00',
        checklistVerified: false,
      }),
    });
    assert.equal(unsafeCreate.status, 400);

    // 2. Create safety-verified 80-meal listing
    const createRes = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: donorHeaders,
      body: JSON.stringify({
        donorName: 'Saffron Table Bistro',
        donorType: 'Restaurant',
        title: '80 Fresh Vegetable Meal Packs',
        category: 'cooked-meals',
        quantityValue: 80,
        quantityUnit: 'meals',
        location: '10 MG Road, Bhimavaram',
        neighborhood: 'Bhimavaram Central',
        preparedHoursAgo: 0.5,
        pickupWindow: 'Today, 17:00 – 19:00',
        checklistVerified: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const { listing: createdListing } = (await createRes.json()) as { listing: FoodListing };
    assert.equal(createdListing.estimatedMeals, 80);
    assert.equal(createdListing.remainingMeals, 80);
    assert.equal(createdListing.allocatedMeals, 0);

    // 3. RBAC: Donor cannot allocate meals
    const donorAlloc = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
      method: 'POST',
      headers: donorHeaders,
      body: JSON.stringify({
        receiverId: 'rec-1',
        requestedMeals: 10,
        scheduledPickupTime: 'Within 45 minutes',
      }),
    });
    assert.equal(donorAlloc.status, 403);

    // 4. Expiry validation: expired listing FD-1051 cannot be allocated
    const expiredAlloc = await fetch(`${baseUrl}/api/listings/FD-1051/allocations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        receiverId: 'rec-1',
        requestedMeals: 5,
        scheduledPickupTime: 'Within 45 minutes',
      }),
    });
    assert.equal(expiredAlloc.status, 400);

    // 5. Strict temperature policy still enforced on allocation endpoint
    const tempAlloc = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        receiverId: 'rec-1',
        requestedMeals: 10,
        scheduledPickupTime: 'Within 45 minutes',
        notes: 'keep at 4 celsius',
      }),
    });
    assert.equal(tempAlloc.status, 400);

    // 6. Core Example: 80 meals -> NGO A (rec-1) allocates 35 -> remaining 45
    const allocARes = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        receiverId: 'rec-1',
        requestedMeals: 35,
        scheduledPickupTime: 'Today, 17:30 – 19:00',
        idempotencyKey: 'idem-ngo-a-35',
      }),
    });
    assert.equal(allocARes.status, 201);
    const allocAJson = (await allocARes.json()) as {
      allocation: { id: string; allocatedMeals: number };
      totalMeals: number;
      allocatedMeals: number;
      remainingMeals: number;
      listing: FoodListing;
    };
    assert.equal(allocAJson.totalMeals, 80);
    assert.equal(allocAJson.allocatedMeals, 35);
    assert.equal(allocAJson.remainingMeals, 45);
    assert.equal(allocAJson.listing.status, 'Listed');

    // 7. Duplicate protection: same idempotencyKey blocked (409)
    const dupIdemRes = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        receiverId: 'rec-2',
        requestedMeals: 10,
        scheduledPickupTime: 'Today, 17:30 – 19:00',
        idempotencyKey: 'idem-ngo-a-35',
      }),
    });
    assert.equal(dupIdemRes.status, 409);

    // 8. Duplicate protection: same NGO + same slot blocked (409)
    const dupSlotRes = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        receiverId: 'rec-1',
        requestedMeals: 10,
        scheduledPickupTime: 'Today, 17:30 – 19:00',
      }),
    });
    assert.equal(dupSlotRes.status, 409);

    // 9. Core Example: NGO B (rec-2) allocates 20 -> remaining 25 (allocated 55)
    const allocBRes = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        receiverId: 'rec-2',
        requestedMeals: 20,
        scheduledPickupTime: 'Today, 17:30 – 19:00',
      }),
    });
    assert.equal(allocBRes.status, 201);
    const allocBJson = (await allocBRes.json()) as {
      allocation: { id: string };
      allocatedMeals: number;
      remainingMeals: number;
    };
    assert.equal(allocBJson.allocatedMeals, 55);
    assert.equal(allocBJson.remainingMeals, 25);

    // 10. Over-allocation prevented: requesting 30 when only 25 remain -> 409
    const overRes = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        receiverId: 'rec-3',
        requestedMeals: 30,
        scheduledPickupTime: 'Today, 17:30 – 19:00',
      }),
    });
    assert.equal(overRes.status, 409);

    // 11. Reroute guard: cannot reroute non-expired listing with active NGO allocations (409)
    const rerouteBlocked = await fetch(`${baseUrl}/api/listings/${createdListing.id}/reroute-biogas`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(rerouteBlocked.status, 409);

    // 12. Concurrent race check: two simultaneous requests of 20 meals when 25 remain -> exactly 1 succeeds, 1 fails (409)
    const [race1, race2] = await Promise.all([
      fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          receiverId: 'rec-3',
          requestedMeals: 20,
          scheduledPickupTime: 'Today, 17:30 – 19:00',
        }),
      }),
      fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          receiverId: 'rec-4',
          requestedMeals: 20,
          scheduledPickupTime: 'Today, 17:30 – 19:00',
        }),
      }),
    ]);
    const raceStatuses = [race1.status, race2.status].sort();
    assert.deepEqual(raceStatuses, [201, 409]);

    const afterRace = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations`, {
      headers: adminHeaders,
    });
    const afterRaceJson = (await afterRace.json()) as {
      allocatedMeals: number;
      remainingMeals: number;
      allocations: { id: string; receiverId: string; status: string }[];
    };
    assert.equal(afterRaceJson.allocatedMeals, 75);
    assert.equal(afterRaceJson.remainingMeals, 5);

    // 13. Cancel NGO B's 20-meal allocation -> remaining restored from 5 to 25
    const cancelRes = await fetch(
      `${baseUrl}/api/listings/${createdListing.id}/allocations/${allocBJson.allocation.id}/status`,
      {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ nextStatus: 'Cancelled' }),
      }
    );
    assert.equal(cancelRes.status, 200);
    const cancelJson = (await cancelRes.json()) as { allocatedMeals: number; remainingMeals: number };
    assert.equal(cancelJson.allocatedMeals, 55);
    assert.equal(cancelJson.remainingMeals, 25);

    // 14. Atomic batch split: over-allocated batch (20 + 15 = 35 > 25) rejected with ZERO mutation
    const badBatch = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations/batch`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        scheduledPickupTime: 'Tomorrow, 09:00 – 10:30',
        requests: [
          { receiverId: 'rec-2', requestedMeals: 20 },
          { receiverId: 'rec-1', requestedMeals: 15 },
        ],
      }),
    });
    assert.equal(badBatch.status, 409);

    // Valid batch split (15 + 10 = 25) -> remaining becomes 0 and listing transitions to 'Matched'
    const winnerRec = afterRaceJson.allocations.find(
      (a) => (a.receiverId === 'rec-3' || a.receiverId === 'rec-4') && a.status === 'Allocated'
    )!;
    const loserRecId = winnerRec.receiverId === 'rec-3' ? 'rec-4' : 'rec-3';
    const goodBatch = await fetch(`${baseUrl}/api/listings/${createdListing.id}/allocations/batch`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        scheduledPickupTime: 'Tomorrow, 09:00 – 10:30',
        idempotencyKey: 'batch-final-25',
        requests: [
          { receiverId: 'rec-2', requestedMeals: 15 },
          { receiverId: loserRecId, requestedMeals: 10 },
        ],
      }),
    });
    assert.equal(goodBatch.status, 201);
    const goodBatchJson = (await goodBatch.json()) as {
      allocatedMeals: number;
      remainingMeals: number;
      listing: FoodListing;
    };
    assert.equal(goodBatchJson.allocatedMeals, 80);
    assert.equal(goodBatchJson.remainingMeals, 0);
    assert.equal(goodBatchJson.listing.status, 'Matched');

    // 15. Per-allocation delivery records exact mealsCount without double counting
    const pickA = await fetch(
      `${baseUrl}/api/listings/${createdListing.id}/allocations/${allocAJson.allocation.id}/status`,
      { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ nextStatus: 'Picked Up' }) }
    );
    assert.equal(pickA.status, 200);
    const delivA = await fetch(
      `${baseUrl}/api/listings/${createdListing.id}/allocations/${allocAJson.allocation.id}/status`,
      { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ nextStatus: 'Delivered' }) }
    );
    assert.equal(delivA.status, 200);
    const delivAJson = (await delivA.json()) as { createdRecord?: { mealsCount: number } };
    assert.equal(delivAJson.createdRecord?.mealsCount, 35);

    // 16. Persistence across fresh EcoNovaStore reload from disk
    const reloaded = new EcoNovaStore(dbPath);
    const reloadedSummary = reloaded.getListingAllocations(createdListing.id);
    assert.equal(reloadedSummary.totalMeals, 80);
    assert.equal(reloadedSummary.allocatedMeals, 80);
    assert.equal(reloadedSummary.remainingMeals, 0);
    assert.equal(
      reloadedSummary.allocations.find((a) => a.id === allocAJson.allocation.id)?.status,
      'Delivered'
    );
    assert.equal(
      reloadedSummary.allocations.find((a) => a.id === allocBJson.allocation.id)?.status,
      'Cancelled'
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('21. NGO Receiver Portal end-to-end: registration, doc review, verification gate, partial approval, OTP delivery mismatch, distribution bounds, RBAC, isolation, CSV export, and persistence', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');
  const { NgoStore } = await import('../server/ngoStore.ts');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-ngo-test-'));
  const dbPath = path.join(tmpDir, 'db.json');
  const ngoDbPath = path.join(tmpDir, 'ngo-db.json');
  const store = new EcoNovaStore(dbPath);
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;
    const csrf = { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' };

    // 1. Register admin first, then donor
    const adminReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: csrf,
      body: JSON.stringify({
        fullName: 'NGO Admin',
        email: 'ngo-admin@econova.org',
        role: 'admin',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(adminReg.status, 201);
    const adminCookie = adminReg.headers.get('set-cookie')?.split(';')[0] ?? '';
    const adminHeaders = { ...csrf, Cookie: adminCookie };

    const donorReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: csrf,
      body: JSON.stringify({
        fullName: 'Donor Hotel',
        email: 'ngo-donor@econova.org',
        role: 'donor',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(donorReg.status, 201);
    const donorCookie = donorReg.headers.get('set-cookie')?.split(';')[0] ?? '';
    const donorHeaders = { ...csrf, Cookie: donorCookie };

    // Create a fresh safe 80-meal listing
    const createListingRes = await fetch(`${baseUrl}/api/listings`, {
      method: 'POST',
      headers: donorHeaders,
      body: JSON.stringify({
        donorName: 'Grand Pavilion Kitchen',
        donorType: 'Restaurant',
        title: 'Fresh Dal Tadka & Rice Trays',
        category: 'cooked-meals',
        quantityValue: 80,
        quantityUnit: 'meals',
        estimatedMeals: 80,
        location: 'JP Road, Bhimavaram',
        neighborhood: 'JP Road',
        distanceKm: 1.8,
        preparedHoursAgo: 0.5,
        pickupWindow: 'Today, 18:00 – 20:00',
        checklistVerified: true,
        notes: 'Vegetarian, sealed steel trays',
        coords: { lat: 16.5449, lng: 81.5212 },
      }),
    });
    assert.equal(createListingRes.status, 201);
    const { listing } = (await createListingRes.json()) as { listing: FoodListing };

    // 2. Invalid registration (missing city/address) returns 400 and does NOT leak an orphan user
    const badReg = await fetch(`${baseUrl}/api/ngo/register`, {
      method: 'POST',
      headers: csrf,
      body: JSON.stringify({
        organizationName: 'Incomplete Trust',
        registrationNumber: 'INC-2026-001',
        contactPerson: 'Tester',
        officialEmail: 'incomplete@ngo.org',
        phone: '9876543210',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(badReg.status, 400);
    assert.equal(store.findUserByEmail('incomplete@ngo.org'), undefined);

    // 3. Valid NGO #1 registration -> Pending verification
    const ngoPayload = {
      organizationName: 'Hope Meals Foundation',
      registrationNumber: 'AP-NGO-2026-101',
      organizationType: 'NGO',
      contactPerson: 'Asha Reddy',
      officialEmail: 'hope@ngo.org',
      phone: '9876543210',
      address: '14-2 Main Road',
      city: 'Bhimavaram',
      district: 'West Godavari',
      state: 'Andhra Pradesh',
      postalCode: '534201',
      operatingAreas: ['JP Road', 'Bhimavaram Central'],
      dailyMealCapacity: 200,
      storageFacilities: 'Clean covered steel containers',
      transportationFacilities: 'Dedicated van',
      password: 'Password123',
      confirmPassword: 'Password123',
    };
    const ngo1Reg = await fetch(`${baseUrl}/api/ngo/register`, {
      method: 'POST',
      headers: csrf,
      body: JSON.stringify(ngoPayload),
    });
    assert.equal(ngo1Reg.status, 201);
    const ngo1Cookie = ngo1Reg.headers.get('set-cookie')?.split(';')[0] ?? '';
    const ngo1Headers = { ...csrf, Cookie: ngo1Cookie };
    const { ngo: ngo1 } = (await ngo1Reg.json()) as { ngo: { id: string; verificationStatus: string } };
    assert.equal(ngo1.verificationStatus, 'Pending verification');

    // Duplicate email (409) & duplicate reg number (409)
    const dupEmail = await fetch(`${baseUrl}/api/ngo/register`, {
      method: 'POST',
      headers: csrf,
      body: JSON.stringify({ ...ngoPayload, registrationNumber: 'AP-NGO-2026-999' }),
    });
    assert.equal(dupEmail.status, 409);

    const dupRegNo = await fetch(`${baseUrl}/api/ngo/register`, {
      method: 'POST',
      headers: csrf,
      body: JSON.stringify({ ...ngoPayload, officialEmail: 'hope2@ngo.org' }),
    });
    assert.equal(dupRegNo.status, 409);

    // Zero-temperature policy enforced on NGO registration
    const tempReg = await fetch(`${baseUrl}/api/ngo/register`, {
      method: 'POST',
      headers: csrf,
      body: JSON.stringify({
        ...ngoPayload,
        officialEmail: 'temp@ngo.org',
        registrationNumber: 'AP-TEMP-01',
        storageFacilities: 'Refrigerated cold-chain at 4°C',
      }),
    });
    assert.equal(tempReg.status, 400);

    // 4. Register NGO #2 for cross-NGO isolation check
    const ngo2Reg = await fetch(`${baseUrl}/api/ngo/register`, {
      method: 'POST',
      headers: csrf,
      body: JSON.stringify({
        ...ngoPayload,
        organizationName: 'Care Kitchen Trust',
        registrationNumber: 'AP-NGO-2026-202',
        officialEmail: 'care@ngo.org',
      }),
    });
    assert.equal(ngo2Reg.status, 201);
    const ngo2Cookie = ngo2Reg.headers.get('set-cookie')?.split(';')[0] ?? '';
    const ngo2Headers = { ...csrf, Cookie: ngo2Cookie };

    // 5. Document upload advances Pending verification -> Under review
    const docRes = await fetch(`${baseUrl}/api/ngo/documents`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        type: 'registration-certificate',
        fileName: 'reg-cert.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        url: 'data:application/pdf;base64,JVBERi0xLjQK',
      }),
    });
    assert.equal(docRes.status, 201);
    const docJson = (await docRes.json()) as { ngo: { verificationStatus: string } };
    assert.equal(docJson.ngo.verificationStatus, 'Under review');

    // 6. Unverified NGO blocked from requesting donations (403)
    const blockedReq = await fetch(`${baseUrl}/api/ngo/requests`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        listingId: listing.id,
        requestedMeals: 30,
        safetyAcknowledged: true,
      }),
    });
    assert.equal(blockedReq.status, 403);

    // Non-admin blocked from /api/admin/ngos (403)
    const nonAdminList = await fetch(`${baseUrl}/api/admin/ngos`, { headers: ngo1Headers });
    assert.equal(nonAdminList.status, 403);

    // 7. Reject without mandatory reason fails (400)
    const badReject = await fetch(`${baseUrl}/api/admin/ngos/${ngo1.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'Rejected', reason: '' }),
    });
    assert.equal(badReject.status, 400);

    // Admin verifies NGO #1
    const verifyRes = await fetch(`${baseUrl}/api/admin/ngos/${ngo1.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'Verified' }),
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = (await verifyRes.json()) as { ngo: { verificationStatus: string } };
    assert.equal(verifyJson.ngo.verificationStatus, 'Verified');

    // 8. Marketplace excludes expired listing FD-1051
    const marketRes = await fetch(`${baseUrl}/api/ngo/marketplace?pageSize=50`, {
      headers: ngo1Headers,
    });
    assert.equal(marketRes.status, 200);
    const marketJson = (await marketRes.json()) as { items: { id: string }[] };
    assert.equal(marketJson.items.some((i) => i.id === 'FD-1051'), false);
    assert.equal(marketJson.items.some((i) => i.id === listing.id), true);

    // 9. Safety acknowledgement mandatory (400) & over-allocation blocked (409)
    const noAck = await fetch(`${baseUrl}/api/ngo/requests`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        listingId: listing.id,
        requestedMeals: 30,
        safetyAcknowledged: false,
      }),
    });
    assert.equal(noAck.status, 400);

    const overReq = await fetch(`${baseUrl}/api/ngo/requests`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        listingId: listing.id,
        requestedMeals: 120,
        safetyAcknowledged: true,
      }),
    });
    assert.equal(overReq.status, 409);

    // 10. Submit valid request (50 meals) & duplicate blocked (409)
    const reqRes = await fetch(`${baseUrl}/api/ngo/requests`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        listingId: listing.id,
        requestedMeals: 50,
        requiredPickupDate: new Date().toISOString().slice(0, 10),
        preferredPickupTime: '18:30',
        pickupMethod: 'NGO Self-Pickup',
        transportationAvailable: true,
        beneficiariesCount: 50,
        safetyAcknowledged: true,
      }),
    });
    assert.equal(reqRes.status, 201);
    const { request: createdReq } = (await reqRes.json()) as { request: { id: string; status: string } };
    assert.equal(createdReq.status, 'Pending');

    const dupReq = await fetch(`${baseUrl}/api/ngo/requests`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        listingId: listing.id,
        requestedMeals: 10,
        safetyAcknowledged: true,
      }),
    });
    assert.equal(dupReq.status, 409);

    // 11. Admin partially approves 35 of 50 -> remaining drops 80 -> 45 + creates pickup with 4-digit OTP
    const reviewRes = await fetch(`${baseUrl}/api/ngo/requests/${createdReq.id}/review`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        decision: 'partial',
        approvedMeals: 35,
        reviewNote: 'Sharing remaining 45 with nearby kitchen',
      }),
    });
    assert.equal(reviewRes.status, 200);
    const reviewJson = (await reviewRes.json()) as {
      request: { status: string; approvedMeals: number };
      pickup: { id: string; pickupRef: string; handoverOtp: string; expectedMeals: number };
      remainingMeals: number;
    };
    assert.equal(reviewJson.request.status, 'Partially Approved');
    assert.equal(reviewJson.request.approvedMeals, 35);
    assert.equal(reviewJson.remainingMeals, 45);
    assert.match(reviewJson.pickup.pickupRef, /^PU-\d{4}-/);
    assert.match(reviewJson.pickup.handoverOtp, /^\d{4}$/);

    // 12. Cross-NGO isolation: NGO #2 cannot mutate NGO #1's pickup
    const crossPickup = await fetch(`${baseUrl}/api/ngo/pickups/${reviewJson.pickup.id}/status`, {
      method: 'PATCH',
      headers: ngo2Headers,
      body: JSON.stringify({ status: 'Awaiting pickup' }),
    });
    assert.equal(crossPickup.status, 403);

    // 13. Advance pickup status
    const advRes = await fetch(`${baseUrl}/api/ngo/pickups/${reviewJson.pickup.id}/status`, {
      method: 'PATCH',
      headers: ngo1Headers,
      body: JSON.stringify({ status: 'Driver assigned', assignedDriverName: 'Kiran', assignedVehicleNumber: 'AP-37-1111' }),
    });
    assert.equal(advRes.status, 200);

    // 14. Wrong OTP rejected (400)
    const badOtp = await fetch(`${baseUrl}/api/ngo/pickups/${reviewJson.pickup.id}/confirm-delivery`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        otpCode: reviewJson.pickup.handoverOtp === '0000' ? '9999' : '0000',
        actualReceivedMeals: 35,
        conditionStatus: 'Good / Intact',
        authorizedReceiverName: 'Asha Reddy',
      }),
    });
    assert.equal(badOtp.status, 400);

    // 15. Valid OTP with quantity mismatch (33 vs 35) -> DCN receipt + auto-created discrepancy
    const confirmRes = await fetch(`${baseUrl}/api/ngo/pickups/${reviewJson.pickup.id}/confirm-delivery`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        otpCode: reviewJson.pickup.handoverOtp,
        actualReceivedMeals: 33,
        conditionStatus: 'Good / Intact',
        authorizedReceiverName: 'Asha Reddy',
        notes: 'Two trays short during handover count',
      }),
    });
    assert.equal(confirmRes.status, 201);
    const confirmJson = (await confirmRes.json()) as {
      confirmation: { id: string; confirmationRef: string; actualReceivedMeals: number };
      discrepancy?: { id: string; type: string; expectedMeals: number; actualMeals: number };
    };
    assert.match(confirmJson.confirmation.confirmationRef, /^DCN-\d{4}-/);
    assert.equal(confirmJson.confirmation.actualReceivedMeals, 33);
    assert.ok(confirmJson.discrepancy, 'Mismatch should auto-create a discrepancy');
    assert.equal(confirmJson.discrepancy!.type, 'quantity-mismatch');

    // 16. Distribution exceeding confirmed received (34 > 33) rejected (400)
    const overDist = await fetch(`${baseUrl}/api/ngo/distributions`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        deliveryConfirmationId: confirmJson.confirmation.id,
        distributionDate: new Date().toISOString().slice(0, 10),
        quantityDistributedMeals: 34,
        estimatedMealPortions: 34,
        distributionLocation: 'Railway Station Shelter',
        beneficiaryGroup: 'Community meal beneficiaries',
        staffMemberName: 'Asha Reddy',
      }),
    });
    assert.equal(overDist.status, 400);

    // Valid distribution (20 meals -> 13 remaining)
    const goodDist = await fetch(`${baseUrl}/api/ngo/distributions`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        deliveryConfirmationId: confirmJson.confirmation.id,
        distributionDate: new Date().toISOString().slice(0, 10),
        quantityDistributedMeals: 20,
        estimatedMealPortions: 24,
        distributionLocation: 'Railway Station Shelter',
        beneficiaryGroup: 'Daily wage families',
        staffMemberName: 'Asha Reddy',
      }),
    });
    assert.equal(goodDist.status, 201);
    const distJson = (await goodDist.json()) as {
      distribution: { quantityRemainingAfterMeals: number };
    };
    assert.equal(distJson.distribution.quantityRemainingAfterMeals, 13);

    // Cross-NGO isolation: NGO #2 cannot record distribution using NGO #1's delivery
    const crossDist = await fetch(`${baseUrl}/api/ngo/distributions`, {
      method: 'POST',
      headers: ngo2Headers,
      body: JSON.stringify({
        deliveryConfirmationId: confirmJson.confirmation.id,
        quantityDistributedMeals: 1,
        distributionLocation: 'Elsewhere',
        beneficiaryGroup: 'Other',
      }),
    });
    assert.equal(crossDist.status, 404);

    // 17. Staff management & owner protection
    const addStaffRes = await fetch(`${baseUrl}/api/ngo/staff`, {
      method: 'POST',
      headers: ngo1Headers,
      body: JSON.stringify({
        fullName: 'Ravi Volunteer',
        email: 'ravi-staff@hope.org',
        phone: '9000011111',
        role: 'Distribution Manager',
      }),
    });
    assert.equal(addStaffRes.status, 201);
    const { staff } = (await addStaffRes.json()) as { staff: { id: string; role: string }[] };
    const owner = staff.find((s) => s.role === 'NGO Owner')!;
    const deactivateOwner = await fetch(`${baseUrl}/api/ngo/staff/${owner.id}`, {
      method: 'PATCH',
      headers: ngo1Headers,
      body: JSON.stringify({ active: false }),
    });
    assert.equal(deactivateOwner.status, 400);

    // 18. CSV exports work
    const ngoCsv = await fetch(`${baseUrl}/api/ngo/reports/export.csv`, { headers: ngo1Headers });
    assert.equal(ngoCsv.status, 200);
    assert.match(await ngoCsv.text(), /DCN-\d{4}-/);

    const adminCsv = await fetch(`${baseUrl}/api/admin/ngos/export.csv`, { headers: adminHeaders });
    assert.equal(adminCsv.status, 200);
    assert.match(await adminCsv.text(), /Hope Meals Foundation/);

    // 19. Persistence across fresh NgoStore reload from disk
    const persisted = new NgoStore(ngoDbPath);
    assert.equal(persisted.getNgoById(ngo1.id)?.verificationStatus, 'Verified');
    assert.equal(persisted.listDistributions(ngo1.id)[0]?.quantityRemainingAfterMeals, 13);
    assert.equal(persisted.listDiscrepancies(ngo1.id).length, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('22. Exotel subdomain normalization, hostname validation, config diagnostics, and outbound URL guard', async () => {
  const {
    normalizeExotelSubdomain,
    isValidExotelSubdomain,
    validateExotelConfig,
    isExotelConfigured,
    initiateExotelCall,
  } = await import('../server/exotel.ts');

  // 1. Normalization handles protocols, casing, quotes, whitespace, userinfo, ports, paths, trailing slashes/dots
  assert.equal(normalizeExotelSubdomain(undefined), 'api.exotel.com');
  assert.equal(normalizeExotelSubdomain('   '), 'api.exotel.com');
  assert.equal(normalizeExotelSubdomain('  HTTPS://api.in.exotel.com/  '), 'api.in.exotel.com');
  assert.equal(
    normalizeExotelSubdomain('"https://api.exotel.com/v1/Accounts/xyz/Calls/connect.json"'),
    'api.exotel.com'
  );
  assert.equal(normalizeExotelSubdomain('https://mykey:mytoken@api.in.exotel.com:443/'), 'api.in.exotel.com');
  assert.equal(normalizeExotelSubdomain('@api.in.exotel.com./'), 'api.in.exotel.com');
  // Path with @ must NOT trick normalization into extracting a valid Exotel host
  assert.equal(normalizeExotelSubdomain('https://evil.com/user@api.exotel.com'), 'evil.com');

  // 2. Strict Exotel hostname validation
  assert.equal(isValidExotelSubdomain('api.in.exotel.com'), true);
  assert.equal(isValidExotelSubdomain('api.exotel.com'), true);
  assert.equal(isValidExotelSubdomain('evil.com'), false);
  assert.equal(isValidExotelSubdomain('evil-exotel.com'), false);
  assert.equal(isValidExotelSubdomain('api..exotel.com'), false);
  assert.equal(isValidExotelSubdomain('my_exotel_subdomain'), false);

  // 3. Config validation catches missing vars, placeholders, bad caller ID, invalid subdomain without leaking secrets
  const secretToken = 'SUPER_SECRET_TOKEN_XYZ_12345';
  const badResult = validateExotelConfig({
    apiKey: 'YOUR_API_KEY',
    apiToken: secretToken,
    subdomain: 'evil-exotel.com',
    sid: '',
    callerId: 'not-a-phone',
    appUrl: '',
    webhookSecret: '',
    dltEntityId: '',
    allowRecording: false,
    quietStart: '09:00',
    quietEnd: '21:00',
  });
  assert.equal(badResult.valid, false);
  assert.deepEqual(badResult.missing, ['EXOTEL_SID']);
  assert.equal(badResult.issues.some((i) => i.includes('EXOTEL_API_KEY')), true);
  assert.equal(badResult.issues.some((i) => i.includes('EXOTEL_CALLER_ID')), true);
  assert.equal(badResult.issues.some((i) => i.includes('EXOTEL_SUBDOMAIN')), true);
  assert.equal(JSON.stringify(badResult).includes(secretToken), false);
  assert.equal(
    isExotelConfigured({
      apiKey: 'validkey',
      apiToken: 'validtoken',
      subdomain: 'evil-exotel.com',
      sid: 'validsid',
      callerId: '08040001111',
      appUrl: '',
      webhookSecret: '',
      dltEntityId: '',
      allowRecording: false,
      quietStart: '09:00',
      quietEnd: '21:00',
    }),
    false
  );

  // 4. initiateExotelCall URL construction and error guards (mocked fetch, restored in finally)
  const envKeys = [
    'EXOTEL_SID',
    'EXOTEL_API_KEY',
    'EXOTEL_API_TOKEN',
    'EXOTEL_SUBDOMAIN',
    'EXOTEL_CALLER_ID',
  ] as const;
  const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let fetchCalls = 0;

  try {
    // 4a. Missing creds throws 503 naming missing env vars without calling fetch
    for (const k of envKeys) delete process.env[k];
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error('fetch should not be called');
    }) as typeof fetch;

    await assert.rejects(
      () =>
        initiateExotelCall({
          toE164: '+919876543210',
          callRecordId: 'call-test-missing',
          statusCallbackUrl: 'https://example.com/status',
          recordingAllowed: false,
        }),
      (err: unknown) => {
        const e = err as { statusCode?: number; message?: string };
        assert.equal(e.statusCode, 503);
        assert.match(e.message ?? '', /EXOTEL_SID/);
        assert.match(e.message ?? '', /EXOTEL_API_KEY/);
        assert.match(e.message ?? '', /EXOTEL_API_TOKEN/);
        assert.match(e.message ?? '', /EXOTEL_CALLER_ID/);
        return true;
      }
    );
    assert.equal(fetchCalls, 0);

    // 4b. Invalid subdomain throws 500 with exact hostname error without calling fetch
    process.env.EXOTEL_SID = 'test_sid_001';
    process.env.EXOTEL_API_KEY = 'test_key_001';
    process.env.EXOTEL_API_TOKEN = 'test_token_001';
    process.env.EXOTEL_CALLER_ID = '08040001111';
    process.env.EXOTEL_SUBDOMAIN = 'https://evil.com/api.exotel.com';

    await assert.rejects(
      () =>
        initiateExotelCall({
          toE164: '+919876543210',
          callRecordId: 'call-test-bad-host',
          statusCallbackUrl: 'https://example.com/status',
          recordingAllowed: false,
        }),
      (err: unknown) => {
        const e = err as { statusCode?: number; message?: string };
        assert.equal(e.statusCode, 500);
        assert.equal(
          e.message,
          'EXOTEL_SUBDOMAIN must be a valid Exotel API hostname (e.g., api.exotel.com or api.in.exotel.com).'
        );
        return true;
      }
    );
    assert.equal(fetchCalls, 0);

    // 4c. Accidental protocol/uppercase/whitespace/trailing slash is cleanly normalized
    process.env.EXOTEL_SUBDOMAIN = '  HTTPS://api.in.exotel.com/  ';
    globalThis.fetch = (async (input: string | URL | Request) => {
      fetchCalls += 1;
      capturedUrl = String(input);
      return new Response(
        JSON.stringify({ Call: { Sid: 'EXOTEL_TEST_SID_999', Status: 'queued' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const callRes = await initiateExotelCall({
      toE164: '+919876543210',
      callRecordId: 'call-test-ok',
      statusCallbackUrl: 'https://example.com/status',
      recordingAllowed: false,
    });
    assert.equal(fetchCalls, 1);
    assert.equal(
      capturedUrl,
      'https://api.in.exotel.com/v1/Accounts/test_sid_001/Calls/connect.json'
    );
    assert.equal(callRes.providerCallSid, 'EXOTEL_TEST_SID_999');
    assert.equal(callRes.providerStatus, 'queued');
  } finally {
    globalThis.fetch = originalFetch;
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  }
});

test('23. AI voice calling timeline: IST clamping, auto-reminder, deferral, dispatch, missed-pickup, completion survey, cancellation, and RBAC', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const {
    parseSlotWindowIst,
    clampToAllowedCallingWindowIst,
    getIstClockParts,
  } = await import('../server/exotel.ts');
  const { createApiApp } = await import('../server.ts');
  const { EcoNovaStore } = await import('../server/store.ts');
  const { VoiceCallScheduler } = await import('../server/voiceScheduler.ts');

  // 1. IST timeline math
  const slot = parseSlotWindowIst('2026-12-20', '10:00 - 12:00');
  assert.ok(slot);
  assert.equal(slot.startUtc.toISOString(), '2026-12-20T04:30:00.000Z');
  assert.equal(slot.endUtc.toISOString(), '2026-12-20T06:30:00.000Z');

  const early = clampToAllowedCallingWindowIst(new Date('2026-12-20T00:30:00.000Z'), '09:00', '21:00'); // 06:00 IST
  assert.equal(early.adjusted, true);
  assert.equal(getIstClockParts(early.scheduledAt).label, '2026-12-20 09:00 IST');

  const midday = clampToAllowedCallingWindowIst(new Date('2026-12-20T09:00:00.000Z'), '09:00', '21:00'); // 14:30 IST
  assert.equal(midday.adjusted, false);
  assert.equal(getIstClockParts(midday.scheduledAt).label, '2026-12-20 14:30 IST');

  const late = clampToAllowedCallingWindowIst(new Date('2026-12-20T17:00:00.000Z'), '09:00', '21:00'); // 22:30 IST
  assert.equal(late.adjusted, true);
  assert.equal(getIstClockParts(late.scheduledAt).label, '2026-12-21 09:00 IST');

  // 2. End-to-end API + scheduler verification
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'econova-voice-timeline-'));
  const store = new EcoNovaStore(path.join(tmpDir, 'db.json'));
  const app = createApiApp(store, path.join(tmpDir, 'uploads'), { enableSql: false });
  const platformStore = app.locals.platformStore as import('../server/platformStore.ts').PlatformStore;
  const scheduler = app.locals.voiceScheduler as InstanceType<typeof VoiceCallScheduler>;

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const envKeys = [
    'EXOTEL_SID',
    'EXOTEL_API_KEY',
    'EXOTEL_API_TOKEN',
    'EXOTEL_SUBDOMAIN',
    'EXOTEL_CALLER_ID',
  ] as const;
  const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;

  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Unauthenticated /api/voice/schedule -> 401
    const unauth = await fetch(`${baseUrl}/api/voice/schedule`);
    assert.equal(unauth.status, 401);

    // Register admin + customer
    const adminReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'Timeline Admin',
        email: 'timeline-admin@econova.org',
        role: 'admin',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(adminReg.status, 201);
    const adminCookie = adminReg.headers.get('set-cookie')?.split(';')[0] ?? '';

    const custReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'EcoNovaClient' },
      body: JSON.stringify({
        fullName: 'Sita Rao',
        email: 'sita-timeline@econova.org',
        role: 'donor',
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    assert.equal(custReg.status, 201);
    const custCookie = custReg.headers.get('set-cookie')?.split(';')[0] ?? '';

    const adminHeaders = { 'Content-Type': 'application/json', Cookie: adminCookie, 'X-Requested-With': 'EcoNovaClient' };
    const custHeaders = { 'Content-Type': 'application/json', Cookie: custCookie, 'X-Requested-With': 'EcoNovaClient' };

    // Customer cannot edit schedule or trigger scheduler run
    assert.equal(
      (await fetch(`${baseUrl}/api/voice/schedule`, {
        method: 'PATCH',
        headers: custHeaders,
        body: JSON.stringify({ reminderLeadMinutes: 45 }),
      })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/voice/scheduler/run`, {
        method: 'POST',
        headers: custHeaders,
      })).status,
      403
    );

    // Invalid calling window (start >= end) rejected with 400
    assert.equal(
      (await fetch(`${baseUrl}/api/voice/schedule`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ allowedWindowStartIst: '21:00', allowedWindowEndIst: '09:00' }),
      })).status,
      400
    );

    // Valid schedule update
    const patchRes = await fetch(`${baseUrl}/api/voice/schedule`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        enabled: true,
        allowedWindowStartIst: '09:00',
        allowedWindowEndIst: '21:00',
        reminderLeadMinutes: 60,
        missedPickupGraceMinutes: 30,
        surveyDelayMinutes: 30,
        rescheduleFollowupDelayMinutes: 5,
        maxRetries: 1,
      }),
    });
    assert.equal(patchRes.status, 200);

    // Customer opts in with valid phone
    const consentRes = await fetch(`${baseUrl}/api/voice/consent`, {
      method: 'PATCH',
      headers: custHeaders,
      body: JSON.stringify({
        phone: '+919440281999',
        preferredLanguage: 'te',
        voiceCallConsent: true,
        optedOut: false,
        allowBookingConfirmation: true,
        allowReminders: true,
        allowDriverAlerts: true,
        allowSurveys: true,
      }),
    });
    assert.equal(consentRes.status, 200);

    // Create a booking for tomorrow in 10:00 - 12:00 IST slot
    const tomorrowDate = new Date(Date.now() + 2 * 24 * 60 * 60_000).toISOString().slice(0, 10);
    const bookRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({
        wasteCategory: 'Biodegradable',
        estimatedQtyKg: 5,
        pickupDate: tomorrowDate,
        timeSlot: '10:00 - 12:00',
        pickupAddress: '12 Main Rd, Bhimavaram',
        serviceArea: 'Bhimavaram Central',
        customerPhone: '+919440281999',
      }),
    });
    assert.equal(bookRes.status, 201);
    const { booking } = (await bookRes.json()) as { booking: { id: string } };

    // Verify appointment-reminder was auto-scheduled for 09:00 IST on tomorrowDate
    const allCallsAfterBook = platformStore.listVoiceCalls({ isAdmin: true });
    const reminderCall = allCallsAfterBook.find(
      (c) => c.bookingId === booking.id && c.callType === 'appointment-reminder'
    );
    assert.ok(reminderCall, 'Expected auto-scheduled appointment-reminder call');
    assert.equal(reminderCall.autoScheduled, true);
    assert.equal(getIstClockParts(new Date(reminderCall.scheduledFor!)).label, `${tomorrowDate} 09:00 IST`);

    // Admin schedules a manual call at 22:30 IST -> must clamp to next day 09:00 IST
    const manualLateUtc = new Date(`${tomorrowDate}T17:00:00.000Z`); // 22:30 IST
    const manualSchedRes = await fetch(`${baseUrl}/api/voice/calls/trigger`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        bookingId: booking.id,
        callType: 'reschedule-followup',
        scheduledFor: manualLateUtc.toISOString(),
      }),
    });
    assert.equal(manualSchedRes.status, 201);
    const manualSchedJson = (await manualSchedRes.json()) as {
      scheduled: boolean;
      adjustedForCallingWindow: boolean;
      call: { id: string; scheduledFor: string };
    };
    assert.equal(manualSchedJson.scheduled, true);
    assert.equal(manualSchedJson.adjustedForCallingWindow, true);

    // Reschedule that call to tomorrow 11:00 IST
    const tomorrow11Ist = new Date(`${tomorrowDate}T05:30:00.000Z`);
    const reschedRes = await fetch(`${baseUrl}/api/voice/calls/${manualSchedJson.call.id}/schedule`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ scheduledFor: tomorrow11Ist.toISOString() }),
    });
    assert.equal(reschedRes.status, 200);

    // Cancel that manual call
    const cancelCallRes = await fetch(`${baseUrl}/api/voice/calls/${manualSchedJson.call.id}/cancel`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ reason: 'Not needed' }),
    });
    assert.equal(cancelCallRes.status, 200);
    assert.equal(((await cancelCallRes.json()) as { call: { status: string } }).call.status, 'cancelled');

    // Honest unconfigured check: due reminder must become blocked-unconfigured without calling fetch
    for (const k of envKeys) delete process.env[k];
    let exotelFetchCount = 0;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('exotel')) {
        exotelFetchCount += 1;
        return new Response(
          JSON.stringify({ Call: { Sid: `EX-${exotelFetchCount}`, Status: 'queued' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const at905Ist = new Date(`${tomorrowDate}T03:35:00.000Z`); // 09:05 IST
    const uncfgRun = await scheduler.runOnce(at905Ist, { force: true });
    assert.ok(uncfgRun.skippedUnconfigured >= 1);
    assert.equal(exotelFetchCount, 0);
    assert.equal(platformStore.getVoiceCallById(reminderCall.id)?.status, 'blocked-unconfigured');

    // Now configure Exotel env vars and run scheduler:
    // (a) Outside hours (06:00 IST) -> defers, does NOT call Exotel
    process.env.EXOTEL_SID = 'sched_sid';
    process.env.EXOTEL_API_KEY = 'sched_key';
    process.env.EXOTEL_API_TOKEN = 'sched_token';
    process.env.EXOTEL_SUBDOMAIN = 'api.in.exotel.com';
    process.env.EXOTEL_CALLER_ID = '08040002222';

    const at600Ist = new Date(`${tomorrowDate}T00:30:00.000Z`);
    platformStore.updateVoiceCallById(reminderCall.id, {
      status: 'queued',
      scheduledFor: at600Ist.toISOString(),
    });
    const earlyRun = await scheduler.runOnce(at600Ist, { force: true });
    assert.equal(earlyRun.deferred, 1);
    assert.equal(exotelFetchCount, 0);
    assert.equal(
      getIstClockParts(new Date(platformStore.getVoiceCallById(reminderCall.id)!.scheduledFor!)).label,
      `${tomorrowDate} 09:00 IST`
    );

    // (b) Inside hours (09:05 IST) -> dispatches reminder via Exotel
    const okRun = await scheduler.runOnce(at905Ist, { force: true });
    assert.equal(okRun.dispatched, 1);
    assert.equal(exotelFetchCount, 1);
    assert.equal(platformStore.getVoiceCallById(reminderCall.id)?.status, 'ringing');

    // (c) After slot end + 30m grace (13:00 IST) -> auto-schedules AND dispatches missed-pickup follow-up
    const at1300Ist = new Date(`${tomorrowDate}T07:30:00.000Z`);
    const missedRun = await scheduler.runOnce(at1300Ist, { force: true });
    assert.equal(missedRun.missedScheduled, 1);
    assert.equal(missedRun.dispatched, 1);
    assert.equal(exotelFetchCount, 2);

    // (d) Completing booking auto-schedules satisfaction-survey (+30m clamped to IST window)
    const completeRes = await fetch(`${baseUrl}/api/bookings/${booking.id}/status`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'Completed', actualQuantityKg: 5 }),
    });
    assert.equal(completeRes.status, 200);
    const surveyCall = platformStore
      .listVoiceCalls({ isAdmin: true })
      .find((c) => c.bookingId === booking.id && c.callType === 'satisfaction-survey');
    assert.ok(surveyCall, 'Expected satisfaction-survey call scheduled on booking completion');
    assert.equal(surveyCall.status, 'queued');
    assert.equal(surveyCall.autoScheduled, true);

    // (e) Cancelling a booking cancels its queued scheduled calls
    const book2Res = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: custHeaders,
      body: JSON.stringify({
        wasteCategory: 'Recyclable',
        estimatedQtyKg: 3,
        pickupDate: tomorrowDate,
        timeSlot: '14:00 - 16:00',
        pickupAddress: '12 Main Rd, Bhimavaram',
        serviceArea: 'Bhimavaram Central',
        customerPhone: '+919440281999',
      }),
    });
    assert.equal(book2Res.status, 201);
    const { booking: booking2 } = (await book2Res.json()) as { booking: { id: string } };
    const b2Reminder = platformStore
      .listVoiceCalls({ isAdmin: true })
      .find((c) => c.bookingId === booking2.id && c.callType === 'appointment-reminder');
    assert.ok(b2Reminder);

    const cancelBookRes = await fetch(`${baseUrl}/api/bookings/${booking2.id}/manage`, {
      method: 'PATCH',
      headers: custHeaders,
      body: JSON.stringify({ action: 'cancel', reason: 'Changed plans' }),
    });
    assert.equal(cancelBookRes.status, 200);
    assert.equal(platformStore.getVoiceCallById(b2Reminder.id)?.status, 'cancelled');
  } finally {
    scheduler.stop();
    globalThis.fetch = originalFetch;
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('24. End-to-end Notification System engine: Haversine radius, deduplication, cooldown, expiry warnings, biogas escalation, and EN/TE i18n', async () => {
  const {
    BHIMAVARAM_CENTER,
    canDispatchNotification,
    buildNotificationFromInput,
    evaluateNewListingNotification,
    scanListingsForAlerts,
    formatRelativeTime,
    haversineDistanceKm,
  } = await import('../src/utils/notificationEngine.ts');
  const { DEFAULT_NOTIFICATION_PREFERENCES, NOTIFICATION_I18N } = await import(
    '../src/types/notifications.ts'
  );
  const { INITIAL_FOOD_LISTINGS } = await import('../src/data/mockData.ts');

  const nowMs = Date.parse('2026-12-24T10:00:00.000Z');
  const baseListing = INITIAL_FOOD_LISTINGS[0];

  // 1. Radius filtering via Haversine distance
  const nearListing = {
    ...baseListing,
    id: 'NF-NEAR-1',
    coords: { lat: 16.5465, lng: 81.5225 }, // ~0.2 km from Bhimavaram
    createdAtMs: nowMs - 20 * 60_000,
    expiresAtMs: nowMs + 90 * 60_000,
    status: 'Listed' as const,
  };
  const farListing = {
    ...baseListing,
    id: 'NF-FAR-1',
    coords: { lat: 16.65, lng: 81.62 }, // ~15 km away
    createdAtMs: nowMs - 20 * 60_000,
    expiresAtMs: nowMs + 90 * 60_000,
    status: 'Listed' as const,
  };
  assert.ok(haversineDistanceKm(BHIMAVARAM_CENTER, nearListing.coords) < 2);
  assert.ok(haversineDistanceKm(BHIMAVARAM_CENTER, farListing.coords) > 10);

  const prefs2km = { ...DEFAULT_NOTIFICATION_PREFERENCES, radiusKm: 2 as const, radiusAlerts: true };
  assert.ok(evaluateNewListingNotification(nearListing, BHIMAVARAM_CENTER, prefs2km, nowMs));
  assert.equal(evaluateNewListingNotification(farListing, BHIMAVARAM_CENTER, prefs2km, nowMs), null);

  // 2. Deduplication (same listingId + type) and cooldown check
  const nearInput = evaluateNewListingNotification(nearListing, BHIMAVARAM_CENTER, prefs2km, nowMs)!;
  const built = buildNotificationFromInput(nearInput, nowMs);
  assert.equal(
    canDispatchNotification([built], {}, nearInput, 10, nowMs + 60_000).allowed,
    false
  );
  assert.equal(
    canDispatchNotification([], { 'NF-NEAR-1::urgent_rescue': nowMs }, nearInput, 10, nowMs + 5 * 60_000)
      .reason,
    'cooldown'
  );
  assert.equal(
    canDispatchNotification([built], { 'NF-NEAR-1::urgent_rescue': nowMs }, { ...nearInput, bypassCooldown: true }, 10, nowMs + 1000)
      .allowed,
    true
  );

  // 3. Expiry warnings (< 60m high, < 30m critical) and expired biogas escalation
  const expiring50 = {
    ...nearListing,
    id: 'NF-EXP-50',
    expiresAtMs: nowMs + 50 * 60_000,
  };
  const expiring20 = {
    ...nearListing,
    id: 'NF-EXP-20',
    expiresAtMs: nowMs + 20 * 60_000,
  };
  const expired = {
    ...nearListing,
    id: 'NF-EXPIRED',
    expiresAtMs: nowMs - 5 * 60_000,
  };
  const unclaimedOld = {
    ...nearListing,
    id: 'NF-OLD',
    createdAtMs: nowMs - 60 * 60_000,
    expiresAtMs: nowMs + 100 * 60_000,
    status: 'Listed' as const,
  };

  const scanned = scanListingsForAlerts(
    [expiring50, expiring20, expired, unclaimedOld],
    BHIMAVARAM_CENTER,
    DEFAULT_NOTIFICATION_PREFERENCES,
    nowMs
  );
  assert.equal(
    scanned.find((s) => s.metadata?.listingId === 'NF-EXP-50')?.priority,
    'high'
  );
  assert.equal(
    scanned.find((s) => s.metadata?.listingId === 'NF-EXP-20')?.priority,
    'critical'
  );
  assert.equal(
    scanned.find((s) => s.metadata?.listingId === 'NF-EXPIRED')?.type,
    'biogas_route'
  );
  assert.equal(
    scanned.find((s) => s.metadata?.listingId === 'NF-OLD')?.metadata?.escalated,
    true
  );

  // 4. Relative timestamps and EN/TE dictionary
  assert.equal(formatRelativeTime(new Date(nowMs - 2 * 60_000).toISOString(), 'en', nowMs), '2m ago');
  assert.equal(formatRelativeTime(new Date(nowMs - 2 * 60_000).toISOString(), 'te', nowMs), '2ని క్రితం');
  assert.ok(NOTIFICATION_I18N.te.drawerTitle.length > 0);
  assert.ok(NOTIFICATION_I18N.en.sendTestBtn.length > 0);
});

test('25. ECONOVA v4.2: 11 roles, zero-sensor storage rules, 14-state machine, OTP guard, 3-tier ledger, dual-admin lock, sandbox reset, and voice drafts/callbacks', async () => {
  const { ACCOUNT_SUBTYPES, RESCUE_STATES, STORAGE_CLASS_RULES } = await import(
    '../src/types/v42.ts'
  );
  const { v42Store } = await import('../server/v42Store.ts');

  // 1. 11 account subtypes, 15 lifecycle states, 4 duration-based storage classes (zero thermal terms)
  assert.equal(ACCOUNT_SUBTYPES.length, 11);
  assert.ok(RESCUE_STATES.length >= 14);
  assert.deepEqual(Object.keys(STORAGE_CLASS_RULES).sort(), ['ambient', 'chilled', 'dry', 'frozen']);
  const serializedRules = JSON.stringify(STORAGE_CLASS_RULES).toLowerCase();
  assert.equal(/temp|thermometer|celsius|fahrenheit|cold.?chain|refrigerat/.test(serializedRules), false);

  // 2. Honest health diagnostics (never fakes missing keys)
  const health = v42Store.getHealthReport();
  assert.equal(health.storageOk, true);
  assert.ok(health.integrations.some((i) => i.id === 'exotel'));
  assert.ok(health.integrations.some((i) => i.id === 'gemini'));

  // 3. Isolated Sandbox mode switch & reset
  const sbxSnap = v42Store.setMode('sandbox');
  assert.equal(sbxSnap.mode, 'sandbox');
  assert.ok(sbxSnap.batches.length >= 2);
  v42Store.resetSandbox();

  // 4. Strict 14-state machine transition validation + OTP verification + 3-tier ledger receipt
  const created = v42Store.createBatch({
    title: 'Test Packed Rice Trays',
    donorName: 'Test Kitchen',
    donorSubtype: 'restaurant_hotel',
    storageClass: 'ambient',
    quantityMeals: 30,
    weightKg: 10,
    packagingIntact: true,
    hygieneDeclared: true,
    neighborhood: 'Balusumudi',
    actor: 'QA Runner',
  });
  assert.equal(created.state, 'Listed');
  assert.equal(created.handoffOtp.length, 6);

  // Invalid jump Listed -> Completed must fail
  const badJump = v42Store.transitionBatch(created.id, 'Completed', 'QA Runner');
  assert.equal(badJump.ok, false);

  // Valid lifecycle progression
  assert.equal(v42Store.transitionBatch(created.id, 'Matched', 'QA Runner', 'Matched NGO').ok, true);
  assert.equal(v42Store.transitionBatch(created.id, 'Driver Assigned', 'QA Runner').ok, true);
  assert.equal(v42Store.transitionBatch(created.id, 'En Route Pickup', 'QA Runner').ok, true);
  assert.equal(v42Store.transitionBatch(created.id, 'Picked Up', 'QA Runner').ok, true);
  assert.equal(v42Store.transitionBatch(created.id, 'In Transit', 'QA Runner').ok, true);

  // Wrong OTP rejected on Delivered
  const badOtp = v42Store.transitionBatch(created.id, 'Delivered', 'QA Runner', 'Check', {
    otpProvided: '000000',
  });
  assert.equal(badOtp.ok, false);

  const okDeliv = v42Store.transitionBatch(created.id, 'Delivered', 'QA Runner', 'Verified OTP', {
    otpProvided: created.handoffOtp,
  });
  assert.equal(okDeliv.ok, true);
  const doneRes = v42Store.transitionBatch(created.id, 'Completed', 'QA Runner');
  assert.equal(doneRes.ok, true);
  if (doneRes.ok) {
    assert.ok(doneRes.ledgerEntry);
    assert.equal(doneRes.ledgerEntry?.tier, 'human_rescue');
  }

  // 5. Dual-Admin Approval enforces two distinct administrators
  const apr = v42Store.requestDualApproval('ngo_verification_override', 'Test Dual Sign', 'Admin A', 'admin-a');
  const sameAdmin = v42Store.approveDualAction(apr.id, 'admin-a');
  assert.equal(sameAdmin.ok, false);
  const secondAdmin = v42Store.approveDualAction(apr.id, 'admin-b');
  assert.equal(secondAdmin.ok, true);
  if (secondAdmin.ok) assert.equal(secondAdmin.approval.status, 'Approved');

  // 6. Voice call dropped -> auto callback queue; draft requires human review
  const dropped = v42Store.logVoiceCall({
    channel: 'browser-fallback',
    language: 'te',
    direction: 'inbound',
    status: 'Dropped',
    durationSec: 4,
    dtmfDigits: ['3'],
    transcriptPreview: 'Test dropped Telugu call',
  });
  assert.equal(dropped.status, 'Dropped');
  const rated = v42Store.rateVoiceCall(dropped.id, 5);
  assert.equal(rated?.accuracyRating, 5);

  const draft = v42Store.createVoiceDraft({
    sourceChannel: 'whatsapp-voice-note',
    language: 'hi',
    rawTranscript: '40 veg meals ready in Balusumudi',
  });
  assert.equal(draft.status, 'Needs Human Review');
  const approvedDraft = v42Store.reviewVoiceDraft(draft.id, 'approve', 'QA Reviewer');
  assert.equal(approvedDraft.ok, true);
  if (approvedDraft.ok) {
    assert.equal(approvedDraft.draft.status, 'Approved to Listed');
    assert.ok(approvedDraft.batch);
  }

  // Cleanly reset sandbox and restore production mode
  v42Store.resetSandbox();
  v42Store.setMode('production');
});

test('26. Zero-Login QR Venue Standee (Express Rescue): masked manager phone, pause guard, OTP lockout, fallback SMS honesty, batch promotion, token regen, and zero thermal terms', async () => {
  const { v42Store } = await import('../server/v42Store.ts');

  const savedSmsKey = process.env.SMS_API_KEY;
  const savedExoSid = process.env.EXOTEL_SID;
  const savedExoKey = process.env.EXOTEL_API_KEY;
  const savedExoTok = process.env.EXOTEL_API_TOKEN;

  try {
    // Force unconfigured SMS path so we can deterministically inspect fallbackOtpCode & honest label
    delete process.env.SMS_API_KEY;
    delete process.env.EXOTEL_SID;
    delete process.env.EXOTEL_API_KEY;
    delete process.env.EXOTEL_API_TOKEN;

    v42Store.setMode('sandbox');
    v42Store.resetSandbox();

    // 1. Pre-seeded sandbox venues must not leak raw managerPhone or contain banned thermal terms
    const seeded = v42Store.listVenueStandees();
    assert.ok(seeded.length >= 2);
    for (const s of seeded) {
      assert.equal('managerPhone' in s, false, 'Public standee list must strip raw managerPhone');
      assert.ok(s.managerPhoneMasked.includes('••••••'));
      const lower = JSON.stringify(s).toLowerCase();
      assert.equal(/temp|thermometer|celsius|fahrenheit|cold.?chain|refrigerat/.test(lower), false);
    }

    // 2. Create standee -> masks phone & strips raw digits from response
    const created = v42Store.createVenueStandee({
      venueName: 'Annapurna Hostel Mess',
      venueType: 'Hostel',
      pickupAddress: 'Hostel Block B, SRKR Road, Bhimavaram',
      neighborhood: 'Chinna Amiram',
      managerName: 'Prakash Rao',
      managerPhone: '+91 98765 43210',
      defaultStorageClass: 'ambient',
    });
    assert.equal('managerPhone' in created, false);
    assert.equal(created.managerPhoneMasked, '••••••3210');

    // 3. Public token lookup returns pre-filled venue without raw phone
    const lookup = v42Store.findVenueByToken(created.qrToken);
    assert.ok(lookup);
    assert.equal(lookup.standee.venueName, 'Annapurna Hostel Mess');
    assert.equal('managerPhone' in lookup.standee, false);

    // 4. Pausing blocks new Express Rescue submissions (403)
    const paused = v42Store.updateVenueStandee(created.id, { active: false });
    assert.equal(paused?.active, false);
    const blocked = v42Store.createExpressSubmission(created.qrToken, {
      pathway: 'human_rescue',
      title: 'Sealed Curd Rice',
      storageClass: 'ambient',
      quantityMeals: 30,
      weightKg: 9,
      packagingIntact: true,
      hygieneDeclared: true,
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.status, 403);

    // Resume standee
    v42Store.updateVenueStandee(created.id, { active: true });

    // 5. Submit human_rescue item -> honest SMS fallback label & valid fallbackOtpCode returned
    const sub1 = v42Store.createExpressSubmission(created.qrToken, {
      pathway: 'human_rescue',
      title: 'Covered Veg Biryani Trays',
      storageClass: 'ambient',
      quantityMeals: 45,
      weightKg: 14,
      packagingIntact: true,
      hygieneDeclared: true,
    });
    assert.equal(sub1.ok, true);
    if (!sub1.ok) return;
    assert.equal(sub1.smsConfigured, false);
    assert.match(sub1.submission.smsDeliveryLabel, /Requires SMS API Key — Fallback Active/);
    assert.ok(sub1.fallbackOtpCode && /^\d{6}$/.test(sub1.fallbackOtpCode));

    // Wrong OTP fails cleanly without promoting
    const wrongOtp = v42Store.verifyExpressOtp(
      created.qrToken,
      sub1.submission.id,
      sub1.fallbackOtpCode === '111111' ? '222222' : '111111'
    );
    assert.equal(wrongOtp.ok, false);
    if (!wrongOtp.ok) assert.equal(wrongOtp.status, 400);

    // Valid OTP verifies & promotes into live batches as 'Listed'
    const okVerify = v42Store.verifyExpressOtp(
      created.qrToken,
      sub1.submission.id,
      sub1.fallbackOtpCode
    );
    assert.equal(okVerify.ok, true);
    if (okVerify.ok) {
      assert.equal(okVerify.submission.otpStatus, 'Verified');
      assert.equal(okVerify.batch.state, 'Listed');
      assert.equal(okVerify.batch.tier, 'human_rescue');
      assert.equal(okVerify.batch.quantityMeals, 45);
    }

    // Re-verifying an already verified submission returns the same batch idempotently
    const repeatVerify = v42Store.verifyExpressOtp(
      created.qrToken,
      sub1.submission.id,
      sub1.fallbackOtpCode
    );
    assert.equal(repeatVerify.ok, true);
    if (repeatVerify.ok && okVerify.ok) {
      assert.equal(repeatVerify.batch.id, okVerify.batch.id);
    }

    // 6. Biogas/organic waste pathway promotes directly to 'Rerouted Biogas-Compost' & enforce 5-attempt lockout
    const sub2 = v42Store.createExpressSubmission(created.qrToken, {
      pathway: 'biogas_compost',
      title: 'Kitchen Vegetable Peels',
      storageClass: 'ambient',
      quantityMeals: 0,
      weightKg: 22,
      packagingIntact: true,
      hygieneDeclared: true,
    });
    assert.equal(sub2.ok, true);
    if (!sub2.ok || !sub2.fallbackOtpCode) return;

    const badCode = sub2.fallbackOtpCode === '000000' ? '999999' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const attempt = v42Store.verifyExpressOtp(created.qrToken, sub2.submission.id, badCode);
      assert.equal(attempt.ok, false);
    }
    const lockedAttempt = v42Store.verifyExpressOtp(
      created.qrToken,
      sub2.submission.id,
      sub2.fallbackOtpCode
    );
    assert.equal(lockedAttempt.ok, false);
    if (!lockedAttempt.ok) assert.equal(lockedAttempt.status, 429);

    const sub3 = v42Store.createExpressSubmission(created.qrToken, {
      pathway: 'biogas_compost',
      title: 'Organic Banana Leaves & Trimmings',
      storageClass: 'ambient',
      quantityMeals: 0,
      weightKg: 18,
      packagingIntact: true,
      hygieneDeclared: true,
    });
    assert.equal(sub3.ok, true);
    if (sub3.ok && sub3.fallbackOtpCode) {
      const biogasVerified = v42Store.verifyExpressOtp(
        created.qrToken,
        sub3.submission.id,
        sub3.fallbackOtpCode
      );
      assert.equal(biogasVerified.ok, true);
      if (biogasVerified.ok) {
        assert.equal(biogasVerified.batch.state, 'Rerouted Biogas-Compost');
        assert.equal(biogasVerified.batch.tier, 'biogas_compost');
        assert.equal(biogasVerified.batch.quantityMeals, 0);
      }
    }

    // 7. Regenerating QR token invalidates old token immediately
    const oldToken = created.qrToken;
    const regen = v42Store.updateVenueStandee(created.id, { regenerateToken: true });
    assert.ok(regen && regen.qrToken !== oldToken);
    assert.equal(v42Store.findVenueByToken(oldToken), null);
    assert.ok(v42Store.findVenueByToken(regen!.qrToken));

    // Cleanly reset sandbox & restore production mode
    v42Store.resetSandbox();
    v42Store.setMode('production');
  } finally {
    if (savedSmsKey !== undefined) process.env.SMS_API_KEY = savedSmsKey;
    else delete process.env.SMS_API_KEY;
    if (savedExoSid !== undefined) process.env.EXOTEL_SID = savedExoSid;
    else delete process.env.EXOTEL_SID;
    if (savedExoKey !== undefined) process.env.EXOTEL_API_KEY = savedExoKey;
    else delete process.env.EXOTEL_API_KEY;
    if (savedExoTok !== undefined) process.env.EXOTEL_API_TOKEN = savedExoTok;
    else delete process.env.EXOTEL_API_TOKEN;
  }
});

test('27. Multilingual AI Voice Calling Module (v2): EN/TE/HI/TA/KN detection, read-back confirmation, duplicate draft prevention, critical keyword trigger, thermal rejection, voicemail callback, guardrails, and accuracy chart', async () => {
  const {
    detectSpokenLanguage,
    isConfirmationInput,
    normalizeSupportPhone,
    parseMultilingualIntakeTranscript,
    voiceV2Store,
  } = await import('../server/voiceV2Store.ts');

  const savedTwilio = process.env.TWILIO_ACCOUNT_SID;
  const savedBolna = process.env.BOLNA_API_KEY;
  const savedExoSid = process.env.EXOTEL_SID;
  const savedExoKey = process.env.EXOTEL_API_KEY;
  const savedExoTok = process.env.EXOTEL_API_TOKEN;

  try {
    voiceV2Store.__resetForTest();

    // 1. Automatic script/language detection across all 5 languages
    assert.equal(detectSpokenLanguage('30 veg meals at Balusumudi'), 'en');
    assert.equal(detectSpokenLanguage('బలుసుమూడిలో 30 భోజనాలు'), 'te');
    assert.equal(detectSpokenLanguage('बलुसुमुडी में 30 भोजन'), 'hi');
    assert.equal(detectSpokenLanguage('பலசுமூடியில் 30 உணவுப் பொட்டலங்கள்'), 'ta');
    assert.equal(detectSpokenLanguage('ಬಲುಸುಮುಡಿಯಲ್ಲಿ 30 ಊಟಗಳು'), 'kn');

    // 2. Multilingual confirmation tokens (verbal + DTMF 1)
    assert.equal(isConfirmationInput('yes', 'en'), 'confirmed');
    assert.equal(isConfirmationInput('అవును', 'te'), 'confirmed');
    assert.equal(isConfirmationInput('हाँ', 'hi'), 'confirmed');
    assert.equal(isConfirmationInput('ஆம்', 'ta'), 'confirmed');
    assert.equal(isConfirmationInput('ಹೌದು', 'kn'), 'confirmed');
    assert.equal(isConfirmationInput('1', 'en'), 'confirmed');
    assert.equal(isConfirmationInput('no', 'en'), 'rejected');

    // 3. Strict zero-thermal transcript rejection
    const thermal = parseMultilingualIntakeTranscript({
      transcript: '20 kg rice kept at 4°C celsius thermometer reading',
    });
    assert.equal(thermal.rejectedThermalTerm, true);
    assert.ok(thermal.thermalRejectionReason && thermal.thermalRejectionReason.includes('thermal'));

    // 4. Critical escalation keyword detection (EN, TE, HI)
    assert.equal(
      parseMultilingualIntakeTranscript({ transcript: 'Urgent road accident and spoiled food' }).criticalDetected,
      true
    );
    assert.equal(
      parseMultilingualIntakeTranscript({ transcript: 'ఆహారం చెడిపోయింది ప్రమాదం' }).criticalDetected,
      true
    );
    assert.equal(
      parseMultilingualIntakeTranscript({ transcript: 'खाना खराब है और दुर्घटना हो गई' }).criticalDetected,
      true
    );

    // 5. Draft Donation Card duplicate prevention & human review default
    const parsed = parseMultilingualIntakeTranscript({
      transcript: '20 kg veg biryani trays at SRKR Hostel Gate by 9 pm',
      callerName: 'Hostel Manager',
      callerPhone: '+91 98765 01010',
    });
    assert.equal(parsed.rejectedThermalTerm, false);
    assert.equal(parsed.criticalDetected, false);
    assert.equal(parsed.approxKg, 20);
    assert.ok(parsed.readBackPrompt.includes('20'));

    const d1 = voiceV2Store.saveDraftDonation({
      callId: 'VCALL-1',
      parsed,
      callerPhone: '+91 98765 01010',
      confirmed: true,
      callMode: 'live',
    });
    assert.equal(d1.created, true);
    assert.equal(d1.draft.reviewStatus, 'Needs Human Review');

    const d2 = voiceV2Store.saveDraftDonation({
      callId: 'VCALL-2',
      parsed,
      callerPhone: '+91 98765 01010',
      confirmed: true,
      callMode: 'live',
    });
    assert.equal(d2.created, false);
    assert.equal(d2.duplicate, true);
    assert.equal(d2.draft.id, d1.draft.id);

    // 6. Voicemail/dropped call auto-creates callback_ticket & masks raw phone
    const vm = voiceV2Store.recordCall({
      status: 'Voicemail',
      callerName: 'Partner NGO',
      callerPhone: '+91 98765 99887',
      language: 'te',
      direction: 'outbound',
      scenario: 'pickup_reminder',
      durationSec: 6,
      priority: 'normal',
      consentGiven: true,
      confirmationStatus: 'not_required',
      callMode: 'live',
      summary: 'Voicemail detected',
    });
    assert.ok(vm.callbackTicket);
    assert.equal(vm.call.callerPhoneMasked, '••••••9887');
    assert.equal(vm.callbackTicket?.status, 'Pending');

    const retried = voiceV2Store.updateCallbackTicket(vm.callbackTicket!.id, { incrementRetry: true });
    assert.equal(retried?.status, 'Retried');
    assert.equal(retried?.retryCount, 1);

    // 7. Honest unconfigured telephony check & official +91 9059242364 two-tier fallback
    const norm = normalizeSupportPhone('+91 9059242364');
    assert.equal(norm.formatted, '+91 9059242364');
    assert.equal(norm.displayLocal, '9059242364');
    assert.equal(norm.telHref, 'tel:+919059242364');
    assert.equal(norm.whatsappHref, 'https://wa.me/919059242364');
    assert.equal(voiceV2Store.getSettings().supportPhoneNumber, '+91 9059242364');

    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.BOLNA_API_KEY;
    delete process.env.EXOTEL_SID;
    delete process.env.EXOTEL_API_KEY;
    delete process.env.EXOTEL_API_TOKEN;
    const uncfg = voiceV2Store.getProviderStatus();
    assert.equal(uncfg.telephonyConfigured, false);
    assert.equal(uncfg.supportPhoneNumber, '+91 9059242364');
    assert.equal(uncfg.supportPhoneDisplay, '9059242364');
    assert.equal(uncfg.supportTelHref, 'tel:+919059242364');
    assert.equal(uncfg.supportWhatsappHref, 'https://wa.me/919059242364');
    assert.equal(
      uncfg.overallStatusLabel,
      'In-Browser Voice / Direct Call Fallback Active (+91 9059242364) — Outbound AI Calls Require Telephony API Key'
    );

    // 8. Guardrails settings update (including phone validation) + per-language accuracy breakdown
    const updatedSettings = voiceV2Store.updateSettings(
      { voiceMaxDurationSec: 180, voiceDailyOutboundCap: 50, voiceRecordingMode: 'off', supportPhoneNumber: '+91 9876543210' },
      'QA Admin'
    );
    assert.equal(updatedSettings.voiceMaxDurationSec, 180);
    assert.equal(updatedSettings.voiceRecordingMode, 'off');
    assert.equal(updatedSettings.supportPhoneNumber, '+91 9876543210');

    // Invalid short phone string keeps previous valid supportPhoneNumber
    const afterInvalidPhone = voiceV2Store.updateSettings({ supportPhoneNumber: '123' }, 'QA Admin');
    assert.equal(afterInvalidPhone.supportPhoneNumber, '+91 9876543210');

    // Recording mode off must NOT persist transcript
    const noTranscript = voiceV2Store.recordCall({
      status: 'Completed',
      callerName: 'Privacy Test',
      language: 'hi',
      direction: 'inbound',
      scenario: 'urgent_intake',
      durationSec: 20,
      priority: 'normal',
      consentGiven: true,
      confirmationStatus: 'confirmed',
      callMode: 'live',
      summary: 'Consent respected with recording off',
      transcriptText: 'Should not be stored when recording mode is off',
    });
    assert.equal(noTranscript.transcript, undefined);

    voiceV2Store.recordFeedback({ callId: vm.call.id, language: 'te', understoodBoolean: true });
    voiceV2Store.recordFeedback({ callId: vm.call.id, language: 'te', understoodBoolean: false });
    voiceV2Store.recordFeedback({ callId: vm.call.id, language: 'en', understoodBoolean: true });
    const acc = voiceV2Store.getAccuracyByLanguage();
    assert.equal(acc.find((a) => a.language === 'te')?.accuracyPercent, 50);
    assert.equal(acc.find((a) => a.language === 'en')?.accuracyPercent, 100);

    // Clean up test file state
    voiceV2Store.__resetForTest();
  } finally {
    if (savedTwilio !== undefined) process.env.TWILIO_ACCOUNT_SID = savedTwilio;
    else delete process.env.TWILIO_ACCOUNT_SID;
    if (savedBolna !== undefined) process.env.BOLNA_API_KEY = savedBolna;
    else delete process.env.BOLNA_API_KEY;
    if (savedExoSid !== undefined) process.env.EXOTEL_SID = savedExoSid;
    else delete process.env.EXOTEL_SID;
    if (savedExoKey !== undefined) process.env.EXOTEL_API_KEY = savedExoKey;
    else delete process.env.EXOTEL_API_KEY;
    if (savedExoTok !== undefined) process.env.EXOTEL_API_TOKEN = savedExoTok;
    else delete process.env.EXOTEL_API_TOKEN;
  }
});


