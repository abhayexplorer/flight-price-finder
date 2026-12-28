import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
export const PORT = Number(process.env.PORT) || 3000;
export const SOURCE_TIMEOUT_MS = 30_000;
export const CACHE_TTL_MS = 10 * 60 * 1000;
export const MAX_SUBSTITUTE_SEARCHES = 6;

export const SUPPORTED_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY', 'CHF', 'SGD', 'AED'
];

// Approximate static exchange rates relative to 1 USD for cross-currency comparison.
export const USD_RATES = {
  USD: 1.0,
  EUR: 0.92,
  GBP: 0.79,
  CAD: 1.38,
  AUD: 1.54,
  INR: 84.5,
  JPY: 154.0,
  CHF: 0.88,
  SGD: 1.34,
  AED: 3.6725
};

const NEARBY_AIRPORT_GROUPS = [
  ['JFK', 'EWR', 'LGA'],
  ['LHR', 'LGW', 'STN', 'LTN'],
  ['CDG', 'ORY'],
  ['ORD', 'MDW'],
  ['SFO', 'OAK', 'SJC'],
  ['LAX', 'BUR', 'SNA', 'ONT'],
  ['IAD', 'DCA', 'BWI'],
  ['HND', 'NRT'],
  ['MIA', 'FLL'],
  ['IAH', 'HOU'],
  ['DFW', 'DAL']
];

export function convertCurrency(amount, fromCurrency, toCurrency) {
  const num = Number(amount);
  if (!Number.isFinite(num)) {
    return { amount: NaN, isApproximate: false };
  }
  const from = String(fromCurrency || 'USD').toUpperCase();
  const to = String(toCurrency || 'USD').toUpperCase();
  if (from === to) {
    return { amount: roundCurrency(num, to), isApproximate: false };
  }
  const fromRate = USD_RATES[from];
  const toRate = USD_RATES[to];
  if (!fromRate || !toRate) {
    return { amount: roundCurrency(num, to), isApproximate: true };
  }
  const usdAmount = num / fromRate;
  const converted = usdAmount * toRate;
  return { amount: roundCurrency(converted, to), isApproximate: true };
}

function roundCurrency(value, currency) {
  if (currency === 'JPY') {
    return Math.round(value);
  }
  return Math.round(value * 100) / 100;
}

export function sanitizeErrorMessage(message, secrets = []) {
  let clean = String(message || 'Unknown error');
  for (const secret of secrets) {
    if (secret && typeof secret === 'string' && secret.length >= 4) {
      clean = clean.split(secret).join('[REDACTED]');
    }
  }
  clean = clean.replace(/([?&](?:api_key|token|access_token|key)=)[^&\s]+/gi, '$1[REDACTED]');
  return clean;
}

export function formatDuration(minutes) {
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) return '—';
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function parseIsoDurationMinutes(iso) {
  if (typeof iso !== 'string') return null;
  const match = iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?$/i);
  if (!match) return null;
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const mins = Number(match[3] || 0);
  return days * 24 * 60 + hours * 60 + mins;
}

function formatTimeDisplay(raw) {
  if (!raw || typeof raw !== 'string') return '';
  // Handle ISO datetime like 2027-01-15T08:30:00 or "2027-01-15 08:30"
  const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]} ${isoMatch[2]}`;
  }
  return raw;
}

function safeHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function getTodayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export const INDIAN_AIRPORTS = [
  { code: 'DEL', city: 'New Delhi', name: 'Indira Gandhi Intl' },
  { code: 'BOM', city: 'Mumbai', name: 'Chhatrapati Shivaji Maharaj Intl' },
  { code: 'BLR', city: 'Bengaluru', name: 'Kempegowda Intl' },
  { code: 'MAA', city: 'Chennai', name: 'Chennai Intl' },
  { code: 'HYD', city: 'Hyderabad', name: 'Rajiv Gandhi Intl' },
  { code: 'CCU', city: 'Kolkata', name: 'Netaji Subhas Chandra Bose Intl' },
  { code: 'AMD', city: 'Ahmedabad', name: 'Sardar Vallabhbhai Patel Intl' },
  { code: 'PNQ', city: 'Pune', name: 'Pune Airport' },
  { code: 'GOI', city: 'Goa (Dabolim)', name: 'Dabolim Airport' },
  { code: 'GOX', city: 'Goa (Mopa)', name: 'Manohar Intl' },
  { code: 'COK', city: 'Kochi', name: 'Cochin Intl' },
  { code: 'JAI', city: 'Jaipur', name: 'Jaipur Intl' },
  { code: 'LKO', city: 'Lucknow', name: 'Chaudhary Charan Singh Intl' },
  { code: 'ATQ', city: 'Amritsar', name: 'Sri Guru Ram Dass Jee Intl' },
  { code: 'GAU', city: 'Guwahati', name: 'Lokpriya Gopinath Bordoloi Intl' },
  { code: 'PAT', city: 'Patna', name: 'Jay Prakash Narayan Airport' },
  { code: 'BBI', city: 'Bhubaneswar', name: 'Biju Patnaik Intl' },
  { code: 'IXC', city: 'Chandigarh', name: 'Shaheed Bhagat Singh Intl' },
  { code: 'TRV', city: 'Thiruvananthapuram', name: 'Trivandrum Intl' },
  { code: 'CCJ', city: 'Kozhikode', name: 'Calicut Intl' },
  { code: 'CNN', city: 'Kannur', name: 'Kannur Intl' },
  { code: 'VTZ', city: 'Visakhapatnam', name: 'Visakhapatnam Intl' },
  { code: 'IDR', city: 'Indore', name: 'Devi Ahilyabai Holkar Airport' },
  { code: 'NAG', city: 'Nagpur', name: 'Dr. Babasaheb Ambedkar Intl' },
  { code: 'SXR', city: 'Srinagar', name: 'Sheikh ul-Alam Intl' },
  { code: 'IXB', city: 'Bagdogra (Siliguri)', name: 'Bagdogra Airport' },
  { code: 'VNS', city: 'Varanasi', name: 'Lal Bahadur Shastri Intl' },
  { code: 'RPR', city: 'Raipur', name: 'Swami Vivekananda Airport' },
  { code: 'IXR', city: 'Ranchi', name: 'Birsa Munda Airport' },
  { code: 'UDR', city: 'Udaipur', name: 'Maharana Pratap Airport' },
  { code: 'JDH', city: 'Jodhpur', name: 'Jodhpur Airport' },
  { code: 'IXJ', city: 'Jammu', name: 'Jammu Airport' },
  { code: 'IXL', city: 'Leh', name: 'Kushok Bakula Rimpochee Airport' },
  { code: 'IXZ', city: 'Port Blair', name: 'Veer Savarkar Intl' },
  { code: 'CJB', city: 'Coimbatore', name: 'Coimbatore Intl' },
  { code: 'IXM', city: 'Madurai', name: 'Madurai Airport' },
  { code: 'TRZ', city: 'Tiruchirappalli', name: 'Tiruchirappalli Intl' },
  { code: 'STV', city: 'Surat', name: 'Surat Intl' },
  { code: 'BDQ', city: 'Vadodara', name: 'Vadodara Airport' },
  { code: 'HSR', city: 'Rajkot', name: 'Rajkot Intl (Hirasar)' },
  { code: 'BHO', city: 'Bhopal', name: 'Raja Bhoj Airport' },
  { code: 'DED', city: 'Dehradun', name: 'Jolly Grant Airport' },
  { code: 'IXE', city: 'Mangaluru', name: 'Mangaluru Intl' },
  { code: 'VGA', city: 'Vijayawada', name: 'Vijayawada Intl' },
  { code: 'TIR', city: 'Tirupati', name: 'Tirupati Airport' },
  { code: 'MYQ', city: 'Mysore', name: 'Mysore Airport' },
  { code: 'IXA', city: 'Agartala', name: 'Maharaja Bir Bikram Airport' },
  { code: 'IMF', city: 'Imphal', name: 'Bir Tikendrajit Intl' },
  { code: 'AJL', city: 'Aizawl', name: 'Lengpui Airport' },
  { code: 'DMU', city: 'Dimapur', name: 'Dimapur Airport' },
  { code: 'DIB', city: 'Dibrugarh', name: 'Dibrugarh Airport' },
  { code: 'JRH', city: 'Jorhat', name: 'Jorhat Airport' },
  { code: 'IXS', city: 'Silchar', name: 'Silchar Airport' },
  { code: 'GOP', city: 'Gorakhpur', name: 'Gorakhpur Airport' },
  { code: 'KNU', city: 'Kanpur', name: 'Kanpur Airport' },
  { code: 'AGR', city: 'Agra', name: 'Agra Airport' },
  { code: 'GWL', city: 'Gwalior', name: 'Rajmata Vijaya Raje Scindia Airport' },
  { code: 'JLR', city: 'Jabalpur', name: 'Jabalpur Airport' },
  { code: 'GAY', city: 'Gaya', name: 'Gaya Airport' },
  { code: 'IXU', city: 'Aurangabad', name: 'Chhatrapati Sambhajinagar Airport' },
  { code: 'KLH', city: 'Kolhapur', name: 'Kolhapur Airport' },
  { code: 'HBX', city: 'Hubballi', name: 'Hubballi Airport' },
  { code: 'IXG', city: 'Belagavi', name: 'Belagavi Airport' },
  { code: 'BHU', city: 'Bhavnagar', name: 'Bhavnagar Airport' },
  { code: 'JSA', city: 'Jaisalmer', name: 'Jaisalmer Airport' },
  { code: 'DHM', city: 'Dharamshala', name: 'Kangra Airport' },
  { code: 'KUU', city: 'Kullu-Manali', name: 'Bhuntar Airport' },
  { code: 'SLV', city: 'Shimla', name: 'Shimla Airport' },
  { code: 'AYJ', city: 'Ayodhya', name: 'Maharishi Valmiki Intl' },
  { code: 'IXD', city: 'Prayagraj', name: 'Prayagraj Airport' }
];

export const AIRPORT_CITY_MAP = Object.fromEntries(
  INDIAN_AIRPORTS.map((a) => [a.code, a.city])
);

const EXPLORE_DESTINATIONS = [
  'JAI', 'LKO', 'ATQ', 'BOM', 'BLR', 'AMD', 'PNQ', 'GOI', 'HYD', 'CCU', 'MAA', 'COK'
];

export function validateSearchInput(raw, now = new Date()) {
  const errors = [];
  const from = String(raw?.from || '').trim().toUpperCase();
  const to = String(raw?.to || '').trim().toUpperCase();
  const departureDate = String(raw?.departureDate || '').trim();
  const returnDate = raw?.returnDate ? String(raw.returnDate).trim() : '';
  const adults = Number(raw?.adults ?? 1);
  const currency = String(raw?.currency || 'USD').trim().toUpperCase();
  const hasMaxPrice = raw?.maxPrice !== undefined && raw?.maxPrice !== null && String(raw.maxPrice).trim() !== '';
  const maxPrice = hasMaxPrice ? Number(raw.maxPrice) : null;

  if (!/^[A-Z]{3}$/.test(from) || from === 'ANY') {
    errors.push('Origin ("From") must be a 3-letter airport code (e.g., DEL).');
  }
  if (!/^[A-Z]{3}$/.test(to)) {
    errors.push('Destination ("To") must be a 3-letter airport code or ANY.');
  }
  if (/^[A-Z]{3}$/.test(from) && /^[A-Z]{3}$/.test(to) && from === to) {
    errors.push('Origin and destination airports must be different.');
  }

  const today = getTodayIso(now);
  if (!isValidIsoDate(departureDate)) {
    errors.push('Departure date must be a valid YYYY-MM-DD date.');
  } else if (departureDate < today) {
    errors.push('Departure date cannot be in the past.');
  }

  if (returnDate) {
    if (!isValidIsoDate(returnDate)) {
      errors.push('Return date must be a valid YYYY-MM-DD date.');
    } else if (isValidIsoDate(departureDate) && returnDate < departureDate) {
      errors.push('Return date must be on or after the departure date.');
    }
  }

  if (!Number.isInteger(adults) || adults < 1 || adults > 9) {
    errors.push('Adults must be a whole number between 1 and 9.');
  }

  if (!SUPPORTED_CURRENCIES.includes(currency)) {
    errors.push(`Currency must be one of: ${SUPPORTED_CURRENCIES.join(', ')}.`);
  }

  if (hasMaxPrice && (!Number.isFinite(maxPrice) || maxPrice <= 0)) {
    errors.push('Maximum total price must be a positive number.');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    params: {
      from,
      to,
      departureDate,
      returnDate: returnDate || null,
      adults,
      currency,
      maxPrice
    }
  };
}

async function fetchWithTimeout(url, options, fetchImpl, timeoutMs, secrets) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs / 1000}s`)), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...options, signal: controller.signal });
    return res;
  } catch (err) {
    if (err?.name === 'AbortError' || controller.signal.aborted) {
      throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw new Error(sanitizeErrorMessage(err?.message || 'Network error', secrets));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 1. SerpApi Google Flights (Live prices)
 */
export async function searchSerpApi(params, { apiKey, fetchImpl = globalThis.fetch, timeoutMs = SOURCE_TIMEOUT_MS, secrets = [] } = {}) {
  const sourceId = 'serpapi';
  const source = 'SerpApi Google Flights';
  if (!apiKey) {
    return { sourceId, source, status: 'no_key', fares: [], message: 'No SERPAPI_KEY configured' };
  }

  const url = new URL('https://serpapi.com/search.json');
  url.searchParams.set('engine', 'google_flights');
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('departure_id', params.from);
  url.searchParams.set('arrival_id', params.to);
  url.searchParams.set('outbound_date', params.departureDate);
  if (params.returnDate) {
    url.searchParams.set('return_date', params.returnDate);
    url.searchParams.set('type', '1');
  } else {
    url.searchParams.set('type', '2');
  }
  url.searchParams.set('adults', String(params.adults));
  url.searchParams.set('currency', params.currency);
  url.searchParams.set('hl', 'en');

  try {
    const res = await fetchWithTimeout(url.toString(), { method: 'GET' }, fetchImpl, timeoutMs, [apiKey, ...secrets]);
    if (!res.ok) {
      return { sourceId, source, status: 'error', fares: [], message: `HTTP ${res.status}` };
    }
    const data = await res.json();
    if (data?.error) {
      return { sourceId, source, status: 'error', fares: [], message: sanitizeErrorMessage(data.error, [apiKey, ...secrets]) };
    }

    const combined = [
      ...(Array.isArray(data?.best_flights) ? data.best_flights : []),
      ...(Array.isArray(data?.other_flights) ? data.other_flights : [])
    ];

    const sourceCurrency = String(data?.search_parameters?.currency || params.currency).toUpperCase();
    const fallbackLink = safeHttpUrl(data?.search_metadata?.google_flights_url || '');

    const fares = [];
    for (const item of combined) {
      const rawPrice = Number(item?.price);
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;

      const { amount: totalPrice, isApproximate } = convertCurrency(rawPrice, sourceCurrency, params.currency);
      const legs = Array.isArray(item?.flights) ? item.flights : [];
      const airlines = [...new Set(legs.map((l) => l?.airline).filter(Boolean))];
      const flightNumbers = legs.map((l) => l?.flight_number).filter(Boolean);
      const firstDep = legs[0]?.departure_airport?.time || '';
      const lastArr = legs[legs.length - 1]?.arrival_airport?.time || '';
      const times = firstDep && lastArr ? `${formatTimeDisplay(firstDep)} → ${formatTimeDisplay(lastArr)}` : 'See airline';
      const durationMinutes = Number.isFinite(Number(item?.total_duration)) ? Number(item.total_duration) : null;
      const stops = Array.isArray(item?.layovers) ? item.layovers.length : Math.max(0, legs.length - 1);

      fares.push({
        sourceId,
        source,
        isLive: true,
        priceType: 'live',
        totalPrice,
        currency: params.currency,
        originalPrice: rawPrice,
        originalCurrency: sourceCurrency,
        isApproximate,
        airline: airlines.join(', ') || 'Multiple airlines',
        flightNumbers: flightNumbers.join(', ') || '—',
        times,
        duration: formatDuration(durationMinutes),
        durationMinutes,
        stops,
        link: fallbackLink
      });
    }

    return { sourceId, source, status: 'ok', fares };
  } catch (err) {
    return {
      sourceId,
      source,
      status: 'error',
      fares: [],
      message: sanitizeErrorMessage(err?.message || 'Request failed', [apiKey, ...secrets])
    };
  }
}

/**
 * 2. Travelpayouts Aviasales v3 (Cached prices, NOT live)
 * Confirmed in official docs: currency parameter is `cy`.
 */
export async function searchTravelpayouts(params, { apiKey, fetchImpl = globalThis.fetch, timeoutMs = SOURCE_TIMEOUT_MS, secrets = [] } = {}) {
  const sourceId = 'travelpayouts';
  const source = 'Travelpayouts';
  if (!apiKey) {
    return { sourceId, source, status: 'no_key', fares: [], message: 'No TRAVELPAYOUTS_TOKEN configured' };
  }

  const url = new URL('https://api.travelpayouts.com/aviasales/v3/prices_for_dates');
  url.searchParams.set('origin', params.from);
  if (params.to !== 'ANY') {
    url.searchParams.set('destination', params.to);
  }
  url.searchParams.set('departure_at', params.departureDate);
  if (params.returnDate) {
    url.searchParams.set('return_at', params.returnDate);
    url.searchParams.set('one_way', 'false');
  } else {
    url.searchParams.set('one_way', 'true');
  }
  url.searchParams.set('cy', params.currency.toLowerCase());
  url.searchParams.set('sorting', 'price');
  url.searchParams.set('limit', params.to === 'ANY' ? '30' : '10');

  try {
    const res = await fetchWithTimeout(
      url.toString(),
      {
        method: 'GET',
        headers: {
          'X-Access-Token': apiKey,
          Accept: 'application/json'
        }
      },
      fetchImpl,
      timeoutMs,
      [apiKey, ...secrets]
    );

    if (!res.ok) {
      return { sourceId, source, status: 'error', fares: [], message: `HTTP ${res.status}` };
    }

    const data = await res.json();
    if (data?.success === false) {
      return {
        sourceId,
        source,
        status: 'error',
        fares: [],
        message: sanitizeErrorMessage(data?.error || 'API returned success=false', [apiKey, ...secrets])
      };
    }

    const items = Array.isArray(data?.data) ? data.data : [];
    const sourceCurrency = String(data?.currency || params.currency).toUpperCase();
    const fares = [];

    for (const item of items) {
      const perAdult = Number(item?.price);
      if (!Number.isFinite(perAdult) || perAdult <= 0) continue;

      // Travelpayouts prices_for_dates returns per-passenger price; multiply by adults for total.
      const rawTotal = perAdult * params.adults;
      const { amount: totalPrice, isApproximate } = convertCurrency(rawTotal, sourceCurrency, params.currency);

      const airline = String(item?.airline || 'Airline');
      const flightNum = item?.flight_number ? `${airline}${item.flight_number}` : '—';
      const depStr = formatTimeDisplay(item?.departure_at);
      const retStr = formatTimeDisplay(item?.return_at);
      const times = retStr ? `Out ${depStr} · Ret ${retStr}` : (depStr || 'Cached date');

      const durationMinutes =
        Number(item?.duration) ||
        ((Number(item?.duration_to) || 0) + (Number(item?.duration_back) || 0)) ||
        null;

      const stops = (Number(item?.transfers) || 0) + (params.returnDate ? (Number(item?.return_transfers) || 0) : 0);

      let link = '';
      if (typeof item?.link === 'string' && item.link.startsWith('/')) {
        link = safeHttpUrl(`https://www.aviasales.com${item.link}`);
      } else {
        link = safeHttpUrl(item?.link || '');
      }

      const destCode = String(item?.destination || (params.to !== 'ANY' ? params.to : '')).toUpperCase();
      fares.push({
        sourceId,
        source,
        isLive: false,
        priceType: 'cached',
        totalPrice,
        currency: params.currency,
        originalPrice: rawTotal,
        originalCurrency: sourceCurrency,
        isApproximate,
        airline,
        flightNumbers: flightNum,
        times,
        duration: formatDuration(durationMinutes),
        durationMinutes,
        stops,
        link,
        destination: destCode,
        destinationCity: AIRPORT_CITY_MAP[destCode] || destCode
      });
    }

    return { sourceId, source, status: 'ok', fares };
  } catch (err) {
    return {
      sourceId,
      source,
      status: 'error',
      fares: [],
      message: sanitizeErrorMessage(err?.message || 'Request failed', [apiKey, ...secrets])
    };
  }
}

/**
 * 3. Duffel API v2 (Live prices; duffel_test_ tokens return fake fares and are never ranked)
 */
export async function searchDuffel(params, { apiKey, fetchImpl = globalThis.fetch, timeoutMs = SOURCE_TIMEOUT_MS, secrets = [] } = {}) {
  const sourceId = 'duffel';
  const source = 'Duffel';
  if (!apiKey) {
    return { sourceId, source, status: 'no_key', fares: [], message: 'No DUFFEL_TOKEN configured' };
  }

  if (apiKey.startsWith('duffel_test_')) {
    return {
      sourceId,
      source,
      status: 'test_key',
      fares: [],
      message: 'Test key (duffel_test_) returns fake fares — excluded from ranking'
    };
  }

  const slices = [
    {
      origin: params.from,
      destination: params.to,
      departure_date: params.departureDate
    }
  ];
  if (params.returnDate) {
    slices.push({
      origin: params.to,
      destination: params.from,
      departure_date: params.returnDate
    });
  }

  const passengers = Array.from({ length: params.adults }, () => ({ type: 'adult' }));

  try {
    const res = await fetchWithTimeout(
      'https://api.duffel.com/air/offer_requests',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Duffel-Version': 'v2',
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          data: {
            slices,
            passengers,
            cabin_class: 'economy'
          }
        })
      },
      fetchImpl,
      timeoutMs,
      [apiKey, ...secrets]
    );

    if (!res.ok) {
      return { sourceId, source, status: 'error', fares: [], message: `HTTP ${res.status}` };
    }

    const json = await res.json();
    if (json?.data?.live_mode === false) {
      return {
        sourceId,
        source,
        status: 'test_key',
        fares: [],
        message: 'Test mode response (live_mode=false) — fake fares excluded from ranking'
      };
    }

    const offers = Array.isArray(json?.data?.offers) ? json.data.offers : [];
    const fares = [];

    for (const offer of offers) {
      const rawPrice = Number(offer?.total_amount);
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;

      const sourceCurrency = String(offer?.total_currency || 'USD').toUpperCase();
      const { amount: totalPrice, isApproximate } = convertCurrency(rawPrice, sourceCurrency, params.currency);

      const offerSlices = Array.isArray(offer?.slices) ? offer.slices : [];
      const allSegments = offerSlices.flatMap((s) => (Array.isArray(s?.segments) ? s.segments : []));
      const firstSeg = offerSlices[0]?.segments?.[0];
      const lastSegOfFirstSlice = offerSlices[0]?.segments?.[offerSlices[0].segments.length - 1];

      const times =
        firstSeg?.departing_at && lastSegOfFirstSlice?.arriving_at
          ? `${formatTimeDisplay(firstSeg.departing_at)} → ${formatTimeDisplay(lastSegOfFirstSlice.arriving_at)}`
          : 'See airline';

      const flightNumbers = allSegments
        .map((seg) => `${seg?.marketing_carrier?.iata_code || ''}${seg?.marketing_carrier_flight_number || ''}`)
        .filter(Boolean)
        .join(', ');

      const durationMinutes = offerSlices.reduce((sum, s) => {
        const mins = parseIsoDurationMinutes(s?.duration);
        return sum + (mins || 0);
      }, 0) || null;

      const stops = offerSlices.reduce((sum, s) => {
        const segCount = Array.isArray(s?.segments) ? s.segments.length : 1;
        return sum + Math.max(0, segCount - 1);
      }, 0);

      const airline =
        offer?.owner?.name ||
        firstSeg?.marketing_carrier?.name ||
        firstSeg?.marketing_carrier?.iata_code ||
        'Airline';

      fares.push({
        sourceId,
        source,
        isLive: true,
        priceType: 'live',
        totalPrice,
        currency: params.currency,
        originalPrice: rawPrice,
        originalCurrency: sourceCurrency,
        isApproximate,
        airline,
        flightNumbers: flightNumbers || '—',
        times,
        duration: formatDuration(durationMinutes),
        durationMinutes,
        stops,
        link: ''
      });
    }

    return { sourceId, source, status: 'ok', fares };
  } catch (err) {
    return {
      sourceId,
      source,
      status: 'error',
      fares: [],
      message: sanitizeErrorMessage(err?.message || 'Request failed', [apiKey, ...secrets])
    };
  }
}

export const FLIGHT_SOURCES = [
  { id: 'serpapi', name: 'SerpApi Google Flights', envKey: 'SERPAPI_KEY', fn: searchSerpApi },
  { id: 'travelpayouts', name: 'Travelpayouts', envKey: 'TRAVELPAYOUTS_TOKEN', fn: searchTravelpayouts },
  { id: 'duffel', name: 'Duffel', envKey: 'DUFFEL_TOKEN', fn: searchDuffel }
];

export function buildSampleFares(params) {
  const basePerAdultUsd = params.returnDate ? 420 : 235;
  const templates = [
    {
      airline: 'Delta Air Lines',
      flightNumbers: params.returnDate ? 'DL401, DL402' : 'DL401',
      multiplier: 1.0,
      times: `${params.departureDate} 08:15 → ${params.departureDate} 11:40`,
      durationMinutes: 325,
      stops: 0
    },
    {
      airline: 'United Airlines',
      flightNumbers: params.returnDate ? 'UA812, UA819' : 'UA812',
      multiplier: 1.14,
      times: `${params.departureDate} 13:05 → ${params.departureDate} 18:20`,
      durationMinutes: 435,
      stops: 1
    },
    {
      airline: 'JetBlue',
      flightNumbers: params.returnDate ? 'B6223, B6228' : 'B6223',
      multiplier: 0.94,
      times: `${params.departureDate} 06:10 → ${params.departureDate} 11:55`,
      durationMinutes: 390,
      stops: 1
    }
  ];

  return templates.map((t) => {
    const rawUsd = Math.round(basePerAdultUsd * t.multiplier * params.adults);
    const { amount: totalPrice, isApproximate } = convertCurrency(rawUsd, 'USD', params.currency);
    return {
      sourceId: 'sample',
      source: 'Sample Data (made-up prices)',
      isLive: false,
      priceType: 'sample',
      totalPrice,
      currency: params.currency,
      originalPrice: rawUsd,
      originalCurrency: 'USD',
      isApproximate,
      airline: t.airline,
      flightNumbers: t.flightNumbers,
      times: t.times,
      duration: formatDuration(t.durationMinutes),
      durationMinutes: t.durationMinutes,
      stops: t.stops,
      link: ''
    };
  });
}

export function generateSubstituteCandidates(params, now = new Date()) {
  const today = getTodayIso(now);
  const candidates = [];
  const seenKeys = new Set([`${params.from}|${params.to}|${params.departureDate}|${params.returnDate || ''}`]);

  const addCandidate = (nextParams, changeLabel) => {
    if (candidates.length >= MAX_SUBSTITUTE_SEARCHES) return;
    if (nextParams.departureDate < today) return;
    if (nextParams.from === nextParams.to) return;
    const key = `${nextParams.from}|${nextParams.to}|${nextParams.departureDate}|${nextParams.returnDate || ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({ params: nextParams, changeLabel });
  };

  // Date shifts: ±1 day, ±2 days
  const dateShifts = [
    { delta: -1, label: '1 day earlier' },
    { delta: 1, label: '1 day later' },
    { delta: -2, label: '2 days earlier' },
    { delta: 2, label: '2 days later' }
  ];

  const originGroup = NEARBY_AIRPORT_GROUPS.find((g) => g.includes(params.from)) || [];
  const destGroup = NEARBY_AIRPORT_GROUPS.find((g) => g.includes(params.to)) || [];
  const altOrigins = originGroup.filter((code) => code !== params.from);
  const altDests = destGroup.filter((code) => code !== params.to);

  // Interleave date shifts and nearby airports within the 6-search limit
  let dIdx = 0;
  let oIdx = 0;
  let aIdx = 0;

  while (
    candidates.length < MAX_SUBSTITUTE_SEARCHES &&
    (dIdx < dateShifts.length || oIdx < altOrigins.length || aIdx < altDests.length)
  ) {
    if (dIdx < dateShifts.length) {
      const { delta, label } = dateShifts[dIdx++];
      const dep = addDaysIso(params.departureDate, delta);
      const ret = params.returnDate ? addDaysIso(params.returnDate, delta) : null;
      addCandidate(
        { ...params, departureDate: dep, returnDate: ret },
        `${label} (${dep}${ret ? ` → ${ret}` : ''})`
      );
    }
    if (oIdx < altOrigins.length) {
      const altFrom = altOrigins[oIdx++];
      addCandidate(
        { ...params, from: altFrom },
        `Depart from ${altFrom} instead of ${params.from}`
      );
    }
    if (aIdx < altDests.length) {
      const altTo = altDests[aIdx++];
      addCandidate(
        { ...params, to: altTo },
        `Arrive at ${altTo} instead of ${params.to}`
      );
    }
  }

  return candidates.slice(0, MAX_SUBSTITUTE_SEARCHES);
}

export function rankFares(fares) {
  const sorted = [...fares].sort((a, b) => a.totalPrice - b.totalPrice);
  const bestLive = sorted.find((f) => f.isLive) || null;
  const bestCached = sorted.find((f) => !f.isLive) || null;
  const mainFare = bestLive || bestCached || null;
  const usedCachedAsMain = !bestLive && Boolean(bestCached);
  const otherFares = mainFare ? sorted.filter((f) => f !== mainFare) : [];
  return { mainFare, otherFares, allSorted: sorted, usedCachedAsMain };
}

export function createSearchService({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = SOURCE_TIMEOUT_MS,
  cacheTtlMs = CACHE_TTL_MS,
  now = () => new Date()
} = {}) {
  const cache = new Map();

  function getCacheKey(params) {
    return JSON.stringify([
      params.from,
      params.to,
      params.departureDate,
      params.returnDate || '',
      params.adults,
      params.currency
    ]);
  }

  async function runSingleSearch(params) {
    const key = getCacheKey(params);
    const currentNow = now();
    const cached = cache.get(key);
    if (cached && currentNow.getTime() - cached.timestamp < cacheTtlMs) {
      return { ...cached.result, cachedHit: true };
    }

    const secrets = FLIGHT_SOURCES.map((s) => env[s.envKey]).filter(Boolean);
    const hasAnyKey = secrets.length > 0;

    if (!hasAnyKey) {
      const sampleFares = buildSampleFares(params);
      const ranked = rankFares(sampleFares);
      const result = {
        params,
        isSampleData: true,
        allFailed: false,
        ...ranked,
        sources: FLIGHT_SOURCES.map((s) => ({
          sourceId: s.id,
          source: s.name,
          status: 'no_key',
          fareCount: 0,
          message: `No ${s.envKey} configured`
        })),
        cachedHit: false
      };
      cache.set(key, { timestamp: currentNow.getTime(), result });
      return result;
    }

    const sourceResults = await Promise.all(
      FLIGHT_SOURCES.map((s) =>
        s.fn(params, {
          apiKey: env[s.envKey] || '',
          fetchImpl,
          timeoutMs,
          secrets
        })
      )
    );

    const sources = sourceResults.map((r) => ({
      sourceId: r.sourceId,
      source: r.source,
      status: r.status,
      fareCount: r.fares.length,
      message: r.message || ''
    }));

    const configuredSources = sourceResults.filter((r) => r.status !== 'no_key');
    const allFailed =
      configuredSources.length > 0 &&
      configuredSources.every((r) => r.status === 'error');

    const allFares = sourceResults.flatMap((r) => r.fares);
    const ranked = rankFares(allFares);

    const result = {
      params,
      isSampleData: false,
      allFailed,
      ...ranked,
      sources,
      cachedHit: false
    };

    if (!allFailed) {
      cache.set(key, { timestamp: currentNow.getTime(), result });
    }
    return result;
  }

  async function findSubstitutes(params, { bestExistingPrice = null } = {}) {
    const candidates = generateSubstituteCandidates(params, now());
    if (candidates.length === 0) {
      return { searchesRun: 0, substitutes: [] };
    }

    const results = await Promise.all(
      candidates.map(async (cand) => {
        const res = await runSingleSearch(cand.params);
        return { changeLabel: cand.changeLabel, params: cand.params, result: res };
      })
    );

    const substitutes = [];
    for (const item of results) {
      if (item.result.allFailed) continue;
      for (const fare of item.result.allSorted) {
        if (bestExistingPrice !== null && fare.totalPrice >= bestExistingPrice) {
          continue;
        }
        substitutes.push({
          ...fare,
          changeLabel: item.changeLabel,
          isSampleData: item.result.isSampleData,
          searchParams: item.params
        });
      }
    }

    substitutes.sort((a, b) => a.totalPrice - b.totalPrice);
    return {
      searchesRun: candidates.length,
      substitutes: substitutes.slice(0, 12)
    };
  }

  async function runExploreSearch(params) {
    const key = `explore|${getCacheKey(params)}`;
    const currentNow = now();
    const cached = cache.get(key);
    if (cached && currentNow.getTime() - cached.timestamp < cacheTtlMs) {
      return { ...cached.result, cachedHit: true };
    }

    const targets = EXPLORE_DESTINATIONS.filter((code) => code !== params.from);
    const secrets = FLIGHT_SOURCES.map((s) => env[s.envKey]).filter(Boolean);

    if (secrets.length === 0) {
      const sampleFares = targets.map((destCode, idx) => {
        const baseUsd = 38 + idx * 9 + (params.returnDate ? 35 : 0);
        const rawUsd = Math.round(baseUsd * params.adults);
        const { amount: totalPrice, isApproximate } = convertCurrency(rawUsd, 'USD', params.currency);
        const airlines = ['IndiGo', 'Air India Express', 'Akasa Air', 'Air India', 'SpiceJet'];
        const airline = airlines[idx % airlines.length];
        return {
          sourceId: 'sample',
          source: 'Sample Data (made-up prices)',
          isLive: false,
          priceType: 'sample',
          totalPrice,
          currency: params.currency,
          originalPrice: rawUsd,
          originalCurrency: 'USD',
          isApproximate,
          airline,
          flightNumbers: `${airline.slice(0, 2).toUpperCase()}${200 + idx * 17}`,
          times: `${params.departureDate} ${String(6 + (idx % 12)).padStart(2, '0')}:15 → ${String(8 + (idx % 12)).padStart(2, '0')}:40`,
          duration: formatDuration(95 + (idx % 5) * 25),
          durationMinutes: 95 + (idx % 5) * 25,
          stops: idx > 7 ? 1 : 0,
          link: '',
          destination: destCode,
          destinationCity: AIRPORT_CITY_MAP[destCode] || destCode
        };
      });

      const ranked = rankFares(sampleFares);
      const bestPrice = ranked.mainFare ? ranked.mainFare.totalPrice : null;
      const overBudget = params.maxPrice !== null && bestPrice !== null && bestPrice > params.maxPrice;
      const result = {
        params,
        isExploreMode: true,
        isSampleData: true,
        allFailed: false,
        overBudget,
        noFaresFound: false,
        autoSubstitutesTriggered: false,
        substitutes: null,
        ...ranked,
        sources: FLIGHT_SOURCES.map((s) => ({
          sourceId: s.id,
          source: s.name,
          status: 'no_key',
          fareCount: 0,
          message: `No ${s.envKey} configured`
        })),
        cachedHit: false
      };
      cache.set(key, { timestamp: currentNow.getTime(), result });
      return result;
    }

    const exploreTargets = targets.slice(0, 8);
    const collectedFares = [];
    const sourceStatuses = new Map(
      FLIGHT_SOURCES.map((s) => [
        s.id,
        {
          sourceId: s.id,
          source: s.name,
          status: env[s.envKey] ? 'ok' : 'no_key',
          fareCount: 0,
          message: env[s.envKey] ? '' : `No ${s.envKey} configured`
        }
      ])
    );

    const tasks = [];
    if (env.TRAVELPAYOUTS_TOKEN) {
      tasks.push(
        searchTravelpayouts(params, {
          apiKey: env.TRAVELPAYOUTS_TOKEN,
          fetchImpl,
          timeoutMs,
          secrets
        }).then((r) => {
          const st = sourceStatuses.get('travelpayouts');
          st.status = r.status;
          st.message = r.message || '';
          st.fareCount += r.fares.length;
          collectedFares.push(...r.fares);
        })
      );
    }

    for (const destCode of exploreTargets) {
      const destParams = { ...params, to: destCode };
      if (env.SERPAPI_KEY) {
        tasks.push(
          searchSerpApi(destParams, {
            apiKey: env.SERPAPI_KEY,
            fetchImpl,
            timeoutMs,
            secrets
          }).then((r) => {
            const st = sourceStatuses.get('serpapi');
            if (r.status === 'error' && st.fareCount === 0) {
              st.status = 'error';
              st.message = r.message || '';
            } else if (r.status === 'ok') {
              st.status = 'ok';
            }
            st.fareCount += r.fares.length;
            for (const f of r.fares) {
              collectedFares.push({
                ...f,
                destination: destCode,
                destinationCity: AIRPORT_CITY_MAP[destCode] || destCode
              });
            }
          })
        );
      }
      if (env.DUFFEL_TOKEN) {
        tasks.push(
          searchDuffel(destParams, {
            apiKey: env.DUFFEL_TOKEN,
            fetchImpl,
            timeoutMs,
            secrets
          }).then((r) => {
            const st = sourceStatuses.get('duffel');
            st.status = r.status;
            st.message = r.message || '';
            st.fareCount += r.fares.length;
            for (const f of r.fares) {
              collectedFares.push({
                ...f,
                destination: destCode,
                destinationCity: AIRPORT_CITY_MAP[destCode] || destCode
              });
            }
          })
        );
      }
    }

    await Promise.all(tasks);

    // Keep cheapest fare per destination + live/cached distinction
    const byDest = new Map();
    for (const f of collectedFares) {
      const d = f.destination || 'UNK';
      const existing = byDest.get(d);
      if (!existing || f.totalPrice < existing.totalPrice) {
        byDest.set(d, f);
      }
    }

    const dedupedFares = [...byDest.values()];
    const ranked = rankFares(dedupedFares);
    const sources = [...sourceStatuses.values()];
    const configured = sources.filter((s) => s.status !== 'no_key');
    const allFailed = configured.length > 0 && configured.every((s) => s.status === 'error');
    const bestPrice = ranked.mainFare ? ranked.mainFare.totalPrice : null;
    const overBudget = params.maxPrice !== null && bestPrice !== null && bestPrice > params.maxPrice;
    const noFaresFound = !allFailed && !ranked.mainFare;

    const result = {
      params,
      isExploreMode: true,
      isSampleData: false,
      allFailed,
      overBudget,
      noFaresFound,
      autoSubstitutesTriggered: false,
      substitutes: null,
      ...ranked,
      sources,
      cachedHit: false
    };
    if (!allFailed) {
      cache.set(key, { timestamp: currentNow.getTime(), result });
    }
    return result;
  }

  async function searchWithSubstitutes(params) {
    if (params.to === 'ANY') {
      return runExploreSearch(params);
    }
    const main = await runSingleSearch(params);
    const bestPrice = main.mainFare ? main.mainFare.totalPrice : null;
    const overBudget =
      params.maxPrice !== null &&
      bestPrice !== null &&
      bestPrice > params.maxPrice;
    const noFaresFound = !main.allFailed && !main.mainFare;

    let substitutes = null;
    if (noFaresFound || overBudget) {
      substitutes = await findSubstitutes(params, { bestExistingPrice: bestPrice });
    }

    return {
      ...main,
      overBudget,
      noFaresFound,
      autoSubstitutesTriggered: Boolean(substitutes),
      substitutes
    };
  }

  return {
    runSingleSearch,
    findSubstitutes,
    searchWithSubstitutes,
    clearCache: () => cache.clear()
  };
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 64 * 1024) {
      throw new Error('Request body too large');
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

export function createAppServer(serviceOptions = {}) {
  const service = createSearchService(serviceOptions);

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);

    if (req.method === 'GET' && reqUrl.pathname === '/') {
      try {
        const html = await fs.readFile(path.join(__dirname, 'index.html'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      } catch {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Failed to load index.html');
      }
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/health') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/airports') {
      sendJson(res, 200, { ok: true, airports: INDIAN_AIRPORTS });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/search') {
      try {
        const body = await readJsonBody(req);
        const validation = validateSearchInput(body);
        if (!validation.ok) {
          sendJson(res, 400, { ok: false, errors: validation.errors });
          return;
        }
        const data = await service.searchWithSubstitutes(validation.params);
        sendJson(res, 200, { ok: true, ...data });
      } catch (err) {
        sendJson(res, 400, { ok: false, errors: [err?.message || 'Invalid request'] });
      }
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/substitutes') {
      try {
        const body = await readJsonBody(req);
        const validation = validateSearchInput(body);
        if (!validation.ok) {
          sendJson(res, 400, { ok: false, errors: validation.errors });
          return;
        }
        const bestExistingPrice =
          body?.bestExistingPrice !== undefined && body?.bestExistingPrice !== null
            ? Number(body.bestExistingPrice)
            : null;
        const data = await service.findSubstitutes(validation.params, {
          bestExistingPrice: Number.isFinite(bestExistingPrice) ? bestExistingPrice : null
        });
        sendJson(res, 200, { ok: true, ...data });
      } catch (err) {
        sendJson(res, 400, { ok: false, errors: [err?.message || 'Invalid request'] });
      }
      return;
    }

    sendJson(res, 404, { ok: false, errors: ['Not found'] });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const server = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`Flight Price Finder listening on http://${HOST}:${PORT}`);
  });
}
