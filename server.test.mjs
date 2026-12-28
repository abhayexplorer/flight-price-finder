import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSearchService,
  validateSearchInput,
  generateSubstituteCandidates,
  sanitizeErrorMessage,
  INDIAN_AIRPORTS
} from './server.mjs';

const FIXED_NOW = new Date('2027-01-01T12:00:00Z');
const BASE_PARAMS = {
  from: 'JFK',
  to: 'LAX',
  departureDate: '2027-01-15',
  returnDate: null,
  adults: 2,
  currency: 'USD',
  maxPrice: null
};

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    }
  };
}

test('normal search: combines sources, reads other_flights when best_flights missing, highlights cheapest live fare', async () => {
  const seenUrls = [];
  const mockFetch = async (url, opts) => {
    seenUrls.push({ url: String(url), opts });
    if (String(url).includes('serpapi.com')) {
      return jsonResponse({
        search_parameters: { currency: 'USD' },
        search_metadata: { google_flights_url: 'https://www.google.com/travel/flights' },
        // best_flights intentionally omitted
        other_flights: [
          {
            price: 620,
            total_duration: 360,
            layovers: [],
            flights: [
              {
                airline: 'Delta',
                flight_number: 'DL 401',
                departure_airport: { id: 'JFK', time: '2027-01-15 08:00' },
                arrival_airport: { id: 'LAX', time: '2027-01-15 11:00' }
              }
            ]
          }
        ]
      });
    }
    if (String(url).includes('travelpayouts.com')) {
      // Verify `cy` parameter is used
      assert.match(String(url), /[?&]cy=usd/);
      assert.equal(opts.headers['X-Access-Token'], 'tp_secret_key');
      return jsonResponse({
        success: true,
        currency: 'usd',
        data: [
          {
            price: 250, // per adult -> 500 total for 2 adults (cheaper, but cached!)
            airline: 'B6',
            flight_number: '223',
            departure_at: '2027-01-15T06:30:00Z',
            transfers: 0,
            duration: 355,
            link: '/search/JFK1501LAX1'
          }
        ]
      });
    }
    if (String(url).includes('duffel.com')) {
      assert.equal(opts.headers['Duffel-Version'], 'v2');
      return jsonResponse({
        data: {
          live_mode: true,
          offers: [
            {
              total_amount: '580.00',
              total_currency: 'USD',
              owner: { name: 'United Airlines' },
              slices: [
                {
                  duration: 'PT6H10M',
                  segments: [
                    {
                      departing_at: '2027-01-15T09:00:00Z',
                      arriving_at: '2027-01-15T12:10:00Z',
                      marketing_carrier: { iata_code: 'UA', name: 'United' },
                      marketing_carrier_flight_number: '812'
                    }
                  ]
                }
              ]
            }
          ]
        }
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const service = createSearchService({
    env: {
      SERPAPI_KEY: 'serp_secret',
      TRAVELPAYOUTS_TOKEN: 'tp_secret_key',
      DUFFEL_TOKEN: 'duffel_live_secret'
    },
    fetchImpl: mockFetch,
    now: () => FIXED_NOW
  });

  const res = await service.searchWithSubstitutes(BASE_PARAMS);
  assert.equal(res.isSampleData, false);
  assert.equal(res.allFailed, false);
  // Cheapest LIVE fare is Duffel ($580), even though Travelpayouts cached is $500
  assert.equal(res.mainFare.sourceId, 'duffel');
  assert.equal(res.mainFare.totalPrice, 580);
  assert.equal(res.mainFare.isLive, true);
  assert.equal(res.usedCachedAsMain, false);

  // Other fares sorted cheapest to most expensive: Travelpayouts ($500), SerpApi ($620)
  assert.equal(res.otherFares.length, 2);
  assert.equal(res.otherFares[0].sourceId, 'travelpayouts');
  assert.equal(res.otherFares[0].totalPrice, 500);
  assert.equal(res.otherFares[0].isLive, false);
  assert.equal(res.otherFares[1].sourceId, 'serpapi');
  assert.equal(res.otherFares[1].totalPrice, 620);
  assert.equal(res.autoSubstitutesTriggered, false);
});

test('no results: triggers automatic substitute searches (max 6, no past dates)', async () => {
  const searchedQueries = [];
  const mockFetch = async (url) => {
    searchedQueries.push(String(url));
    if (String(url).includes('serpapi.com')) {
      const u = new URL(url);
      if (u.searchParams.get('departure_id') === 'EWR') {
        return jsonResponse({
          search_parameters: { currency: 'USD' },
          best_flights: [
            {
              price: 410,
              total_duration: 340,
              layovers: [],
              flights: [
                {
                  airline: 'United',
                  flight_number: 'UA 100',
                  departure_airport: { id: 'EWR', time: '2027-01-15 07:00' },
                  arrival_airport: { id: 'LAX', time: '2027-01-15 10:40' }
                }
              ]
            }
          ]
        });
      }
      return jsonResponse({ search_parameters: { currency: 'USD' }, other_flights: [] });
    }
    return jsonResponse({ data: [] });
  };

  const service = createSearchService({
    env: { SERPAPI_KEY: 'serp_secret' },
    fetchImpl: mockFetch,
    now: () => FIXED_NOW
  });

  const res = await service.searchWithSubstitutes(BASE_PARAMS);
  assert.equal(res.noFaresFound, true);
  assert.equal(res.autoSubstitutesTriggered, true);
  assert.ok(res.substitutes.searchesRun <= 6);
  assert.ok(res.substitutes.substitutes.length >= 1);
  assert.match(res.substitutes.substitutes[0].changeLabel, /EWR/);
});

test('over budget: automatically finds substitutes and keeps only cheaper ones', async () => {
  const mockFetch = async (url) => {
    const u = new URL(url);
    const dep = u.searchParams.get('outbound_date');
    if (dep === '2027-01-15') {
      return jsonResponse({
        search_parameters: { currency: 'USD' },
        other_flights: [
          {
            price: 700,
            total_duration: 360,
            flights: [{ airline: 'Delta', flight_number: 'DL 1', departure_airport: { time: '08:00' }, arrival_airport: { time: '11:00' } }]
          }
        ]
      });
    }
    const price = dep === '2027-01-14' ? 450 : 750;
    return jsonResponse({
      search_parameters: { currency: 'USD' },
      other_flights: [
        {
          price,
          total_duration: 360,
          flights: [{ airline: 'Delta', flight_number: 'DL 2', departure_airport: { time: '08:00' }, arrival_airport: { time: '11:00' } }]
        }
      ]
    });
  };

  const service = createSearchService({
    env: { SERPAPI_KEY: 'serp_secret' },
    fetchImpl: mockFetch,
    now: () => FIXED_NOW
  });

  const res = await service.searchWithSubstitutes({ ...BASE_PARAMS, maxPrice: 500 });
  assert.equal(res.overBudget, true);
  assert.equal(res.autoSubstitutesTriggered, true);
  // Only $450 (< $700) should appear, never $750
  assert.ok(res.substitutes.substitutes.every((s) => s.totalPrice < 700));
  assert.equal(res.substitutes.substitutes[0].totalPrice, 450);
});

test('one source failing: does not break search and strips secret keys from error messages', async () => {
  const secretKey = 'super_secret_serp_12345';
  const mockFetch = async (url) => {
    if (String(url).includes('serpapi.com')) {
      throw new Error(`Failed connecting with key ${secretKey}`);
    }
    if (String(url).includes('travelpayouts.com')) {
      return jsonResponse({
        success: true,
        currency: 'usd',
        data: [{ price: 200, airline: 'AA', flight_number: '10', departure_at: '2027-01-15T10:00:00Z', transfers: 0, duration: 350 }]
      });
    }
    return jsonResponse({});
  };

  const service = createSearchService({
    env: { SERPAPI_KEY: secretKey, TRAVELPAYOUTS_TOKEN: 'tp_tok' },
    fetchImpl: mockFetch,
    now: () => FIXED_NOW
  });

  const res = await service.searchWithSubstitutes(BASE_PARAMS);
  assert.equal(res.allFailed, false);
  assert.equal(res.usedCachedAsMain, true);
  assert.equal(res.mainFare.sourceId, 'travelpayouts');
  const serpStatus = res.sources.find((s) => s.sourceId === 'serpapi');
  assert.equal(serpStatus.status, 'error');
  assert.equal(serpStatus.message.includes(secretKey), false);
});

test('all sources failing: sets allFailed=true and does not report no flights', async () => {
  const mockFetch = async () => jsonResponse({ error: 'Upstream down' }, 503);

  const service = createSearchService({
    env: { SERPAPI_KEY: 'k1', TRAVELPAYOUTS_TOKEN: 'k2', DUFFEL_TOKEN: 'duffel_live_k3' },
    fetchImpl: mockFetch,
    now: () => FIXED_NOW
  });

  const res = await service.searchWithSubstitutes(BASE_PARAMS);
  assert.equal(res.allFailed, true);
  assert.equal(res.mainFare, null);
  assert.equal(res.noFaresFound, false);
  assert.equal(res.autoSubstitutesTriggered, false);
});

test('round trip: sends return parameters to all sources and shifts return date in substitutes', async () => {
  let serpParams = null;
  let tpParams = null;
  let duffelBody = null;

  const mockFetch = async (url, opts) => {
    const u = new URL(url);
    if (u.hostname.includes('serpapi.com')) {
      serpParams = u.searchParams;
      return jsonResponse({ search_parameters: { currency: 'USD' }, other_flights: [] });
    }
    if (u.hostname.includes('travelpayouts.com')) {
      tpParams = u.searchParams;
      return jsonResponse({ success: true, data: [] });
    }
    if (u.hostname.includes('duffel.com')) {
      duffelBody = JSON.parse(opts.body);
      return jsonResponse({ data: { live_mode: true, offers: [] } });
    }
    return jsonResponse({});
  };

  const service = createSearchService({
    env: { SERPAPI_KEY: 'k1', TRAVELPAYOUTS_TOKEN: 'k2', DUFFEL_TOKEN: 'duffel_live_k3' },
    fetchImpl: mockFetch,
    now: () => FIXED_NOW
  });

  const roundTripParams = { ...BASE_PARAMS, returnDate: '2027-01-22' };
  await service.runSingleSearch(roundTripParams);

  assert.equal(serpParams.get('type'), '1');
  assert.equal(serpParams.get('return_date'), '2027-01-22');
  assert.equal(tpParams.get('one_way'), 'false');
  assert.equal(tpParams.get('return_at'), '2027-01-22');
  assert.equal(duffelBody.data.slices.length, 2);
  assert.equal(duffelBody.data.slices[1].origin, 'LAX');
  assert.equal(duffelBody.data.slices[1].destination, 'JFK');
  assert.equal(duffelBody.data.slices[1].departure_date, '2027-01-22');

  const cands = generateSubstituteCandidates(roundTripParams, FIXED_NOW);
  const dateShift = cands.find((c) => c.params.departureDate === '2027-01-14');
  assert.ok(dateShift);
  assert.equal(dateShift.params.returnDate, '2027-01-21');
});

test('currency conversion: marks converted prices as approximate', async () => {
  const mockFetch = async () =>
    jsonResponse({
      data: {
        live_mode: true,
        offers: [
          {
            total_amount: '460.00',
            total_currency: 'EUR',
            owner: { name: 'Air France' },
            slices: [{ duration: 'PT7H', segments: [{ departing_at: '2027-01-15T10:00', arriving_at: '2027-01-15T17:00', marketing_carrier: { iata_code: 'AF' }, marketing_carrier_flight_number: '11' }] }]
          }
        ]
      }
    });

  const service = createSearchService({
    env: { DUFFEL_TOKEN: 'duffel_live_k3' },
    fetchImpl: mockFetch,
    now: () => FIXED_NOW
  });

  const res = await service.runSingleSearch({ ...BASE_PARAMS, currency: 'USD' });
  assert.equal(res.mainFare.currency, 'USD');
  assert.equal(res.mainFare.originalCurrency, 'EUR');
  assert.equal(res.mainFare.originalPrice, 460);
  assert.equal(res.mainFare.isApproximate, true);
  assert.equal(res.mainFare.totalPrice, 500);
});

test('Duffel test key: duffel_test_ token is detected and never ranked', async () => {
  let fetchCalled = false;
  const mockFetch = async () => {
    fetchCalled = true;
    return jsonResponse({});
  };

  const service = createSearchService({
    env: { DUFFEL_TOKEN: 'duffel_test_fake_token_123' },
    fetchImpl: mockFetch,
    now: () => FIXED_NOW
  });

  const res = await service.runSingleSearch(BASE_PARAMS);
  assert.equal(fetchCalled, false);
  assert.equal(res.mainFare, null);
  const duffelStatus = res.sources.find((s) => s.sourceId === 'duffel');
  assert.equal(duffelStatus.status, 'test_key');
});

test('sample data mode & 10-minute cache', async () => {
  const service = createSearchService({
    env: {},
    now: () => FIXED_NOW
  });

  const first = await service.runSingleSearch(BASE_PARAMS);
  assert.equal(first.isSampleData, true);
  assert.equal(first.cachedHit, false);
  assert.ok(first.mainFare);

  const second = await service.runSingleSearch(BASE_PARAMS);
  assert.equal(second.cachedHit, true);
});

test('input validation & error sanitization', () => {
  const bad = validateSearchInput(
    { from: 'JFK', to: 'JFK', departureDate: '2026-12-01', adults: 10, currency: 'USD', maxPrice: -5 },
    FIXED_NOW
  );
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 4);

  const clean = sanitizeErrorMessage('https://serpapi.com/search.json?api_key=abc12345&q=1', ['abc12345']);
  assert.equal(clean.includes('abc12345'), false);
});

test('Indian airports list and Explore All Cities (to=ANY) mode', async () => {
  assert.ok(INDIAN_AIRPORTS.length >= 50);
  assert.ok(INDIAN_AIRPORTS.some((a) => a.code === 'DEL' && a.city === 'New Delhi'));

  const validAny = validateSearchInput(
    { from: 'DEL', to: 'ANY', departureDate: '2027-02-01', adults: 1, currency: 'INR' },
    FIXED_NOW
  );
  assert.equal(validAny.ok, true);

  // Sample mode explore from DEL
  const sampleService = createSearchService({ env: {}, now: () => FIXED_NOW });
  const sampleExplore = await sampleService.searchWithSubstitutes(validAny.params);
  assert.equal(sampleExplore.isExploreMode, true);
  assert.equal(sampleExplore.isSampleData, true);
  assert.ok(sampleExplore.mainFare.destination);
  assert.ok(sampleExplore.otherFares.length >= 5);
  assert.ok(sampleExplore.mainFare.totalPrice <= sampleExplore.otherFares[0].totalPrice);

  // Mocked Travelpayouts explore from DEL (omits destination param)
  const tpService = createSearchService({
    env: { TRAVELPAYOUTS_TOKEN: 'tp_tok' },
    fetchImpl: async (url) => {
      const u = new URL(url);
      assert.equal(u.searchParams.get('origin'), 'DEL');
      assert.equal(u.searchParams.get('destination'), null);
      return jsonResponse({
        success: true,
        currency: 'inr',
        data: [
          { destination: 'BOM', price: 4200, airline: '6E', flight_number: '201', departure_at: '2027-02-01T08:00:00Z', transfers: 0, duration: 130 },
          { destination: 'JAI', price: 2400, airline: 'SG', flight_number: '101', departure_at: '2027-02-01T06:00:00Z', transfers: 0, duration: 60 }
        ]
      });
    },
    now: () => FIXED_NOW
  });
  const tpExplore = await tpService.searchWithSubstitutes(validAny.params);
  assert.equal(tpExplore.isExploreMode, true);
  assert.equal(tpExplore.mainFare.destination, 'JAI');
  assert.equal(tpExplore.mainFare.destinationCity, 'Jaipur');
  assert.equal(tpExplore.mainFare.totalPrice, 2400);
  assert.equal(tpExplore.otherFares[0].destination, 'BOM');
});
