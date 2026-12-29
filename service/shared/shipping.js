const axios = require('axios');
const db = require('./db');
const { getSettings } = require('./settings');

const DEST_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari
const COST_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 jam

const memDestCache = new Map();
const memCostCache = new Map();
const memReverseGeoCache = new Map();
const memMapSearchCache = new Map();
const inflightRequests = new Map();
const NOMINATIM_GEO_TTL_MS = 24 * 60 * 60 * 1000;

// Verified domestic destinations from RajaOngkir Komerce V2 to avoid spending initial hits
const VERIFIED_CITY_SEEDS = {
  purwokerto: {
    id: 72918,
    label: 'PURWOKERTO KIDUL, PURWOKERTO SELATAN, BANYUMAS, JAWA TENGAH, 53147',
    province_name: 'JAWA TENGAH',
    city_name: 'BANYUMAS',
    district_name: 'PURWOKERTO SELATAN',
    subdistrict_name: 'PURWOKERTO KIDUL',
    zip_code: '53147'
  },
  banyumas: {
    id: 72918,
    label: 'PURWOKERTO KIDUL, PURWOKERTO SELATAN, BANYUMAS, JAWA TENGAH, 53147',
    province_name: 'JAWA TENGAH',
    city_name: 'BANYUMAS',
    district_name: 'PURWOKERTO SELATAN',
    subdistrict_name: 'PURWOKERTO KIDUL',
    zip_code: '53147'
  },
  bandung: {
    id: 4816,
    label: '-, BANDUNG, BANDUNG, JAWA BARAT, 40614',
    province_name: 'JAWA BARAT',
    city_name: 'BANDUNG',
    district_name: 'BANDUNG',
    subdistrict_name: '-',
    zip_code: '40614'
  }
};

const JAVA_CITY_KEYWORDS = [
  'jakarta', 'bandung', 'bekasi', 'bogor', 'depok', 'tangerang', 'serang',
  'purwokerto', 'banyumas', 'semarang', 'solo', 'surakarta', 'yogyakarta',
  'sleman', 'bantul', 'magelang', 'tegal', 'pekalongan', 'cirebon', 'tasikmalaya',
  'malang', 'surabaya', 'sidoarjo', 'gresik', 'kediri', 'jember', 'cilacap', 'kebumen'
];

let shippingSchemaReady = false;
async function ensureShippingSchema() {
  if (shippingSchemaReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS shipping_destination_cache (
      query_key VARCHAR(120) NOT NULL PRIMARY KEY,
      results_json MEDIUMTEXT NOT NULL,
      updated_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS shipping_cost_cache (
      cache_key VARCHAR(160) NOT NULL PRIMARY KEY,
      services_json MEDIUMTEXT NOT NULL,
      updated_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS shipping_api_quota (
      usage_date DATE NOT NULL PRIMARY KEY,
      hit_count INT(11) NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);
  shippingSchemaReady = true;
}

function getRajaOngkirConfig() {
  const apiKey = String(process.env.RAJAONGKIR_API_KEY || '').trim();
  const baseUrl = String(process.env.RAJAONGKIR_BASE_URL || 'https://rajaongkir.komerce.id/api/v1')
    .trim()
    .replace(/\/+$/, '');
  const couriers = String(process.env.RAJAONGKIR_COURIERS || 'jne:jnt:sicepat:pos')
    .trim()
    .toLowerCase();
  const dailyLimit = Math.max(1, parseInt(process.env.RAJAONGKIR_DAILY_LIMIT, 10) || 90);
  return { apiKey, baseUrl, couriers, dailyLimit };
}

function getWibDateKey() {
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

async function getQuotaStatus() {
  await ensureShippingSchema();
  const { apiKey, dailyLimit } = getRajaOngkirConfig();
  const dateKey = getWibDateKey();
  const [rows] = await db.query(
    'SELECT hit_count FROM shipping_api_quota WHERE usage_date = ? LIMIT 1',
    [dateKey]
  );
  const used = Number(rows[0]?.hit_count || 0);
  return {
    date: dateKey,
    used,
    limit: dailyLimit,
    remaining: Math.max(0, dailyLimit - used),
    enabled: Boolean(apiKey)
  };
}

async function incrementQuotaHit() {
  await ensureShippingSchema();
  const dateKey = getWibDateKey();
  await db.query(
    `INSERT INTO shipping_api_quota (usage_date, hit_count, updated_at)
     VALUES (?, 1, NOW())
     ON DUPLICATE KEY UPDATE hit_count = hit_count + 1, updated_at = NOW()`,
    [dateKey]
  );
}

function normalizeQueryText(q) {
  return String(q || '')
    .toLowerCase()
    .replace(/^(kota|kabupaten|kab\.?)\s+/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeBillableWeight(weightGram) {
  const w = Math.max(100, parseInt(weightGram, 10) || 500);
  return Math.max(1000, Math.ceil(w / 1000) * 1000);
}

function isCityInJava(cityText) {
  const norm = normalizeQueryText(cityText);
  return JAVA_CITY_KEYWORDS.some((kw) => norm.includes(kw));
}

function calculateFallbackRates({ originCity = '', destCity = '', weightGram = 500 }) {
  const settings = getSettings();
  const billableWeight = normalizeBillableWeight(weightGram);
  const kg = Math.max(1, Math.round(billableWeight / 1000));
  const origNorm = normalizeQueryText(originCity);
  const destNorm = normalizeQueryText(destCity);
  const sameCity = Boolean(origNorm && destNorm && (origNorm === destNorm || origNorm.includes(destNorm) || destNorm.includes(origNorm)));
  const bothJava = isCityInJava(origNorm || 'purwokerto') && isCityInJava(destNorm || 'jakarta');

  const perKmBase = Math.max(1000, Number(settings.ongkirPerKm || 3000));
  let regBase = 18000;
  let extraPerKg = 7000;
  let expBase = 29000;
  let ecoBase = 14000;

  if (sameCity) {
    regBase = Math.max(8000, Math.min(12000, perKmBase * 3));
    expBase = regBase + 7000;
    ecoBase = Math.max(7000, regBase - 2000);
    extraPerKg = 4000;
  } else if (!bothJava) {
    regBase = 34000;
    expBase = 52000;
    ecoBase = 28000;
    extraPerKg = 14000;
  }

  const extra = (kg - 1) * extraPerKg;
  return [
    {
      id: 'fallback:eco',
      courier_code: 'estimasi',
      courier_name: 'Kurir Ekonomis (Estimasi)',
      service: 'ECO',
      description: 'Estimasi tarif antarkota',
      etd: sameCity ? '1-2 day' : (bothJava ? '3-5 day' : '5-7 day'),
      cost: ecoBase + extra
    },
    {
      id: 'fallback:reg',
      courier_code: 'estimasi',
      courier_name: 'Kurir Reguler (Estimasi)',
      service: 'REG',
      description: 'Estimasi layanan reguler',
      etd: sameCity ? '1 day' : (bothJava ? '2-3 day' : '3-5 day'),
      cost: regBase + extra
    },
    {
      id: 'fallback:exp',
      courier_code: 'estimasi',
      courier_name: 'Kurir Ekspres (Estimasi)',
      service: 'EXP',
      description: 'Estimasi pengiriman cepat',
      etd: sameCity ? '1 day' : '1-2 day',
      cost: expBase + Math.round(extra * 1.2)
    }
  ];
}

async function readDestinationCache(queryKey) {
  const mem = memDestCache.get(queryKey);
  if (mem && Date.now() - mem.ts < DEST_CACHE_TTL_MS) {
    return mem.data;
  }
  await ensureShippingSchema();
  const [rows] = await db.query(
    'SELECT results_json, UNIX_TIMESTAMP(updated_at) * 1000 AS ts_ms FROM shipping_destination_cache WHERE query_key = ? LIMIT 1',
    [queryKey]
  );
  if (!rows.length) return null;
  if (Date.now() - Number(rows[0].ts_ms || 0) > DEST_CACHE_TTL_MS) return null;
  try {
    const parsed = JSON.parse(rows[0].results_json);
    if (Array.isArray(parsed) && parsed.length) {
      memDestCache.set(queryKey, { data: parsed, ts: Number(rows[0].ts_ms) });
      return parsed;
    }
  } catch {}
  return null;
}

async function writeDestinationCache(queryKey, list) {
  if (!Array.isArray(list) || !list.length) return;
  await ensureShippingSchema();
  const json = JSON.stringify(list);
  await db.query(
    `INSERT INTO shipping_destination_cache (query_key, results_json, updated_at)
     VALUES (?, ?, NOW())
     ON DUPLICATE KEY UPDATE results_json = VALUES(results_json), updated_at = NOW()`,
    [queryKey, json]
  );
  memDestCache.set(queryKey, { data: list, ts: Date.now() });
}

function searchSeedDestinations(queryKey) {
  const out = [];
  const seen = new Set();
  for (const [key, item] of Object.entries(VERIFIED_CITY_SEEDS)) {
    if ((key.includes(queryKey) || item.label.toLowerCase().includes(queryKey)) && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

function withInflightDedupe(inflightKey, fn) {
  if (inflightRequests.has(inflightKey)) {
    return inflightRequests.get(inflightKey);
  }
  const p = Promise.resolve()
    .then(fn)
    .finally(() => inflightRequests.delete(inflightKey));
  inflightRequests.set(inflightKey, p);
  return p;
}

async function searchDomesticDestinations(searchRaw, limit = 8) {
  const cleanSearch = normalizeQueryText(searchRaw);
  const safeLimit = Math.max(1, Math.min(15, parseInt(limit, 10) || 8));
  if (cleanSearch.length < 2) {
    return {
      source: 'none',
      cached: true,
      data: [],
      quota: await getQuotaStatus()
    };
  }

  // 1. Check built-in exact verified city seeds first (0 hits)
  if (VERIFIED_CITY_SEEDS[cleanSearch]) {
    return {
      source: 'seed_cache',
      cached: true,
      data: [VERIFIED_CITY_SEEDS[cleanSearch]],
      quota: await getQuotaStatus()
    };
  }

  // 2. Check memory & MySQL persistent cache (TTL 30 days)
  const cached = await readDestinationCache(cleanSearch);
  if (cached) {
    return {
      source: 'cache',
      cached: true,
      data: cached.slice(0, safeLimit),
      quota: await getQuotaStatus()
    };
  }

  // 3. Check RajaOngkir key + daily quota guard before making network call
  const { apiKey, baseUrl } = getRajaOngkirConfig();
  const quotaBefore = await getQuotaStatus();
  if (!apiKey || quotaBefore.remaining <= 0) {
    return {
      source: 'fallback_local',
      cached: false,
      quota_exceeded: quotaBefore.remaining <= 0,
      data: searchSeedDestinations(cleanSearch),
      quota: quotaBefore
    };
  }

  // 4. Call RajaOngkir V2 with in-flight deduplication
  return withInflightDedupe(`dest:${cleanSearch}`, async () => {
    const again = await readDestinationCache(cleanSearch);
    if (again) {
      return {
        source: 'cache',
        cached: true,
        data: again.slice(0, safeLimit),
        quota: await getQuotaStatus()
      };
    }

    try {
      await incrementQuotaHit();
      const resp = await axios.get(`${baseUrl}/destination/domestic-destination`, {
        params: { search: cleanSearch, limit: Math.max(safeLimit, 6), offset: 0 },
        headers: { key: apiKey, Accept: 'application/json' },
        timeout: 12000
      });
      const rows = Array.isArray(resp.data?.data) ? resp.data.data : [];
      const normalized = rows.map((d) => ({
        id: Number(d.id),
        label: d.label || [d.subdistrict_name, d.district_name, d.city_name, d.province_name, d.zip_code].filter(Boolean).join(', '),
        province_name: d.province_name || '',
        city_name: d.city_name || '',
        district_name: d.district_name || '',
        subdistrict_name: d.subdistrict_name || '',
        zip_code: d.zip_code || ''
      }));
      if (normalized.length) {
        await writeDestinationCache(cleanSearch, normalized);
      }
      return {
        source: 'rajaongkir',
        cached: false,
        data: normalized.slice(0, safeLimit),
        quota: await getQuotaStatus()
      };
    } catch (err) {
      console.warn('⚠️ RajaOngkir destination lookup fallback:', err.response?.data?.meta?.message || err.message);
      return {
        source: 'fallback_local',
        cached: false,
        error: err.response?.data?.meta?.message || err.message,
        data: searchSeedDestinations(cleanSearch),
        quota: await getQuotaStatus()
      };
    }
  });
}

function pickBestDestinationMatch(list, rawText) {
  if (!Array.isArray(list) || !list.length) return null;
  const norm = normalizeQueryText(rawText);
  // Prefer entries whose city_name, district_name, or label matches cleanly (e.g. Purwokerto -> Banyumas before Kediri)
  const score = (item) => {
    const city = normalizeQueryText(item.city_name);
    const dist = normalizeQueryText(item.district_name);
    const sub = normalizeQueryText(item.subdistrict_name);
    let s = 0;
    if (city === norm) s += 10;
    if (dist.includes(norm)) s += 6;
    if (city.includes(norm)) s += 4;
    if (sub.includes(norm)) s += 2;
    if (item.id === 72918 || item.id === 4816) s += 3;
    return s;
  };
  return [...list].sort((a, b) => score(b) - score(a))[0];
}

async function resolveDestinationId({ id = null, city = '' }) {
  const numId = parseInt(id, 10);
  if (numId > 0) {
    return { id: numId, city_name: city || '', resolved: true };
  }
  const clean = normalizeQueryText(city);
  if (!clean) return null;
  if (VERIFIED_CITY_SEEDS[clean]) {
    return { ...VERIFIED_CITY_SEEDS[clean], resolved: true };
  }
  const res = await searchDomesticDestinations(clean, 8);
  const best = pickBestDestinationMatch(res.data, clean);
  return best ? { ...best, resolved: true } : null;
}

function normalizeDomesticCostServices(rawList, billableWeightGram) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];

  for (const item of rawList) {
    const cost = Math.round(Number(item.cost || 0));
    const code = String(item.code || '').trim().toLowerCase();
    const service = String(item.service || '').trim();
    if (!code || !service || cost <= 0) continue;

    // Exclude specialty >130kg truck tiers & dangerous/valuable cargo rules for normal parcels
    if (billableWeightGram < 30000 && /^(jtr[<>]|paketpos (dangerous|valuable))/i.test(service)) {
      continue;
    }

    const dedupKey = `${code}:${service}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const courierName = String(item.name || code.toUpperCase()).trim();
    const etd = String(item.etd || '').trim();
    out.push({
      id: `${code}:${service}`,
      courier_code: code,
      courier_name: courierName,
      service,
      description: String(item.description || service).trim(),
      etd,
      cost
    });
  }

  return out.sort((a, b) => a.cost - b.cost);
}

async function readCostCache(cacheKey) {
  const mem = memCostCache.get(cacheKey);
  if (mem && Date.now() - mem.ts < COST_CACHE_TTL_MS) {
    return mem.data;
  }
  await ensureShippingSchema();
  const [rows] = await db.query(
    'SELECT services_json, UNIX_TIMESTAMP(updated_at) * 1000 AS ts_ms FROM shipping_cost_cache WHERE cache_key = ? LIMIT 1',
    [cacheKey]
  );
  if (!rows.length) return null;
  if (Date.now() - Number(rows[0].ts_ms || 0) > COST_CACHE_TTL_MS) return null;
  try {
    const parsed = JSON.parse(rows[0].services_json);
    if (Array.isArray(parsed) && parsed.length) {
      memCostCache.set(cacheKey, { data: parsed, ts: Number(rows[0].ts_ms) });
      return parsed;
    }
  } catch {}
  return null;
}

async function writeCostCache(cacheKey, services) {
  if (!Array.isArray(services) || !services.length) return;
  await ensureShippingSchema();
  await db.query(
    `INSERT INTO shipping_cost_cache (cache_key, services_json, updated_at)
     VALUES (?, ?, NOW())
     ON DUPLICATE KEY UPDATE services_json = VALUES(services_json), updated_at = NOW()`,
    [cacheKey, JSON.stringify(services)]
  );
  memCostCache.set(cacheKey, { data: services, ts: Date.now() });
}

async function calculateDomesticShippingCost({
  originId = null,
  originCity = '',
  destinationId = null,
  destinationCity = '',
  weightGram = 500
}) {
  const { apiKey, baseUrl, couriers } = getRajaOngkirConfig();
  const rawWeight = Math.max(100, parseInt(weightGram, 10) || 500);
  const billableWeight = normalizeBillableWeight(rawWeight);

  const [resolvedOrigin, resolvedDest] = await Promise.all([
    resolveDestinationId({ id: originId, city: originCity }),
    resolveDestinationId({ id: destinationId, city: destinationCity })
  ]);

  if (!resolvedOrigin || !resolvedDest || !apiKey) {
    const fallback = calculateFallbackRates({ originCity, destCity: destinationCity, weightGram: rawWeight });
    return {
      source: 'fallback_local',
      cached: false,
      origin: resolvedOrigin || { id: null, label: originCity || 'Kota Penjual' },
      destination: resolvedDest || { id: null, label: destinationCity || 'Kota Pembeli' },
      weight_gram: rawWeight,
      billable_weight_gram: billableWeight,
      services: fallback,
      quota: await getQuotaStatus()
    };
  }

  const cacheKey = `${resolvedOrigin.id}:${resolvedDest.id}:${billableWeight}:${couriers}`;

  // 1. Check 24-hour memory & MySQL persistent cache first
  const cachedServices = await readCostCache(cacheKey);
  if (cachedServices) {
    return {
      source: 'cache',
      cached: true,
      origin: resolvedOrigin,
      destination: resolvedDest,
      weight_gram: rawWeight,
      billable_weight_gram: billableWeight,
      services: cachedServices,
      quota: await getQuotaStatus()
    };
  }

  // 2. Check daily quota before firing live RajaOngkir request
  const quotaBefore = await getQuotaStatus();
  if (quotaBefore.remaining <= 0) {
    const fallback = calculateFallbackRates({
      originCity: originCity || resolvedOrigin.city_name,
      destCity: destinationCity || resolvedDest.city_name,
      weightGram: rawWeight
    });
    return {
      source: 'fallback_local',
      cached: false,
      quota_exceeded: true,
      origin: resolvedOrigin,
      destination: resolvedDest,
      weight_gram: rawWeight,
      billable_weight_gram: billableWeight,
      services: fallback,
      quota: quotaBefore
    };
  }

  // 3. Deduplicate concurrent calls and hit RajaOngkir once for all couriers combined
  return withInflightDedupe(`cost:${cacheKey}`, async () => {
    const secondRead = await readCostCache(cacheKey);
    if (secondRead) {
      return {
        source: 'cache',
        cached: true,
        origin: resolvedOrigin,
        destination: resolvedDest,
        weight_gram: rawWeight,
        billable_weight_gram: billableWeight,
        services: secondRead,
        quota: await getQuotaStatus()
      };
    }

    try {
      await incrementQuotaHit();
      const body = new URLSearchParams({
        origin: String(resolvedOrigin.id),
        destination: String(resolvedDest.id),
        weight: String(billableWeight),
        courier: couriers
      });
      const resp = await axios.post(`${baseUrl}/calculate/domestic-cost`, body.toString(), {
        headers: {
          key: apiKey,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json'
        },
        timeout: 15000
      });

      const services = normalizeDomesticCostServices(resp.data?.data, billableWeight);
      if (!services.length) {
        throw new Error('RajaOngkir tidak mengembalikan layanan kurir untuk rute ini.');
      }
      await writeCostCache(cacheKey, services);

      return {
        source: 'rajaongkir',
        cached: false,
        origin: resolvedOrigin,
        destination: resolvedDest,
        weight_gram: rawWeight,
        billable_weight_gram: billableWeight,
        services,
        quota: await getQuotaStatus()
      };
    } catch (err) {
      console.warn('⚠️ RajaOngkir calculate cost fallback:', err.response?.data?.meta?.message || err.message);
      const fallback = calculateFallbackRates({
        originCity: originCity || resolvedOrigin.city_name,
        destCity: destinationCity || resolvedDest.city_name,
        weightGram: rawWeight
      });
      return {
        source: 'fallback_local',
        cached: false,
        error: err.response?.data?.meta?.message || err.message,
        origin: resolvedOrigin,
        destination: resolvedDest,
        weight_gram: rawWeight,
        billable_weight_gram: billableWeight,
        services: fallback,
        quota: await getQuotaStatus()
      };
    }
  });
}

function cleanAdminRegionName(val) {
  return String(val || '')
    .replace(/^(kota|kabupaten|kab\.?|kecamatan|kec\.?|kelurahan|kel\.?|desa)\s+/i, '')
    .trim();
}

function extractNominatimParts(addr = {}, displayName = '') {
  const road = String(addr.road || addr.pedestrian || addr.residential || addr.footway || addr.path || '').trim();
  const houseNumber = String(addr.house_number || '').trim();
  const roadLine = [road, houseNumber ? `No. ${houseNumber}` : ''].filter(Boolean).join(' ');
  const neighbourhood = String(addr.neighbourhood || addr.hamlet || '').trim();
  const subdistrict = String(addr.village || addr.suburb || addr.quarter || '').trim();
  const district = cleanAdminRegionName(addr.city_district || addr.district || addr.municipality || '');
  const rawCity = cleanAdminRegionName(addr.city || addr.town || addr.county || addr.regency || addr.state_district || '');
  const state = String(addr.state || '').trim();
  const postcode = String(addr.postcode || '').replace(/\D/g, '').slice(0, 5);

  // Di Indonesia (mis. Purwokerto), kota administratif kerap tercatat di district/city_district dalam Kabupaten Banyumas
  let effectiveCity = rawCity;
  if (/purwokerto/i.test(district)) {
    effectiveCity = 'Purwokerto';
  } else if (!effectiveCity && district) {
    effectiveCity = district;
  }

  const parts = [];
  const pushUnique = (str) => {
    const clean = String(str || '').trim();
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (!parts.some((p) => p.toLowerCase() === norm || p.toLowerCase().includes(norm))) {
      parts.push(clean);
    }
  };
  pushUnique(roadLine);
  pushUnique(neighbourhood);
  pushUnique(subdistrict);
  if (district) pushUnique(`Kec. ${district}`);
  pushUnique(rawCity || effectiveCity);
  pushUnique(state);
  pushUnique(postcode);

  return {
    display_name: displayName || parts.join(', '),
    formatted_address: parts.join(', ') || displayName || '',
    road: roadLine,
    subdistrict,
    district,
    city: effectiveCity,
    regency: rawCity,
    state,
    postcode
  };
}

async function matchRajaOngkirFromGeo({ postcode = '', subdistrict = '', district = '', city = '' }) {
  const candidates = [];
  if (postcode && postcode.length === 5) candidates.push(postcode);
  if (district && district.length >= 3) candidates.push(district);
  if (subdistrict && subdistrict.length >= 3) candidates.push(subdistrict);
  if (city && city.length >= 3) candidates.push(city);

  const tried = new Set();
  for (const term of candidates) {
    const normTerm = normalizeQueryText(term);
    if (!normTerm || tried.has(normTerm)) continue;
    tried.add(normTerm);
    const res = await searchDomesticDestinations(term, 5).catch(() => null);
    if (res && Array.isArray(res.data) && res.data.length) {
      const cityNorm = normalizeQueryText(city);
      const distNorm = normalizeQueryText(district);
      const best = [...res.data].sort((a, b) => {
        const score = (item) => {
          let s = 0;
          if (postcode && item.zip_code === postcode) s += 20;
          if (distNorm && normalizeQueryText(item.district_name).includes(distNorm)) s += 10;
          if (cityNorm && normalizeQueryText(item.city_name).includes(cityNorm)) s += 6;
          return s;
        };
        return score(b) - score(a);
      })[0];
      if (best) return best;
    }
  }
  return null;
}

async function reverseGeocodeCoordinates(latRaw, lonRaw) {
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    const err = new Error('Koordinat latitude/longitude tidak valid.');
    err.statusCode = 400;
    throw err;
  }

  const fixedLat = Number(lat.toFixed(6));
  const fixedLon = Number(lon.toFixed(6));
  const cacheKey = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = memReverseGeoCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < NOMINATIM_GEO_TTL_MS) {
    return { ...cached.data, latitude: fixedLat, longitude: fixedLon, cached: true };
  }

  return withInflightDedupe(`rgeo:${cacheKey}`, async () => {
    const resp = await axios.get('https://nominatim.openstreetmap.org/reverse', {
      params: {
        format: 'jsonv2',
        lat: fixedLat,
        lon: fixedLon,
        addressdetails: 1,
        zoom: 18,
        'accept-language': 'id'
      },
      headers: {
        'User-Agent': 'ReUseMarket-SISTER/1.0 (https://github.com/Dhanz25/ReUse-Mart)',
        'Accept-Language': 'id'
      },
      timeout: 9000
    });

    const data = resp.data || {};
    if (data.error) {
      throw new Error(data.error || 'Alamat tidak ditemukan pada koordinat tersebut.');
    }

    const parts = extractNominatimParts(data.address || {}, data.display_name || '');
    const matchedDest = await matchRajaOngkirFromGeo(parts);
    const result = {
      latitude: fixedLat,
      longitude: fixedLon,
      ...parts,
      city: parts.city || cleanAdminRegionName(matchedDest?.city_name || ''),
      rajaongkir_destination: matchedDest,
      google_maps_url: `https://www.google.com/maps?q=${fixedLat},${fixedLon}`,
      cached: false
    };

    memReverseGeoCache.set(cacheKey, { data: result, ts: Date.now() });
    return result;
  });
}

async function searchMapLocations(queryRaw, limit = 6) {
  const cleanQ = String(queryRaw || '').trim();
  const safeLimit = Math.max(1, Math.min(10, parseInt(limit, 10) || 6));
  if (cleanQ.length < 3) {
    const err = new Error('Kata kunci lokasi minimal 3 karakter.');
    err.statusCode = 400;
    throw err;
  }

  const cacheKey = `${cleanQ.toLowerCase()}|${safeLimit}`;
  const cached = memMapSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < NOMINATIM_GEO_TTL_MS) {
    return cached.data;
  }

  return withInflightDedupe(`fgeo:${cacheKey}`, async () => {
    const resp = await axios.get('https://nominatim.openstreetmap.org/search', {
      params: {
        format: 'jsonv2',
        q: cleanQ,
        countrycodes: 'id',
        addressdetails: 1,
        limit: safeLimit,
        'accept-language': 'id'
      },
      headers: {
        'User-Agent': 'ReUseMarket-SISTER/1.0 (https://github.com/Dhanz25/ReUse-Mart)',
        'Accept-Language': 'id'
      },
      timeout: 9000
    });

    const rows = Array.isArray(resp.data) ? resp.data : [];
    const normalized = rows
      .filter((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)))
      .map((r) => {
        const parts = extractNominatimParts(r.address || {}, r.display_name || '');
        return {
          lat: Number(Number(r.lat).toFixed(6)),
          lon: Number(Number(r.lon).toFixed(6)),
          display_name: r.display_name || parts.formatted_address,
          short_label: parts.formatted_address || r.display_name || '',
          city: parts.city,
          district: parts.district,
          postcode: parts.postcode
        };
      });

    memMapSearchCache.set(cacheKey, { data: normalized, ts: Date.now() });
    return normalized;
  });
}

module.exports = {
  ensureShippingSchema,
  getQuotaStatus,
  searchDomesticDestinations,
  calculateDomesticShippingCost,
  normalizeBillableWeight,
  reverseGeocodeCoordinates,
  searchMapLocations
};
