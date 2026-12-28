# Flight Price Finder

A local, zero-dependency Node.js web app that searches multiple flight APIs in parallel, compares total prices for all passengers in your chosen currency, and automatically looks for cheaper nearby dates or airports when no fares are found or everything is over budget.

## Requirements

- **Node.js 20.6+** (uses built-in `--env-file`, `fetch`, `node:http`, and `node:test`; no npm packages required)

## Setup

1. Copy `.env.example` to `.env` (already created for you):
   ```sh
   cp .env.example .env
   ```
2. Add any API keys you have to `.env`:
   - `SERPAPI_KEY` — [SerpApi Google Flights](https://serpapi.com/google-flights-api) (live prices)
   - `TRAVELPAYOUTS_TOKEN` — [Travelpayouts Aviasales Data API v3](https://support.travelpayouts.com/hc/en-us/articles/203956163) (cached recent prices)
   - `DUFFEL_TOKEN` — [Duffel Air API v2](https://duffel.com/docs/api/offer-requests/create-offer-request) (live prices; `duffel_test_` tokens are detected and never ranked)

   If no keys are configured, the app runs in **Sample Data Mode** with clearly labeled made-up prices.

## Run

```sh
node --env-file=.env server.mjs
```

Then open [http://127.0.0.1:3000](http://127.0.0.1:3000) in your browser. The server binds strictly to `127.0.0.1:3000`.

## Run Tests

```sh
node --test server.test.mjs
```

All tests use mocked API responses and never consume your API quota.

## Adding More Flight Sources

Each flight source in `server.mjs` is implemented as an isolated async function (`searchSerpApi`, `searchTravelpayouts`, `searchDuffel`) that returns a normalized `{ status, fares, error }` object. To add a new source, implement a matching function and register it in `FLIGHT_SOURCES`.
