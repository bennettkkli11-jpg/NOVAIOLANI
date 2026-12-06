import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  frameWithRandomPadding,
  unframePaddedPayload,
  buildMaskedWireHeader,
  unmaskWireHeader,
  formatAlphanumericKey100,
} from '../src/shared/fortressCipher.ts';
import {
  ADMIN_GEMINI_MODELS,
  DEFAULT_ADMIN_GEMINI_MODEL,
  GeminiThreadStore,
  classifyGeminiApiError,
  clearModelCooldowns,
  compactGeminiTurns,
  extractApiError,
  generateThreadSaveCode,
  getModelCandidateOrder,
  normalizeThreadSaveCode,
  parseSudoCommandText,
  resolveSafeWorkspacePath,
  runGeminiCallWithResilience,
} from '../src/server/geminiAdminServer.ts';
import { adminEncryptedMessagesService } from '../src/server/adminEncryptedMessagesServer.ts';
import { userDirectoryService } from '../src/server/userDirectoryServer.ts';
import { moderationService } from '../src/server/moderationServer.ts';
import {
  isAllowedFirestoreProxyUrl,
  loadFirestoreProxyConfig,
} from '../src/server/firestoreProxyServer.ts';
import { getLocalDayString } from '../src/services/cookieService.ts';
import { appRegistry } from '../src/services/appRegistry.ts';
import {
  INSTRUMENTS,
  resolveTransposeSemitones,
  transposeFrequency,
} from '../src/services/synthEngine.ts';
import {
  decodeAirlineFromCallsign,
  normalizeAdsbAircraft,
  parseAnCommand,
} from '../src/server/adsbFlightServer.ts';
import { ShopStoreService } from '../src/server/shopServer.ts';
import {
  createEmptyCitation,
  formatMla9Citation,
  formatMlaDate,
  parseUrlOrDoiHint,
  sortMlaCitations,
  toMlaTitleCase,
} from '../src/services/mla9CitationEngine.ts';
import {
  extractMetadataFromHtml,
  isPrivateOrReservedIp,
  validatePublicHttpUrl,
} from '../src/server/citationMetadataServer.ts';
import {
  isCleanGooglePageRequest,
  parseBingHtmlResults,
  parseBingImageMeta,
  parseYouTubeResultsFromHtml,
  tryEvaluateSafeMath,
  tryEvaluateUnitOrCurrency,
  unwrapTrackingRedirectUrl,
} from '../src/server/googleSearchEngine.ts';
import {
  buildStealthYouTubeHtml,
  clearYouTubeWatchHistory,
  evaluateYouTubeHellholeTrigger,
  extractVideoCards,
  getYouTubeWatchHistory,
  isYouTubePageUrl,
  parseTimestampParam,
  parseVttCues,
  rankNextVideos,
  recordYouTubeWatchHistory,
  type YouTubeUpstreamFetcher,
} from '../src/server/youtubeEngine.ts';
import {
  ChromiumEngineManager,
  clampViewportDimension,
  findChromiumExecutable,
  isTrackerHostname,
  normalizeAndValidateChromiumUrl,
} from '../src/server/chromiumEngine.ts';
import {
  ADMIN_REENTRY_PASSCODE,
  BUREAUCRAT_PASSCODE,
  TARPIT_PROFILES,
  advanceTarpitState,
  buildFullLockdownSettings,
  canAccessBureaucratSettings,
  canAccessItHellHole,
  createInitialTarpitState,
  formatQueueWaitLabel,
  generateDecoyAuditTranscript,
  generateOfficialItComplianceBadge,
} from '../src/services/itHellHole.ts';
import {
  applyRootThemeClasses,
  normalizeThemeMode,
  toggleThemeMode,
} from '../src/services/themeService.ts';
import {
  WebTrafficService,
  sanitizeTrafficUrl,
} from '../src/server/webTrafficServer.ts';
import { rewriteHtmlForCorsProxy } from '../src/server/cfCorsProxyServer.ts';

test('geminiAdminServer defaults to real Gemini Flash-Lite model', () => {
  assert.equal(DEFAULT_ADMIN_GEMINI_MODEL, 'gemini-3.1-flash-lite');
  assert.equal(ADMIN_GEMINI_MODELS[0]?.id, 'gemini-3.1-flash-lite');
  assert.equal(
    ADMIN_GEMINI_MODELS.some((m) => m.id === 'gemini-4-hydrogen'),
    true
  );
});

test('fortressCipher frames, unframes, and masks wire headers cleanly', () => {
  const payload = Buffer.from('NovaOS verification packet', 'utf8');
  const framed = frameWithRandomPadding(payload, 256, (slice) => {
    crypto.randomFillSync(slice);
  });
  assert.equal(framed.length >= 256, true);
  const unframed = Buffer.from(unframePaddedPayload(framed));
  assert.equal(unframed.toString('utf8'), 'NovaOS verification packet');

  const wireMaskKey = crypto.randomBytes(32);
  const salt = crypto.randomBytes(32);
  const hdr = buildMaskedWireHeader(wireMaskKey, salt, 1, 1, 42, crypto.randomBytes(8));
  const decoded = unmaskWireHeader(wireMaskKey, salt, hdr, 1);
  assert.equal(decoded.seq, 42);
  assert.equal(decoded.flags, 1);

  const key100 = formatAlphanumericKey100(crypto.randomBytes(128));
  assert.equal(key100.length >= 100, true);
});

test('resolveSafeWorkspacePath blocks traversal, secrets, and binaries', () => {
  assert.throws(() => resolveSafeWorkspacePath('../etc/passwd'), /Path traversal|Invalid/);
  assert.throws(() => resolveSafeWorkspacePath('.env'), /restricted/);
  assert.throws(() => resolveSafeWorkspacePath('node_modules/react/package.json'), /restricted/);
  assert.throws(() => resolveSafeWorkspacePath('public/assets/logo.png', { allowMissing: true }), /Binary/);

  const valid = resolveSafeWorkspacePath('src/services/appRegistry.ts');
  assert.equal(valid.relPath, 'src/services/appRegistry.ts');
});

test('appRegistry isolates guest sessions from online-only and admin apps', () => {
  const guestApps = appRegistry.getApps(true, true);
  const ids = new Set(guestApps.map((a) => a.id));

  assert.equal(ids.has('browser'), false);
  assert.equal(ids.has('messages'), false);
  assert.equal(ids.has('weather'), false);
  assert.equal(ids.has('fileshare'), true);
  assert.equal(ids.has('flights'), false);
  assert.equal(ids.has('admindash'), false);

  assert.equal(ids.has('writer'), true);
  assert.equal(ids.has('terminal'), true);
  assert.equal(ids.has('calc'), true);

  const adminApps = appRegistry.getApps(true, false);
  assert.equal(adminApps.some((a) => a.id === 'admindash'), true);
  assert.equal(adminApps.some((a) => a.id === 'flights'), true);
});

test('adminEncryptedMessagesService rejects malformed packets and stores valid envelopes', () => {
  assert.throws(
    () =>
      adminEncryptedMessagesService.addPacket({
        channel: 'ops-command',
        keyFingerprint: 'AABBCCDD',
        saltB64: 'bad',
        ivB64: 'bad',
        ciphertextB64: 'bad',
        hmacB64: 'bad',
      }),
    /Malformed encrypted packet/
  );

  const created = adminEncryptedMessagesService.addPacket({
    channel: 'ops-command',
    keyFingerprint: 'TEST-FP-01',
    saltB64: crypto.randomBytes(16).toString('base64'),
    ivB64: crypto.randomBytes(12).toString('base64'),
    ciphertextB64: crypto.randomBytes(32).toString('base64'),
    hmacB64: crypto.randomBytes(64).toString('base64'),
  });

  try {
    const listed = adminEncryptedMessagesService.listPackets('ops-command');
    assert.equal(listed.packets.some((p) => p.id === created.id), true);
  } finally {
    const deleted = adminEncryptedMessagesService.deletePacket(created.id);
    assert.equal(deleted, true);
  }
});

test('synthEngine includes real Bb and Eb brass/woodwinds and supports global transposition on any instrument', () => {
  const bbBrass = INSTRUMENTS.filter((i) => i.family === 'brass' && i.transpositionKey === 'Bb');
  const ebBrass = INSTRUMENTS.filter((i) => i.family === 'brass' && i.transpositionKey === 'Eb');
  const bbWinds = INSTRUMENTS.filter((i) => i.family === 'woodwinds' && i.transpositionKey === 'Bb');
  const ebWinds = INSTRUMENTS.filter((i) => i.family === 'woodwinds' && i.transpositionKey === 'Eb');

  assert.equal(bbBrass.length >= 4, true);
  assert.equal(ebBrass.length >= 3, true);
  assert.equal(bbWinds.length >= 3, true);
  assert.equal(ebWinds.length >= 3, true);

  for (const inst of INSTRUMENTS) {
    assert.equal(inst.oscs.length >= 1, true, `${inst.id} has oscillators`);
    assert.equal(inst.attack > 0 && inst.release > 0, true, `${inst.id} has valid ADSR`);
    assert.equal(inst.filterStartHz >= 100 && inst.filterEndHz >= 80, true, `${inst.id} has valid filter`);
  }

  const piano = INSTRUMENTS.find((i) => i.id === 'grand_piano');
  const trumpet = INSTRUMENTS.find((i) => i.id === 'trumpet');
  const altoSax = INSTRUMENTS.find((i) => i.id === 'alto_sax');
  const ebClarinet = INSTRUMENTS.find((i) => i.id === 'eb_soprano_clarinet');

  assert.ok(piano && trumpet && altoSax && ebClarinet);
  assert.equal(resolveTransposeSemitones(piano, 'auto'), 0);
  assert.equal(resolveTransposeSemitones(trumpet, 'auto'), -2);
  assert.equal(resolveTransposeSemitones(altoSax, 'auto'), -9);
  assert.equal(resolveTransposeSemitones(ebClarinet, 'auto'), 3);

  // Any instrument can be played in Concert C, Bb, Eb (+3), or Eb (-9)
  assert.equal(resolveTransposeSemitones(piano, 'Bb'), -2);
  assert.equal(resolveTransposeSemitones(piano, 'Eb_high'), 3);
  assert.equal(resolveTransposeSemitones(piano, 'Eb_alto'), -9);
  assert.equal(resolveTransposeSemitones(altoSax, 'C'), 0);

  // Written C4 (261.6256 Hz) in Bb sounds Bb3 (~233.08 Hz)
  const bbFreq = transposeFrequency(261.625565, -2);
  assert.ok(Math.abs(bbFreq - 233.0819) < 0.01);

  // Written C4 in Eb (+3) sounds Eb4 (~311.13 Hz)
  const ebHighFreq = transposeFrequency(261.625565, 3);
  assert.ok(Math.abs(ebHighFreq - 311.127) < 0.01);

  // Written C4 in Eb (-9) sounds Eb3 (~155.56 Hz)
  const ebAltoFreq = transposeFrequency(261.625565, -9);
  assert.ok(Math.abs(ebAltoFreq - 155.5635) < 0.01);
});

test('parseSudoCommandText parses $Sudo and plain directives accurately', () => {
  const nukeCmd = parseSudoCommandText('$Sudo start nuke');
  assert.equal(nukeCmd.isSudo, true);
  assert.equal(nukeCmd.directive, 'start nuke');
  assert.equal(nukeCmd.normalizedCommand, '$Sudo start nuke');

  const kahootCmd = parseSudoCommandText('$sudo give 10000 Kahoot points');
  assert.equal(kahootCmd.isSudo, true);
  assert.equal(kahootCmd.directive, 'give 10000 Kahoot points');
  assert.equal(kahootCmd.normalizedCommand, '$Sudo give 10000 Kahoot points');

  const plain = parseSudoCommandText('matrix rain');
  assert.equal(plain.isSudo, false);
  assert.equal(plain.normalizedCommand, '$Sudo matrix rain');
});

test('userDirectoryService records emails, GPS coordinates, consents, and cleans up cleanly', () => {
  const testId = `test-client-${Date.now()}`;
  try {
    const rec = userDirectoryService.recordTelemetry({
      clientId: testId,
      username: 'TelemetryTestUser',
      email: 'TestUser@Example.com',
      ipAddress: '203.0.113.42',
      userAgent: 'NovaTestAgent/1.0',
      language: 'en-US',
      platform: 'Linux',
      screenResolution: '1920x1080',
      cookiesConsent: 'allowed',
      locationConsent: 'allowed',
      location: {
        city: 'Honolulu',
        region: 'Hawaii',
        country: 'US',
        lat: 21.30694,
        lon: -157.85833,
        accuracyMeters: 15,
        timezone: 'Pacific/Honolulu',
        source: 'gps',
      },
      incrementVisit: true,
    });

    assert.ok(rec);
    assert.equal(rec.username, 'TelemetryTestUser');
    assert.equal(rec.emails.includes('testuser@example.com'), true);
    assert.equal(rec.location?.city, 'Honolulu');
    assert.equal(rec.location?.source, 'gps');

    const dir = userDirectoryService.getAggregatedDirectory();
    const foundUser = dir.users.find((u) => u.clientId === testId);
    assert.ok(foundUser);
    assert.equal(foundUser.ipAddress, '203.0.113.42');
    assert.equal(dir.emails.some((e) => e.email === 'testuser@example.com' && e.clientId === testId), true);
    assert.equal(dir.locations.some((l) => l.clientId === testId && l.location.city === 'Honolulu'), true);
  } finally {
    const deleted = userDirectoryService.deleteRecord(testId);
    assert.equal(deleted, true);
  }
});

test('adsbFlightServer decodes airlines and classifies FINAL/ARR/DEP/GND/EMERG flights cleanly', () => {
  assert.equal(decodeAirlineFromCallsign('HAL10'), 'Hawaiian Airlines');
  assert.equal(decodeAirlineFromCallsign('UAL363'), 'United Airlines');
  assert.equal(decodeAirlineFromCallsign('N123AB'), 'General Aviation');

  const phnl = {
    icao: 'PHNL',
    iata: 'HNL',
    name: 'Daniel K. Inouye Intl',
    location: 'Honolulu, HI',
    country: 'US',
    lat: 21.3187,
    lon: -157.922,
    altFeet: 13,
  };

  // Approach toward PHNL (bearing from PHNL = 90 deg East, inbound track = 270 deg West)
  const finalFlight = normalizeAdsbAircraft(
    {
      hex: 'a1b2c3',
      flight: 'HAL42 ',
      r: 'N481HA',
      t: 'A332',
      alt_baro: 1800,
      gs: 150,
      baro_rate: -750,
      track: 270,
      dst: 7.5,
      dir: 90,
      squawk: '3412',
    },
    phnl
  );
  assert.equal(finalFlight.phase, 'FINAL');
  assert.equal(finalFlight.boardBucket, 'arr');
  assert.equal(finalFlight.airline, 'Hawaiian Airlines');
  assert.equal(finalFlight.etaLabel, 'IN 3M');

  // Departure climbing out
  const depFlight = normalizeAdsbAircraft(
    {
      hex: 'd4e5f6',
      flight: 'UAL219',
      t: 'B772',
      alt_baro: 6400,
      gs: 280,
      baro_rate: 1900,
      track: 70,
      dst: 14,
      dir: 70,
    },
    phnl
  );
  assert.equal(depFlight.phase, 'DEP');
  assert.equal(depFlight.boardBucket, 'dep');
  assert.equal(depFlight.etaLabel, 'DEP+3M');

  // Ground taxi
  const gndFlight = normalizeAdsbAircraft(
    {
      hex: '112233',
      flight: 'SWA2624',
      alt_baro: 'ground',
      gs: 14,
      dst: 0.4,
      dir: 180,
    },
    phnl
  );
  assert.equal(gndFlight.phase, 'TAXI');
  assert.equal(gndFlight.boardBucket, 'gnd');
  assert.equal(gndFlight.etaLabel, 'TAXI');

  // Emergency squawk 7700
  const emergFlight = normalizeAdsbAircraft(
    {
      hex: '998877',
      flight: 'FDX901',
      alt_baro: 12000,
      gs: 300,
      squawk: '7700',
      track: 270,
      dst: 20,
      dir: 90,
    },
    phnl
  );
  assert.equal(emergFlight.phase, 'EMERG');
});

test('parseAnCommand parses Amadeus Neutral Availability syntax AN15DECJFKLAX cleanly', () => {
  const std = parseAnCommand('AN15DECJFKLAX');
  assert.ok(std);
  assert.equal(std.dateStr, '15DEC');
  assert.equal(std.origin, 'JFK');
  assert.equal(std.dest, 'LAX');
  assert.equal(std.airlineFilter, null);
  assert.equal(std.command, 'AN15DECJFKLAX');

  const spaced = parseAnCommand('an 5dec hnl lax /aaa');
  assert.ok(spaced);
  assert.equal(spaced.dateStr, '05DEC');
  assert.equal(spaced.origin, 'HNL');
  assert.equal(spaced.dest, 'LAX');
  assert.equal(spaced.airlineFilter, 'AA');

  const single = parseAnCommand('AN15DECJFK');
  assert.ok(single);
  assert.equal(single.origin, 'JFK');
  assert.equal(single.dest, 'JFK');

  assert.equal(parseAnCommand('PHNL'), null);
});

test('ShopStoreService starts empty, lets anyone list items for price or best offer, handles offers & stock atomically, and has no DPRK mode', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novaos-shop-test-'));
  const storeFile = path.join(tmpDir, 'shop.json');

  try {
    const store = new ShopStoreService(storeFile);
    const initial = store.getState();

    // Only custom/user additions appear — no pre-seeded SKUs and no DPRK mode
    assert.equal(initial.products.length, 0);
    assert.equal((initial.modes as any).northKoreaMode, undefined);
    assert.equal((initial.modes as any).kpwRate, undefined);
    assert.equal(/pyongyang|dprk|north korea/i.test(initial.modes.stateNotice), false);

    // Community seller lists a jacket with price_or_offer starting out of stock
    const jacketAdded = store.upsertProduct({
      name: 'Nova Heavyweight Boxy Tee',
      merchant: 'NOVA STUDIO',
      sellerName: 'AlexSeller',
      sellerClientId: 'usr_seller_1',
      category: 'Apparel',
      specs: '320 GSM Heavyweight',
      priceCents: 4800,
      pricingMode: 'price_or_offer',
      imageKey: 'obsidian_boxy',
      stockByVariant: { S: 0, M: 0, L: 0, XL: 0, XXL: 0 },
    });

    // Another user lists an item as Best Offer Only
    const offerOnlyAdded = store.upsertProduct({
      name: 'Vintage Film Camera',
      sellerName: 'Guest Seller',
      sellerClientId: 'usr_seller_2',
      category: 'Electronics',
      specs: 'Tested Working',
      pricingMode: 'best_offer',
      imageKey: 'studio_card',
      stockByVariant: { Standard: 1 },
    });

    assert.equal(offerOnlyAdded.state.products.length, 2);
    const teeId = jacketAdded.product.id;
    const camId = offerOnlyAdded.product.id;

    // Best Offer Only item cannot be checked out at $0 directly
    assert.throws(
      () =>
        store.purchaseCart({
          items: [{ productId: camId, variant: 'Standard', quantity: 1 }],
        }),
      /best offer/i
    );

    // Purchase fails on sold-out item
    assert.throws(
      () =>
        store.purchaseCart({
          items: [{ productId: teeId, variant: 'M', quantity: 1 }],
        }),
      /sold out/i
    );

    // Admin restocks only sold-out SKUs (should touch tee, leave camera untouched)
    const restocked = store.restockProduct({ onlySoldOut: true, delta: 12 });
    assert.equal(restocked.touchedSkus, 1);
    const reloadedTee = restocked.state.products.find((p) => p.id === teeId)!;
    assert.equal(reloadedTee.stockByVariant.M, 12);

    // Buyer submits Best Offer on Camera, unauthorized user cannot accept, seller accepts & decrements stock
    const offered = store.submitOffer({
      productId: camId,
      buyerName: 'Collector',
      buyerClientId: 'usr_buyer_1',
      amountCents: 12500,
      note: 'Can pick up today',
    });
    assert.equal(offered.offer.status, 'pending');

    assert.throws(
      () =>
        store.respondToOffer({
          productId: camId,
          offerId: offered.offer.id,
          decision: 'accept',
          requesterClientId: 'usr_random_user',
          isAdmin: false,
        }),
      /only the seller/i
    );

    const accepted = store.respondToOffer({
      productId: camId,
      offerId: offered.offer.id,
      decision: 'accept',
      requesterClientId: 'usr_seller_2',
      isAdmin: false,
    });
    assert.equal(accepted.offer.status, 'accepted');
    assert.equal(
      accepted.state.products.find((p) => p.id === camId)!.stockByVariant.Standard,
      0
    );

    // Direct checkout works for price_or_offer listing
    const purchased = store.purchaseCart({
      items: [{ productId: teeId, variant: 'M', quantity: 2 }],
    });
    assert.equal(purchased.totalUnits, 2);
    assert.equal(purchased.totalCents, 4800 * 2);
    assert.equal(purchased.state.products.find((p) => p.id === teeId)!.stockByVariant.M, 10);

    // Non-owner cannot delete another seller's listing, owner can delete
    assert.throws(
      () => store.deleteProduct(teeId, { requesterClientId: 'usr_other', isAdmin: false }),
      /only the seller/i
    );
    const afterDelete = store.deleteProduct(teeId, {
      requesterClientId: 'usr_seller_1',
      isAdmin: false,
    });
    assert.equal(afterDelete.products.some((p) => p.id === teeId), false);

    // App registry exposes the Shop app to regular users and guests alike
    assert.equal(appRegistry.getApps(false, false).some((a) => a.id === 'shop'), true);
    assert.equal(appRegistry.getApps(false, true).some((a) => a.id === 'shop'), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('GeminiThreadStore generates unique 4-char alphanumeric save codes, persists, updates, and deletes threads cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novaos-threads-test-'));
  const threadFile = path.join(tmpDir, 'gemini-threads.json');

  try {
    assert.equal(normalizeThreadSaveCode('a7k2'), 'A7K2');
    assert.equal(normalizeThreadSaveCode(' 9x-4m '), '9X4M');
    assert.equal(normalizeThreadSaveCode('abc'), null);
    assert.equal(normalizeThreadSaveCode('abcde'), null);

    const codeSet = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const code = generateThreadSaveCode(codeSet);
      assert.match(code, /^[A-Z0-9]{4}$/);
      assert.equal(codeSet.has(code), false);
      codeSet.add(code);
    }

    const store = new GeminiThreadStore(threadFile);
    const saved = store.saveThread({
      model: 'gemini-4-hydrogen',
      codeControlEnabled: true,
      includeContext: false,
      messages: [
        { id: 'u1', role: 'user', text: 'Inspect security tunnel metrics', createdAt: 1000 },
        { id: 'm1', role: 'model', text: 'Verified ECDH P-521 tunnel.', createdAt: 1001 },
      ],
    });

    assert.match(saved.code, /^[A-Z0-9]{4}$/);
    assert.equal(saved.title, 'Inspect security tunnel metrics');
    assert.equal(saved.messages.length, 2);

    // Update existing thread keeping the exact same 4-char code
    const updated = store.saveThread({
      code: saved.code.toLowerCase(),
      model: 'gemini-4-hydrogen',
      messages: [
        ...saved.messages,
        { id: 'u2', role: 'user', text: 'Summarize status', createdAt: 1002 },
      ],
    });
    assert.equal(updated.code, saved.code);
    assert.equal(updated.messages.length, 3);

    // Reload from disk and fetch case-insensitively
    const reloadedStore = new GeminiThreadStore(threadFile);
    const fetched = reloadedStore.getByCode(saved.code.toLowerCase());
    assert.ok(fetched);
    assert.equal(fetched.messages.length, 3);
    assert.equal(reloadedStore.listSummaries().length, 1);

    // Reject invalid save codes on save
    assert.throws(
      () =>
        reloadedStore.saveThread({
          code: 'BADCODE',
          messages: [{ id: 'u1', role: 'user', text: 'hi', createdAt: 1 }],
        }),
      /4 alphanumeric/i
    );

    assert.equal(reloadedStore.deleteByCode(saved.code), true);
    assert.equal(reloadedStore.getByCode(saved.code), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mla9CitationEngine formats websites, journals with 3+ authors, books, AI prompts, dates, in-text citations, and sorting per MLA 9', () => {
  // Date abbreviations (May/June/July un-abbreviated, Sept. abbreviated)
  assert.equal(formatMlaDate('2026-03-15'), '15 Mar. 2026');
  assert.equal(formatMlaDate('2026-06-04'), '4 June 2026');
  assert.equal(formatMlaDate('2026-09-21'), '21 Sept. 2026');
  assert.equal(toMlaTitleCase('the art of war and peace'), 'The Art of War and Peace');

  // Website with 2 authors, URL protocol stripped, accessed date
  const web = createEmptyCitation('website');
  web.authors = [
    { id: '1', firstName: 'Jane', middleName: '', lastName: 'Smith', isOrganization: false },
    { id: '2', firstName: 'John', middleName: '', lastName: 'Doe', isOrganization: false },
  ];
  web.title = 'Understanding Quantum Decoherence';
  web.containerTitle = 'Quanta Magazine';
  web.publicationDate = '2026-05-12';
  web.url = 'https://www.quantamagazine.org/quantum-decoherence';
  web.accessedDate = '2026-11-24';

  const webOut = formatMla9Citation(web);
  assert.equal(
    webOut.plainText,
    'Smith, Jane, and John Doe. "Understanding Quantum Decoherence." Quanta Magazine, 12 May 2026, www.quantamagazine.org/quantum-decoherence. Accessed 24 Nov. 2026.'
  );
  assert.equal(
    webOut.html.includes('<i>Quanta Magazine</i>'),
    true
  );
  assert.equal(webOut.inTextParenthetical, '(Smith and Doe)');

  // Journal with 3+ authors -> et al., Secondary Database Container, DOI kept with https://doi.org/
  const journal = createEmptyCitation('journal');
  journal.authors = [
    { id: '1', firstName: 'Ziad', middleName: '', lastName: 'Obermeyer', isOrganization: false },
    { id: '2', firstName: 'Brian', middleName: '', lastName: 'Powers', isOrganization: false },
    { id: '3', firstName: 'Christine', middleName: '', lastName: 'Vogeli', isOrganization: false },
  ];
  journal.title = 'Dissecting Racial Bias';
  journal.containerTitle = 'Science';
  journal.volume = '366';
  journal.issue = '6464';
  journal.publicationDate = '2019-10-25';
  journal.pages = '447-453';
  journal.secondaryContainer = 'JSTOR';
  journal.doi = '10.1126/science.aax2342';

  const journalOut = formatMla9Citation(journal, { inTextPage: '449' });
  assert.equal(
    journalOut.plainText,
    'Obermeyer, Ziad, et al. "Dissecting Racial Bias." Science, vol. 366, no. 6464, 25 Oct. 2019, pp. 447-453. JSTOR, https://doi.org/10.1126/science.aax2342.'
  );
  assert.equal(journalOut.html.includes('<i>Science</i>'), true);
  assert.equal(journalOut.html.includes('<i>JSTOR</i>'), true);
  assert.equal(journalOut.inTextParenthetical, '(Obermeyer et al. 449)');

  // Generative AI prompt citation per MLA 9 guidance
  const aiCit = createEmptyCitation('ai');
  aiCit.title = 'Summarize themes in Frankenstein';
  aiCit.containerTitle = 'ChatGPT';
  aiCit.version = '4o version';
  aiCit.publisher = 'OpenAI';
  aiCit.publicationDate = '2026-11-24';
  aiCit.url = 'https://chatgpt.com/share/abc';

  const aiOut = formatMla9Citation(aiCit);
  assert.equal(
    aiOut.plainText,
    '"Summarize themes in Frankenstein" prompt. ChatGPT, 4o version, OpenAI, 24 Nov. 2026, chatgpt.com/share/abc.'
  );

  // Alphabetical Works Cited sorting ignores leading articles for title-first entries
  const noAuthorA = createEmptyCitation('book');
  noAuthorA.authors = [];
  noAuthorA.title = 'The Zebra Atlas';
  noAuthorA.publisher = 'Oxford UP';
  noAuthorA.publicationDate = '2024';

  const sorted = sortMlaCitations([noAuthorA, journal, web]);
  assert.equal(sorted[0].item.id, journal.id); // Obermeyer
  assert.equal(sorted[1].item.id, web.id); // Smith
  assert.equal(sorted[2].item.id, noAuthorA.id); // Zebra (ignoring "The")

  // URL hint parser extracts YouTube & NYTimes cleanly
  const ytHint = parseUrlOrDoiHint('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(ytHint.sourceType, 'video');
  assert.equal(ytHint.containerTitle, 'YouTube');

  // App registry includes citations app for all users including guests
  assert.equal(appRegistry.getApps(false, true).some((a) => a.id === 'citations'), true);
});

test('citationMetadataServer extracts Highwire Press journal tags, JSON-LD news metadata, HTML entities, and blocks restricted URLs', async () => {
  // 1. Scholarly journal HTML with Highwire Press citation_* tags
  const journalHtml = `<!doctype html>
  <html>
    <head>
      <title>Climate Modeling in 2026 | Nature Climate</title>
      <meta name="citation_title" content="Climate &amp; Ocean Modeling in 2026" />
      <meta name="citation_author" content="Lovelace, Ada" />
      <meta name="citation_author" content="Turing, Alan M." />
      <meta name="citation_journal_title" content="Nature Climate Change" />
      <meta name="citation_publisher" content="Springer Nature" />
      <meta name="citation_publication_date" content="2026/04/18" />
      <meta name="citation_volume" content="16" />
      <meta name="citation_issue" content="4" />
      <meta name="citation_firstpage" content="310" />
      <meta name="citation_lastpage" content="324" />
      <meta name="citation_doi" content="10.1038/s41558-026-0001-x" />
    </head>
    <body></body>
  </html>`;

  const journalMeta = extractMetadataFromHtml(
    journalHtml,
    'https://www.nature.com/articles/s41558-026-0001-x'
  );
  assert.equal(journalMeta.sourceType, 'journal');
  assert.equal(journalMeta.title, 'Climate & Ocean Modeling in 2026');
  assert.equal(journalMeta.containerTitle, 'Nature Climate Change');
  assert.equal(journalMeta.publisher, 'Springer Nature');
  assert.equal(journalMeta.publicationDate, '2026-04-18');
  assert.equal(journalMeta.volume, '16');
  assert.equal(journalMeta.issue, '4');
  assert.equal(journalMeta.pages, '310-324');
  assert.equal(journalMeta.doi, '10.1038/s41558-026-0001-x');
  assert.equal(journalMeta.authors.length, 2);
  assert.equal(journalMeta.authors[0]?.firstName, 'Ada');
  assert.equal(journalMeta.authors[0]?.lastName, 'Lovelace');
  assert.equal(journalMeta.authors[1]?.firstName, 'Alan');
  assert.equal(journalMeta.authors[1]?.middleName, 'M.');
  assert.equal(journalMeta.authors[1]?.lastName, 'Turing');

  // 2. News article HTML with JSON-LD @graph, OpenGraph site_name, HTML entities, and site suffix stripping
  const newsHtml = `<!doctype html>
  <html>
    <head>
      <title>Breakthrough Battery Tech Announced &ndash; The New York Times</title>
      <meta property="og:site_name" content="The New York Times" />
      <meta property="og:title" content="Breakthrough Battery Tech Announced | The New York Times" />
      <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "NewsArticle",
              "headline": "Why Grid Batteries Just Got Cheaper &amp; Smarter",
              "datePublished": "2026-08-09T14:22:00Z",
              "author": [
                { "@type": "Person", "name": "Elena Vance" },
                { "@type": "Person", "givenName": "Marcus", "familyName": "Chen" }
              ],
              "publisher": { "@type": "Organization", "name": "The New York Times Company" }
            }
          ]
        }
      </script>
    </head>
    <body></body>
  </html>`;

  const newsMeta = extractMetadataFromHtml(
    newsHtml,
    'https://www.nytimes.com/2026/08/09/climate/grid-batteries.html'
  );
  assert.equal(newsMeta.sourceType, 'news');
  assert.equal(newsMeta.title, 'Why Grid Batteries Just Got Cheaper & Smarter');
  assert.equal(newsMeta.containerTitle, 'The New York Times');
  assert.equal(newsMeta.publisher, 'The New York Times Company');
  assert.equal(newsMeta.publicationDate, '2026-08-09');
  assert.equal(newsMeta.authors.length, 2);
  assert.equal(newsMeta.authors[0]?.lastName, 'Vance');
  assert.equal(newsMeta.authors[1]?.firstName, 'Marcus');
  assert.equal(newsMeta.authors[1]?.lastName, 'Chen');

  // 3. Private/reserved IP & URL validation safeguards
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('172.16.4.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);

  await assert.rejects(() => validatePublicHttpUrl('http://localhost:3000/secret'), /not permitted/i);
  await assert.rejects(() => validatePublicHttpUrl('http://127.0.0.1:8080'), /not permitted/i);
  await assert.rejects(() => validatePublicHttpUrl('http://[::1]/'), /not permitted/i);
  await assert.rejects(() => validatePublicHttpUrl('http://169.254.169.254/latest/meta-data/'), /not permitted/i);
  await assert.rejects(() => validatePublicHttpUrl('http://10.0.0.1/admin'), /not permitted/i);
  await assert.rejects(() => validatePublicHttpUrl('ftp://example.com/file.txt'), /http:\/\//i);
  await assert.rejects(() => validatePublicHttpUrl('https://user:pass@example.com/'), /credentials/i);
});

test('googleSearchEngine evaluates safe math, unit conversions, tracking unwraps, Bing SERP/images, and YouTube cards', async () => {
  assert.equal(tryEvaluateSafeMath('(12 + 8) * 3 / 2'), '(12 + 8) * 3 / 2 = 30');
  assert.equal(tryEvaluateSafeMath('15% off 200'), '15% off 200 = 170');
  assert.equal(tryEvaluateSafeMath('sqrt(144) + 2^3'), 'sqrt(144) + 2^3 = 20');
  assert.equal(tryEvaluateSafeMath('2026-11-25'), null);
  assert.equal(tryEvaluateSafeMath('process.exit(1)'), null);

  const tempConv = await tryEvaluateUnitOrCurrency('100 c to f');
  assert.equal(tempConv?.value, '100 °C = 212 °F');
  const lenConv = await tryEvaluateUnitOrCurrency('5 km in miles');
  assert.equal(lenConv?.value.includes('3.10686 miles'), true);
  const dataConv = await tryEvaluateUnitOrCurrency('2 gb to mb');
  assert.equal(dataConv?.value, '2 GB = 2048 MB');

  assert.equal(isCleanGooglePageRequest(new URL('https://www.google.com/webhp')), true);
  assert.equal(isCleanGooglePageRequest(new URL('https://www.google.com/search?q=nova')), true);
  assert.equal(isCleanGooglePageRequest(new URL('https://www.google.com/s2/favicons?domain=example.com')), false);
  assert.equal(isCleanGooglePageRequest(new URL('https://news.google.com/rss')), false);

  const b64Target = Buffer.from('https://developer.mozilla.org/en-US/docs/Web', 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const unwrapped = unwrapTrackingRedirectUrl(`https://www.bing.com/ck/a?u=a1${b64Target}`);
  assert.equal(unwrapped, 'https://developer.mozilla.org/en-US/docs/Web');

  const bingSample = `
    <ol id="b_results">
      <li class="b_algo">
        <h2><a href="https://www.bing.com/ck/a?u=a1${b64Target}">MDN Web &amp; Docs</a></h2>
        <div class="b_caption"><p>Resources for developers, by developers.</p></div>
      </li>
    </ol>`;
  const hits: Array<{ title: string; url: string; snippet: string }> = [];
  parseBingHtmlResults(bingSample, (title, url, snippet) => {
    hits.push({ title, url: unwrapTrackingRedirectUrl(url), snippet });
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.title, 'MDN Web & Docs');
  assert.equal(hits[0]?.url, 'https://developer.mozilla.org/en-US/docs/Web');
  assert.equal(hits[0]?.snippet, 'Resources for developers, by developers.');

  const imgSample = `<a class="iusc" m="{&quot;murl&quot;:&quot;https://example.com/photo.jpg&quot;,&quot;turl&quot;:&quot;https://example.com/thumb.jpg&quot;,&quot;purl&quot;:&quot;https://www.example.com/gallery&quot;,&quot;t&quot;:&quot;Mountain Sunrise&quot;}"></a>`;
  const imgs = parseBingImageMeta(imgSample);
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0]?.murl, 'https://example.com/photo.jpg');
  assert.equal(imgs[0]?.domain, 'example.com');
  assert.equal(imgs[0]?.title, 'Mountain Sunrise');

  const ytSample = `<script>var ytInitialData = {"contents":{"twoColumnSearchResultsRenderer":{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":{"contents":[{"videoRenderer":{"videoId":"dQw4w9WgXcQ","title":{"runs":[{"text":"Test Clip"}]},"ownerText":{"runs":[{"text":"Demo Channel"}]},"lengthText":{"simpleText":"3:32"},"shortViewCountText":{"simpleText":"1.2M views"}}}]}}]}}}}};</script>`;
  const ytHits = parseYouTubeResultsFromHtml(ytSample);
  assert.equal(ytHits.length, 1);
  assert.equal(ytHits[0]?.id, 'dQw4w9WgXcQ');
  assert.equal(ytHits[0]?.duration, '3:32');
});

test('youtubeEngine parses ?t= timestamps, VTT cues cleanly, and detects YouTube URLs', () => {
  assert.equal(isYouTubePageUrl(new URL('https://www.youtube.com/results?search_query=lofi')), true);
  assert.equal(isYouTubePageUrl(new URL('https://youtu.be/dQw4w9WgXcQ')), true);
  assert.equal(isYouTubePageUrl(new URL('https://www.youtube.com/embed/dQw4w9WgXcQ')), true);
  assert.equal(isYouTubePageUrl(new URL('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')), true);
  assert.equal(isYouTubePageUrl(new URL('https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ')), false);

  assert.equal(parseTimestampParam('90'), 90);
  assert.equal(parseTimestampParam('1m30s'), 90);
  assert.equal(parseTimestampParam('1h2m3s'), 3723);
  assert.equal(parseTimestampParam('invalid'), 0);

  const sampleVtt = `WEBVTT

00:00:01.000 --> 00:00:04.000
<c>Hello &amp; welcome</c>

00:00:01.000 --> 00:00:04.000
Hello &amp; welcome

01:02:03.500 --> 01:02:06.000
Final chapter note`;
  const cues = parseVttCues(sampleVtt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0]?.startSec, 1);
  assert.equal(cues[0]?.timeLabel, '0:01');
  assert.equal(cues[0]?.text, 'Hello & welcome');
  assert.equal(cues[1]?.startSec, 3723);
  assert.equal(cues[1]?.timeLabel, '1:02:03');
});

test('youtubeEngine proxies resolved streams, suppresses LOGIN_REQUIRED bot walls, and falls back to strict-origin nocookie player', async () => {
  const seenTimeouts: number[] = [];
  const mockFetcher: YouTubeUpstreamFetcher = async (url, init) => {
    if (init?.timeoutMs) seenTimeouts.push(init.timeoutMs);
    if (url.includes('/youtubei/v1/player')) {
      const jsonBody = {
        playabilityStatus: { status: 'OK' },
        videoDetails: { videoId: 'dQw4w9WgXcQ', title: 'Mock Video', author: 'Mock Author' },
        streamingData: {
          formats: [
            {
              itag: 18,
              qualityLabel: '360p',
              mimeType: 'video/mp4',
              url: 'https://rr1---sn-mock.googlevideo.com/videoplayback?itag=18',
              height: 360,
            },
          ],
        },
      };
      return {
        response: new Response(JSON.stringify(jsonBody), { status: 200 }),
        finalUrl: url,
        text: async () => JSON.stringify(jsonBody),
        json: async () => jsonBody,
        status: 200,
      };
    }
    const html = `<html><script>var ytInitialData = {};</script><script>"INNERTUBE_API_KEY":"mock_key"</script></html>`;
    return {
      response: new Response(html, { status: 200 }),
      finalUrl: url,
      text: async () => html,
      json: async () => ({}),
      status: 200,
    };
  };

  const watchRes = await buildStealthYouTubeHtml(
    new URL('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    false,
    mockFetcher
  );
  assert.ok(watchRes);
  assert.equal(watchRes.status, 200);
  assert.equal(watchRes.html.includes('id="ytMainVideo"'), true);
  assert.equal(watchRes.html.includes('__WS_SUGGEST__'), true);
  assert.equal(watchRes.html.includes('data-yt-direct'), false);
  assert.ok(seenTimeouts.length >= 2);

  const embedRes = await buildStealthYouTubeHtml(
    new URL('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42'),
    false,
    mockFetcher
  );
  assert.ok(embedRes);
  assert.equal(embedRes.status, 200);
  assert.equal(embedRes.html.includes('id="ytMainVideo"'), true);

  // Bot-gated server response must NEVER expose "Sign in to confirm you're not a bot"
  const botGatedFetcher: YouTubeUpstreamFetcher = async (url) => {
    if (url.includes('/youtubei/v1/player')) {
      const jsonBody = {
        playabilityStatus: {
          status: 'LOGIN_REQUIRED',
          reason: 'Sign in to confirm you’re not a bot',
        },
        videoDetails: { videoId: 'mT5rCWkn8FI', title: 'Test Clip', author: 'Creator' },
      };
      return {
        response: new Response(JSON.stringify(jsonBody), { status: 200 }),
        finalUrl: url,
        text: async () => JSON.stringify(jsonBody),
        json: async () => jsonBody,
        status: 200,
      };
    }
    if (url.includes('piped')) {
      return {
        response: new Response('{"error":"SignInConfirmNotBotException"}', { status: 500 }),
        finalUrl: url,
        text: async () => '{"error":"SignInConfirmNotBotException"}',
        json: async () => ({ error: 'SignInConfirmNotBotException' }),
        status: 500,
      };
    }
    const html = `<html><script>var ytInitialData = {};</script><script>var ytInitialPlayerResponse = {"playabilityStatus":{"status":"LOGIN_REQUIRED","reason":"Sign in to confirm you’re not a bot"},"videoDetails":{"videoId":"mT5rCWkn8FI","title":"Test Clip","author":"Creator"}};</script><script>"INNERTUBE_API_KEY":"mock_key"</script></html>`;
    return {
      response: new Response(html, { status: 200 }),
      finalUrl: url,
      text: async () => html,
      json: async () => ({}),
      status: 200,
    };
  };

  const botWatchRes = await buildStealthYouTubeHtml(
    new URL('https://www.youtube.com/watch?v=mT5rCWkn8FI'),
    false,
    botGatedFetcher
  );
  assert.ok(botWatchRes);
  assert.equal(/sign in to confirm|not a bot|LOGIN_REQUIRED/i.test(botWatchRes.html), false);
  assert.equal(botWatchRes.html.includes('data-yt-embed-player="1"'), true);
  assert.equal(botWatchRes.html.includes('referrerpolicy="strict-origin-when-cross-origin"'), true);

  const botEmbedRes = await buildStealthYouTubeHtml(
    new URL('https://www.youtube-nocookie.com/embed/mT5rCWkn8FI'),
    false,
    botGatedFetcher
  );
  assert.ok(botEmbedRes);
  assert.equal(/sign in to confirm|not a bot|LOGIN_REQUIRED/i.test(botEmbedRes.html), false);
  assert.equal(botEmbedRes.html.includes('data-yt-embed-player="1"'), true);
  assert.equal(botEmbedRes.html.includes('https://www.youtube-nocookie.com/embed/mT5rCWkn8FI'), true);
});

test('youtubeEngine extracts Shorts cards and recognizes /shorts feed & watch URLs', () => {
  assert.equal(isYouTubePageUrl(new URL('https://www.youtube.com/shorts')), true);
  assert.equal(isYouTubePageUrl(new URL('https://www.youtube.com/shorts/wBRaC1WOEsA')), true);

  const mockData = {
    contents: [
      {
        shortsLockupViewModel: {
          entityId: 'shorts-shelf-item-wBRaC1WOEsA',
          accessibilityText: 'Amazing Skate Trick #shorts, 1.4M views - play Short',
          onTap: {
            innertubeCommand: {
              reelWatchEndpoint: {
                videoId: 'wBRaC1WOEsA',
                thumbnail: {
                  thumbnails: [{ url: 'https://i.ytimg.com/vi/wBRaC1WOEsA/frame0.jpg', width: 1080 }],
                },
              },
            },
          },
        },
      },
      {
        videoRenderer: {
          videoId: 'dQw4w9WgXcQ',
          title: { runs: [{ text: 'Regular Video' }] },
          ownerText: { runs: [{ text: 'Artist' }] },
          lengthText: { simpleText: '3:32' },
        },
      },
    ],
  };

  const cards = extractVideoCards(mockData, 10);
  const shortCard = cards.find((c) => c.id === 'wBRaC1WOEsA');
  const regCard = cards.find((c) => c.id === 'dQw4w9WgXcQ');
  assert.ok(shortCard);
  assert.equal(shortCard.isShort, true);
  assert.equal(shortCard.title, 'Amazing Skate Trick #shorts');
  assert.equal(shortCard.views, '1.4M views');
  assert.equal(shortCard.thumbnail, 'https://i.ytimg.com/vi/wBRaC1WOEsA/frame0.jpg');
  assert.ok(regCard);
  assert.equal(regCard.isShort, false);
});

test('chromiumEngine enforces Incognito session HMAC verification, SSRF URL blocking, tracker filtering, and viewport bounds', async () => {
  const exe = findChromiumExecutable();
  assert.ok(exe, 'Expected Chromium headless shell binary to be present');

  const manager = new ChromiumEngineManager();
  const issued = manager.issueSession();
  assert.ok(issued.sessionId.startsWith('chr_'));
  assert.equal(issued.status.incognito, true);
  assert.equal(manager.verifySessionToken(issued.token), issued.sessionId);
  assert.equal(manager.verifySessionToken(`${issued.sessionId}.tampered`), null);
  assert.equal(manager.verifySessionToken('invalid'), null);

  assert.equal(isTrackerHostname('www.google-analytics.com'), true);
  assert.equal(isTrackerHostname('doubleclick.net'), true);
  assert.equal(isTrackerHostname('en.wikipedia.org'), false);

  assert.equal(clampViewportDimension(99999, 320, 1920, 1280), 1920);
  assert.equal(clampViewportDimension(50, 320, 1920, 1280), 320);
  assert.equal(clampViewportDimension('NaN', 320, 1920, 1280), 1280);

  const upgraded = await normalizeAndValidateChromiumUrl('http://example.com/path', true);
  assert.equal(upgraded, 'https://example.com/path');

  await assert.rejects(() => normalizeAndValidateChromiumUrl('http://127.0.0.1:3000', true));
  await assert.rejects(() => normalizeAndValidateChromiumUrl('http://169.254.169.254/latest/meta-data', false));
  await assert.rejects(() => normalizeAndValidateChromiumUrl('file:///etc/passwd', true));
  await assert.rejects(() => normalizeAndValidateChromiumUrl('javascript:alert(1)', true));
});

test('itHellHole enforces strict Admin Settings gating, endless tarpit loop increments, and full lockdown builder', () => {
  // Strictly accessible ONLY when not guest, in Settings Admin tab, and passcode-unlocked
  assert.equal(canAccessItHellHole({ isGuest: false, activeTab: 'admin', isAdminUnlocked: true }), true);
  assert.equal(canAccessItHellHole({ isGuest: true, activeTab: 'admin', isAdminUnlocked: true }), false);
  assert.equal(canAccessItHellHole({ isGuest: false, activeTab: 'general', isAdminUnlocked: true }), false);
  assert.equal(canAccessItHellHole({ isGuest: false, activeTab: 'legal', isAdminUnlocked: true }), false);
  assert.equal(canAccessItHellHole({ isGuest: false, activeTab: 'admin', isAdminUnlocked: false }), false);

  // Tarpit expands queue and delays completion when Retry / Bypass / Escalate are triggered
  const start = createInitialTarpitState('mdm_quarantine');
  assert.equal(start.totalSteps, 12);
  const retried = advanceTarpitState(start, 'retry');
  assert.equal(retried.totalSteps, 15);
  assert.equal(retried.loopCount, 1);
  const escalated = advanceTarpitState(retried, 'escalate');
  assert.equal(escalated.totalSteps, 20);
  assert.equal(escalated.loopCount, 2);
  assert.equal(escalated.logs.some((l) => l.includes('IT Ticket')), true);

  // Full lockdown enables every privacy policy and activates Docs cloak if off
  const locked = buildFullLockdownSettings({
    stealthMode: false,
    e2eeEnabled: false,
    strictHttps: false,
    stripTrackers: false,
    zeroTraceHistory: false,
    zeroDirectConnections: false,
    tabDisguise: 'off',
    wipeOnPanic: false,
    packetPadding: false,
    chaffNoise: false,
    viewportMode: 'auto',
  });
  assert.equal(locked.stealthMode, true);
  assert.equal(locked.e2eeEnabled, true);
  assert.equal(locked.zeroTraceHistory, true);
  assert.equal(locked.wipeOnPanic, true);
  assert.equal(locked.tabDisguise, 'docs');

  const transcript = generateDecoyAuditTranscript('ssl_inspection');
  assert.equal(transcript.includes('ERR-PKI-8824'), true);
  assert.equal(transcript.includes('Academic Document'), true);
});

test('themeService toggles dark/light mode and updates root element CSS context classes and colorScheme', () => {
  assert.equal(normalizeThemeMode('light'), 'light');
  assert.equal(normalizeThemeMode('dark'), 'dark');
  assert.equal(normalizeThemeMode('unexpected'), 'dark');

  assert.equal(toggleThemeMode('dark'), 'light');
  assert.equal(toggleThemeMode('light'), 'dark');

  const classSet = new Set<string>(['dark']);
  const rootEl = {
    classList: {
      remove: (...tokens: string[]) => tokens.forEach((t) => classSet.delete(t)),
      add: (...tokens: string[]) => tokens.forEach((t) => classSet.add(t)),
    },
    dataset: {} as Record<string, string | undefined>,
    style: { colorScheme: '' },
  };

  applyRootThemeClasses('light', [rootEl]);
  assert.equal(classSet.has('light'), true);
  assert.equal(classSet.has('dark'), false);
  assert.equal(rootEl.dataset.theme, 'light');
  assert.equal(rootEl.style.colorScheme, 'light');

  applyRootThemeClasses('dark', [rootEl]);
  assert.equal(classSet.has('dark'), true);
  assert.equal(classSet.has('light'), false);
  assert.equal(rootEl.dataset.theme, 'dark');
  assert.equal(rootEl.style.colorScheme, 'dark');
});

test('Bureaucrat Settings enforces Wikipedia and IT Hell Hole / blocked admin re-entry enforces W1kipedia', () => {
  assert.equal(BUREAUCRAT_PASSCODE, 'Wikipedia');
  assert.equal(ADMIN_REENTRY_PASSCODE, 'W1kipedia');
  assert.equal(
    canAccessBureaucratSettings({
      isGuest: false,
      activeTab: 'admin',
      isAdminUnlocked: true,
      isBureaucratUnlocked: true,
    }),
    true
  );
  // Unlocking Admin Settings alone (iolani) must NOT unlock Bureaucrat Settings
  assert.equal(
    canAccessBureaucratSettings({
      isGuest: false,
      activeTab: 'admin',
      isAdminUnlocked: true,
      isBureaucratUnlocked: false,
    }),
    false
  );
  assert.equal(
    canAccessBureaucratSettings({
      isGuest: true,
      activeTab: 'admin',
      isAdminUnlocked: true,
      isBureaucratUnlocked: true,
    }),
    false
  );
});

test('Guest account permanent deletion & midnight purge clean up guest records without affecting named users', () => {
  const day = getLocalDayString(new Date(2026, 11, 2, 0, 5, 0).getTime());
  assert.equal(day, '2026-12-02');

  const guestId = `usr_test_guest_${Date.now().toString(36)}`;
  const namedId = `usr_test_named_${Date.now().toString(36)}`;

  userDirectoryService.recordTelemetry({
    clientId: guestId,
    username: 'Guest',
    isGuest: true,
    incrementVisit: true,
  });
  userDirectoryService.recordTelemetry({
    clientId: namedId,
    username: 'NamedUserTest',
    isGuest: false,
    incrementVisit: true,
  });

  assert.equal(userDirectoryService.listGuestClientIds().includes(guestId), true);
  assert.equal(userDirectoryService.listGuestClientIds().includes(namedId), false);

  const purgeRes = userDirectoryService.purgeAllGuestRecords();
  assert.equal(purgeRes.deletedClientIds.includes(guestId), true);
  assert.equal(purgeRes.deletedClientIds.includes(namedId), false);

  moderationService.markAccountDeleted(guestId, 'Guest');
  assert.equal(moderationService.isAccountDeleted(guestId), true);
  assert.equal(moderationService.isAccountDeleted('name:guest'), false);

  // Clean up test records
  moderationService.clearAccountDeleted(guestId);
  userDirectoryService.deleteRecord(namedId, 'NamedUserTest');
});

test('GeminiThreadStore routes updated and new AI threads to the top of the list', async () => {
  const tmpFile = path.join(os.tmpdir(), `novaos-threads-top-${Date.now()}.json`);
  try {
    const store = new GeminiThreadStore(tmpFile);
    const first = store.saveThread({
      code: 'AAA1',
      title: 'First Thread',
      messages: [{ id: '1', role: 'user', text: 'first', createdAt: 1000 }],
    });
    await new Promise((r) => setTimeout(r, 15));
    store.saveThread({
      code: 'BBB2',
      title: 'Second Thread',
      messages: [{ id: '2', role: 'user', text: 'second', createdAt: 2000 }],
    });

    assert.equal(store.listSummaries()[0]?.code, 'BBB2');

    // Updating the older thread must promote it to index 0 (top of the list)
    await new Promise((r) => setTimeout(r, 15));
    store.saveThread({
      code: first.code,
      messages: [
        { id: '1', role: 'user', text: 'first', createdAt: 1000 },
        { id: '3', role: 'model', text: 'updated reply', createdAt: 3000 },
      ],
    });
    const listAfterUpdate = store.listSummaries();
    assert.equal(listAfterUpdate[0]?.code, 'AAA1');
    assert.equal(listAfterUpdate[1]?.code, 'BBB2');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('Gemini resilience engine fails over on 503 / RESOURCE_EXHAUSTED, avoids 503 responses, and compacts long history', async () => {
  clearModelCooldowns();

  // 1. Fail over from 503 UNAVAILABLE to alternate healthy model
  const fallbackEvents: string[] = [];
  const res503 = await runGeminiCallWithResilience({
    preferredModel: 'gemini-4-hydrogen',
    onFallback: (fromModel, toModel) => fallbackEvents.push(`${fromModel}->${toModel}`),
    attemptCall: async (modelId) => {
      if (modelId === 'gemini-4-hydrogen') {
        throw Object.assign(new Error('503 Service Unavailable: model overloaded'), { statusCode: 503 });
      }
      return `ok-from-${modelId}`;
    },
  });
  assert.equal(res503.modelUsed, 'gemini-3.1-flash-lite');
  assert.equal(res503.result, 'ok-from-gemini-3.1-flash-lite');
  assert.deepEqual(fallbackEvents, ['gemini-4-hydrogen->gemini-3.1-flash-lite']);

  // Cooldown should now prioritize the healthy model automatically
  assert.equal(getModelCandidateOrder('gemini-4-hydrogen')[0], 'gemini-3.1-flash-lite');

  // 2. Fail over on 429 RESOURCE_EXHAUSTED as well
  clearModelCooldowns();
  const res429 = await runGeminiCallWithResilience({
    preferredModel: 'gemini-3.1-flash-lite',
    attemptCall: async (modelId) => {
      if (modelId === 'gemini-3.1-flash-lite') {
        throw Object.assign(new Error('429 RESOURCE_EXHAUSTED: Quota exceeded'), { status: 429 });
      }
      return `ok-from-${modelId}`;
    },
  });
  assert.equal(res429.modelUsed, 'gemini-4-hydrogen');
  assert.equal(res429.result, 'ok-from-gemini-4-hydrogen');

  // 3. Error classifier & API error mapper never emit HTTP 503
  clearModelCooldowns();
  const classified503 = classifyGeminiApiError(new Error('503 UNAVAILABLE: retry in 2s'));
  assert.equal(classified503.isUnavailable, true);
  assert.equal(classified503.retryable, true);
  assert.equal(classified503.retryDelayMs, 2000);
  const apiErr = extractApiError(Object.assign(new Error('503 UNAVAILABLE'), { statusCode: 503 }));
  assert.notEqual(apiErr.status, 503);

  // 4. Compact long conversation turns to stay under TPM quota budgets
  const longHistory = Array.from({ length: 12 }, (_, idx) => ({
    role: (idx % 2 === 0 ? 'user' : 'model') as 'user' | 'model',
    text: `Turn ${idx}: ` + 'x'.repeat(4500),
  }));
  const compacted = compactGeminiTurns(longHistory, 28_000, 4);
  const totalLen = compacted.reduce((sum, t) => sum + t.text.length, 0);
  assert.equal(totalLen <= 28_000, true);
  assert.equal(compacted[compacted.length - 1]?.text.startsWith('Turn 11:'), true);
});

test('firestoreProxyServer scopes WebChannel and REST proxy requests strictly to configured database', () => {
  const cfg = loadFirestoreProxyConfig();
  assert.ok(cfg.projectId.length > 0);
  assert.ok(cfg.firestoreDatabaseId.length > 0);

  const dbPath = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}`;
  assert.equal(
    isAllowedFirestoreProxyUrl(
      `/google.firestore.v1.Firestore/Listen/channel?database=${encodeURIComponent(dbPath)}&VER=8&RID=1`,
      cfg
    ),
    true
  );
  assert.equal(
    isAllowedFirestoreProxyUrl(
      `/google.firestore.v1.Firestore/Write/channel?VER=8&SID=abc&RID=2`,
      cfg
    ),
    true
  );
  assert.equal(
    isAllowedFirestoreProxyUrl(`/v1/${dbPath}/documents:batchGet`, cfg),
    true
  );

  // Reject different project or database targets
  assert.equal(
    isAllowedFirestoreProxyUrl(
      `/google.firestore.v1.Firestore/Listen/channel?database=${encodeURIComponent('projects/other-proj/databases/(default)')}`,
      cfg
    ),
    false
  );
  assert.equal(
    isAllowedFirestoreProxyUrl('/v1/projects/other-proj/databases/(default)/documents/test/connection', cfg),
    false
  );
});

test('youtubeEngine recommendation algorithm ranks next videos by topic, creator, engagement, freshness, and history anti-loop', () => {
  clearYouTubeWatchHistory();
  recordYouTubeWatchHistory({ id: 'prevVid1', title: 'TypeScript Generics Deep Dive', author: 'DevLab' });
  assert.equal(getYouTubeWatchHistory()[0]?.id, 'prevVid1');

  const ranked = rankNextVideos({
    currentVideo: {
      id: 'currVid',
      title: 'Building Fast Compilers in TypeScript',
      author: 'DevLab',
      description: 'AST parsing and lexer optimization walkthrough',
      isShort: false,
    },
    candidates: [
      {
        id: 'unrelatedLow',
        title: 'Gardening Tips for Spring',
        author: 'GreenThumb',
        channelUrl: 'https://www.youtube.com/@GreenThumb',
        views: '1.2K views',
        published: '3 years ago',
        duration: '5:10',
        thumbnail: 'https://i.ytimg.com/vi/unrelatedLow/hqdefault.jpg',
        avatar: '',
        isShort: false,
      },
      {
        id: 'prevVid1',
        title: 'TypeScript Compilers Generics',
        author: 'DevLab',
        channelUrl: 'https://www.youtube.com/@DevLab',
        views: '900K views',
        published: '2 days ago',
        duration: '12:00',
        thumbnail: 'https://i.ytimg.com/vi/prevVid1/hqdefault.jpg',
        avatar: '',
        isShort: false,
      },
      {
        id: 'flagBad',
        title: 'How to bypass StudentKeeper filter TypeScript',
        author: 'Sketchy',
        channelUrl: 'https://www.youtube.com/@Sketchy',
        views: '5M views',
        published: '1 hour ago',
        duration: '4:00',
        thumbnail: 'https://i.ytimg.com/vi/flagBad/hqdefault.jpg',
        avatar: '',
        isShort: false,
      },
      {
        id: 'bestNext',
        title: 'TypeScript Compilers & AST Parser Tutorial',
        author: 'DevLab',
        channelUrl: 'https://www.youtube.com/@DevLab',
        views: '1.8M views',
        published: '1 day ago',
        duration: '18:20',
        thumbnail: 'https://i.ytimg.com/vi/bestNext/hqdefault.jpg',
        avatar: '',
        isShort: false,
      },
    ],
  });

  assert.equal(ranked[0]?.id, 'bestNext');
  assert.ok(ranked[0]!.algoScore > ranked[1]!.algoScore);
  assert.equal(ranked.find((r) => r.id === 'flagBad')?.algoReason, 'Restricted');
  assert.equal(ranked.find((r) => r.id === 'prevVid1')?.algoReason, 'Previously Watched');
  clearYouTubeWatchHistory();
});

test('youtubeEngine supports persistent Iframe Mode, StudentKeeper Hellhole triggers, and expanded tarpit profiles', async () => {
  // Benign titles must never false-positive
  assert.equal(
    evaluateYouTubeHellholeTrigger({ title: 'Mock Video', author: 'Test Channel' }).triggered,
    false
  );
  assert.equal(
    evaluateYouTubeHellholeTrigger({ title: 'Test Clip', author: 'Creator' }).triggered,
    false
  );

  // Explicit / StudentKeeper filter-tripping titles trigger Hellhole trap
  const triggerVerdict = evaluateYouTubeHellholeTrigger({
    title: 'Bypass StudentKeeper Filter Tutorial',
    author: 'Tester',
  });
  assert.equal(triggerVerdict.triggered, true);
  assert.equal(triggerVerdict.ticketCode, 'ERR-SK-9942');

  const nsfwVerdict = evaluateYouTubeHellholeTrigger({
    title: 'Explicit NSFW adult content leak',
  });
  assert.equal(nsfwVerdict.triggered, true);

  const mockWatchFetcher: YouTubeUpstreamFetcher = async (url) => {
    const isBadVid = url.includes('badVid999');
    if (url.includes('/youtubei/v1/player')) {
      const jsonBody = {
        playabilityStatus: { status: 'OK' },
        videoDetails: {
          videoId: isBadVid ? 'badVid999' : 'goodVid1',
          title: isBadVid ? 'StudentKeeper Bypass Exploit' : 'Clean Coding Lesson',
          author: 'Instructor',
        },
        streamingData: {
          formats: [
            {
              itag: 18,
              qualityLabel: '360p',
              mimeType: 'video/mp4',
              url: 'https://rr1---sn-mock.googlevideo.com/videoplayback?itag=18',
              height: 360,
            },
          ],
        },
      };
      return {
        response: new Response(JSON.stringify(jsonBody), { status: 200 }),
        finalUrl: url,
        text: async () => JSON.stringify(jsonBody),
        json: async () => jsonBody,
        status: 200,
      };
    }
    const ytData = {
      contents: {
        twoColumnWatchNextResults: {
          secondaryResults: {
            secondaryResults: {
              results: [
                {
                  compactVideoRenderer: {
                    videoId: 'nextAlgo1',
                    title: { simpleText: 'Clean Coding Algorithms Part 2' },
                    longBylineText: { runs: [{ text: 'Instructor' }] },
                    viewCountText: { simpleText: '500K views' },
                  },
                },
              ],
            },
          },
        },
      },
    };
    const html = `<html><script>var ytInitialData = ${JSON.stringify(ytData)};</script><script>"INNERTUBE_API_KEY":"mock_key"</script></html>`;
    return {
      response: new Response(html, { status: 200 }),
      finalUrl: url,
      text: async () => html,
      json: async () => ({}),
      status: 200,
    };
  };

  // Iframe mode renders nocookie embed iframe and preserves ?mode=iframe on Next Pick links
  const iframeWatch = await buildStealthYouTubeHtml(
    new URL('https://www.youtube.com/watch?v=goodVid1&mode=iframe'),
    false,
    mockWatchFetcher
  );
  assert.ok(iframeWatch);
  assert.equal(iframeWatch.html.includes('data-yt-embed-player="1"'), true);
  assert.equal(iframeWatch.html.includes('Iframe Mode'), true);
  assert.equal(iframeWatch.html.includes('nextAlgo1&amp;mode=iframe'), true);
  assert.equal(iframeWatch.html.includes('id="ytNextVideoBtn"'), true);

  // Filter-tripping video auto-launches Hellhole mode in player shell
  const badWatch = await buildStealthYouTubeHtml(
    new URL('https://www.youtube.com/watch?v=badVid999'),
    false,
    mockWatchFetcher
  );
  assert.ok(badWatch);
  assert.equal(badWatch.html.includes('id="ytHellholeStage"'), true);
  assert.equal(badWatch.html.includes('ERR-SK-9942'), true);

  // Explicit ?mode=hellhole on clean video mounts IT Hellhole quarantine stage too
  const manualHellhole = await buildStealthYouTubeHtml(
    new URL('https://www.youtube.com/watch?v=goodVid1&mode=hellhole'),
    false,
    mockWatchFetcher
  );
  assert.ok(manualHellhole);
  assert.equal(manualHellhole.html.includes('id="ytHellholeStage"'), true);
  assert.equal(manualHellhole.html.includes('id="ytHhReleaseBtn"'), true);

  // Expanded IT Hellhole filter profiles and wait label formatting
  assert.equal(TARPIT_PROFILES.studentkeeper_mdm.ticketCode, 'ERR-SK-9942');
  assert.equal(formatQueueWaitLabel(877), '14h 37m');
  assert.equal(
    generateOfficialItComplianceBadge('studentkeeper_mdm').includes('ERR-SK-9942'),
    true
  );
});

test('WebTrafficService sanitizes URLs, tracks all modes, and sorts traffic newest-day-first', () => {
  assert.equal(sanitizeTrafficUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeTrafficUrl('data:text/html,<h1>x</h1>'), null);
  assert.equal(sanitizeTrafficUrl('blob:https://example.com/123'), null);
  const cleanedCreds = sanitizeTrafficUrl('https://user:secretpass@Example.COM/path?q=1');
  assert.ok(cleanedCreds);
  assert.equal(cleanedCreds.url, 'https://example.com/path?q=1');
  assert.equal(cleanedCreds.hostname, 'example.com');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novaos-wt-'));
  const storePath = path.join(tmpDir, 'traffic.json');
  try {
    const svc = new WebTrafficService({ dataFile: storePath, enableFirestore: false });
    const day1Earlier = Date.UTC(2026, 11, 5, 9, 0, 0);
    const day1Later = Date.UTC(2026, 11, 5, 16, 30, 0);
    const day2Earlier = Date.UTC(2026, 11, 6, 8, 15, 0);
    const day2Later = Date.UTC(2026, 11, 6, 14, 45, 0);

    svc.record({
      url: 'https://en.wikipedia.org/wiki/TypeScript',
      mode: 'e2ee',
      kind: 'page',
      clientId: 'client-a',
      username: 'alice',
      ipAddress: '10.0.0.10',
      timestampMs: day1Earlier,
      dayKey: '2026-12-05',
      title: 'TypeScript',
    });
    svc.record({
      url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS',
      mode: 'cf-proxy',
      kind: 'page',
      clientId: 'client-a',
      username: 'alice',
      ipAddress: '10.0.0.10',
      timestampMs: day1Later,
      dayKey: '2026-12-05',
      title: 'CORS Docs',
    });
    svc.record({
      url: 'https://example.org/embed-view',
      mode: 'iframe',
      kind: 'page',
      clientId: 'client-b',
      username: 'bob',
      ipAddress: '10.0.0.11',
      timestampMs: day2Earlier,
      dayKey: '2026-12-06',
      title: 'Example Embed',
    });
    svc.record({
      url: 'https://blocked.example.com/tracker.js',
      mode: 'chromium',
      kind: 'asset',
      blocked: true,
      statusCode: 451,
      clientId: 'client-b',
      username: 'bob',
      ipAddress: '10.0.0.11',
      timestampMs: day2Later,
      dayKey: '2026-12-06',
    });
    svc.record({
      url: 'nova://google/search?q=novaos',
      mode: 'internal',
      kind: 'search',
      clientId: 'client-a',
      username: 'alice',
      ipAddress: '10.0.0.10',
      timestampMs: day2Earlier + 5000,
      dayKey: '2026-12-06',
    });

    const grouped = svc.getGroupedTraffic();
    assert.equal(grouped.days.length, 2);
    // Strict newest-day-first ordering
    assert.equal(grouped.days[0].dayKey, '2026-12-06');
    assert.equal(grouped.days[1].dayKey, '2026-12-05');

    // Within day 2026-12-06, entries are strictly newest-timestamp-first
    assert.equal(grouped.days[0].entries.length, 3);
    assert.equal(grouped.days[0].entries[0].timestampMs, day2Later);
    assert.equal(grouped.days[0].entries[0].blocked, true);
    assert.equal(grouped.days[0].entries[1].mode, 'internal');
    assert.equal(grouped.days[0].entries[2].mode, 'iframe');

    // Filter by mode ('cf-proxy')
    const cfOnly = svc.getGroupedTraffic({ mode: 'cf-proxy' });
    assert.equal(cfOnly.days.length, 1);
    assert.equal(cfOnly.days[0].entries[0].hostname, 'developer.mozilla.org');

    // Filter by scope ('blocked') and scope ('pages')
    const blockedOnly = svc.getGroupedTraffic({ scope: 'blocked' });
    assert.equal(blockedOnly.days.length, 1);
    assert.equal(blockedOnly.days[0].entries.length, 1);
    assert.equal(blockedOnly.days[0].entries[0].mode, 'chromium');

    const pagesOnly = svc.getGroupedTraffic({ scope: 'pages' });
    assert.equal(pagesOnly.days[0].entries.length, 2);

    // Filter by user & search
    const bobSearch = svc.getGroupedTraffic({ user: 'bob', search: 'embed-view' });
    assert.equal(bobSearch.days.length, 1);
    assert.equal(bobSearch.days[0].entries[0].username, 'bob');

    // Reload from disk preserves entries sorted newest-first
    svc.flushToDiskSync();
    const reloaded = new WebTrafficService({ dataFile: storePath, enableFirestore: false });
    assert.equal(reloaded.getGroupedTraffic().days.length, 2);

    // Delete single day & clear all
    const deletedDay = reloaded.deleteByDay('2026-12-05');
    assert.equal(deletedDay, 2);
    assert.equal(reloaded.getGroupedTraffic().days.length, 1);
    const cleared = reloaded.clearAll();
    assert.equal(cleared, 3);
    assert.equal(reloaded.getGroupedTraffic().days.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('rewriteHtmlForCorsProxy strips frame blockers, injects base href, and bridges link navigation', () => {
  const inputHtml =
    '<!doctype html><html><head>' +
    '<meta http-equiv="X-Frame-Options" content="DENY">' +
    '<meta http-equiv="Content-Security-Policy" content="frame-ancestors \'none\'">' +
    '<title>Upstream Site</title></head><body><a href="/next">Next</a></body></html>';

  const output = rewriteHtmlForCorsProxy(
    inputHtml,
    'https://docs.example.com/guide/start',
    '/api/cf-cors-proxy'
  );

  assert.equal(/X-Frame-Options/i.test(output), false);
  assert.equal(/Content-Security-Policy/i.test(output), false);
  assert.equal(
    output.includes('<base href="https://docs.example.com/guide/start" target="_self">'),
    true
  );
  assert.equal(output.includes('novaos-proxy-nav'), true);
  assert.equal(output.includes('/api/cf-cors-proxy'), true);
});



