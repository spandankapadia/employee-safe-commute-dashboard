# Employee Safe Commute Dashboard

Employee Safe Commute Dashboard is a static enterprise safety portal for helping employees make better commute decisions during monsoon rain, storms, traffic disruption, public transport delays, and emergency conditions.

The site consolidates city-specific commute dashboards into one simple landing page with clear risk indicators, source freshness cues, and quick access to emergency and official source links.

## Included Cities

- Mumbai Daily Navigator
- Delhi Daily Navigator
- Bengaluru Intelligence

## Project Structure

```text
index.html
cities/
  mumbai.html
  delhi.html
  bengaluru.html
assets/
  css/
  js/
  icons/
  images/
docs/
originals/
```

The `originals/` folder preserves copies of the dashboard files that were used as the base for the organized site. Archived source dashboards in `originals/` are not production app pages. Vercel redirects `/originals/*` to the safe homepage so old built-in demo data is not shown as live.

## Data Safety Model

The app does not silently fall back to static data. Every dashboard must show source freshness before presenting commute risk guidance.

- Live data is shown as `Live` only when a current fetch succeeds and the data is less than 10 minutes old.
- Data from 10 to 30 minutes old is shown as `Stale` with a visible Amber warning and last-updated details.
- Data older than 30 minutes is shown as `Expired` and cannot be used for commute risk decisions.
- Failed or missing live sources are shown as `Unavailable` with a Red warning.
- Static development data is shown only in `Demo mode`, and demo mode is disabled by default.
- If no reliable source exists, the dashboard shows `Live advisory unavailable` instead of normal commute guidance.
- Every source health row includes source status, data age, last successful update, expiry, source URL status, and advisory status.

The production-safe defaults are defined in `assets/js/config.js`:

```js
USE_DEMO_DATA=false
ALLOW_STALE_FALLBACK=false
ENABLE_AI_SUMMARY=false
ENABLE_FIRESTORE_CACHE=false
FIREBASE_COST_SAFE_MODE=true
AI_MAX_TOKENS=2048
AI_TIMEOUT_MS=8000
AI_MAX_RESPONSE_CHARS=12000
REQUIRE_VALIDATED_SOURCES=true
ALLOW_AI_TO_SET_RISK=false
```

Stale fallback data was removed from normal production advisory flow because commute safety data can become dangerous when users believe old rain, traffic, transport, or emergency information is current. Production should fail visibly instead of pretending data is live.

For local testing only, a development toggle appears on `localhost` so demo data can be enabled deliberately. Production deployments should keep `USE_DEMO_DATA=false` and `ALLOW_STALE_FALLBACK=false`. Any visible demo data must be labeled `DEMO DATA - NOT LIVE - DO NOT USE FOR TRAVEL DECISIONS`.

Global source health banners use:

- Green: `Live data active`
- Amber: `Some sources stale`
- Red: `Critical sources unavailable or expired`
- Gray: `Demo Mode - Not Live Data`

## Firebase / Firestore Cache

### Firestore CAP cache and cost safety

The normalized CAP pipeline uses exactly two fixed Firestore documents per city and overwrites those documents instead of creating per-refresh history:

```text
cap_latest/mumbai          source_health/mumbai
cap_latest/delhi           source_health/delhi
cap_latest/bengaluru       source_health/bengaluru
```

Each `cap_latest` document stores `city`, display-safe `alerts`, `highestRiskLevel`, `alertCount`, `fetchedAt`, `lastSuccessfulFetch`, `dataHash`, `sourceFreshness`, and `mode`. Alert arrays are native Firestore values, not opaque JSON strings. Canonical raw XML and parser objects are never stored.

Each `source_health` document stores refresh attempts, successful fetch and verification timestamps, per-source health, parser warnings, and failures. A failed refresh updates health without overwriting the last successful CAP payload. The backend hashes only alert ID, sent time, expiry, risk level, and source, then compares that value with the persisted `cap_latest/{city}.dataHash`. A matching hash skips the `cap_latest` write; `source_health/{city}` still records the attempt. The Firebase cost guard accounts for the comparison read and up to two fixed-document writes.

Required production-safe configuration:

```text
FIRESTORE_CACHE_ENABLED=true
FIRESTORE_COST_SAFE_MODE=true
MAX_CAP_HISTORY_HOURS=72
WRITE_ONLY_ON_CHANGE=true
```

- Public pages use one-shot reads only; no Firestore real-time listeners are permitted.
- Page loads never write to Firestore. Backend refresh processing owns cache writes.
- Only the fixed Mumbai, Delhi, and Bengaluru city documents are allowed; user-specific alert documents are rejected.
- Alerts older than `MAX_CAP_HISTORY_HOURS` are removed before city cache storage. No append-only CAP history collection is used.
- Unchanged alert identity/timing/risk/source data skips the `cap_latest` write.
- Firestore read or write failure returns a clear `cacheStatus: unavailable` / `Cache unavailable` result. The frontend must retain original timestamps and render stale or unavailable source state, never fabricated live data.

Firestore can be used as an optional backend cache for latest advisory data per city. It is disabled by default so the dashboard never depends on cached data unless Firebase is explicitly configured.

Cache module:

- `api/firestoreCache.js`

Cached city documents:

- `advisories/mumbai`
- `advisories/delhi`
- `advisories/bengaluru`

Each document stores:

- `cityId`
- `cityName`
- `updatedAt`
- `cacheStatus`
- `data`

Configuration is read from `ESC_CONFIG`:

```js
ENABLE_FIRESTORE_CACHE=false
FIREBASE_PROJECT_ID=""
FIREBASE_API_KEY=""
FIRESTORE_DATABASE_ID="(default)"
FIRESTORE_COLLECTION="advisories"
```

When enabled, `main.js` exposes read-only cache methods on `window.EmployeeSafeCommuteApi`:

- `getLatestAdvisory(city)`
- `getLatestAdvisoriesByCity()`

The browser does not write advisory data to Firestore. Cache writes are handled by the scheduled backend function. Firestore cache data must still pass the app freshness and source verification rules before it can influence safety guidance. Cached data should not be labeled live solely because it was read successfully from Firestore.

## Scheduled Source Checks

The backend scheduled refresh function lives at `api/scheduled-refresh.js`. On Vercel it is configured in `vercel.json` to run every 10 minutes at `/api/scheduled-refresh`.

The function reads the official source registry, checks configured official source URLs for Mumbai, Delhi, and Bengaluru, builds per-source health records, calculates a conservative local risk level, and writes the latest result to Firestore documents:

- `advisories/mumbai`
- `advisories/delhi`
- `advisories/bengaluru`

Required environment variables:

```js
FIREBASE_PROJECT_ID=""
FIREBASE_API_KEY=""
```

Optional environment variables:

```js
FIRESTORE_DATABASE_ID="(default)"
FIRESTORE_COLLECTION="advisories"
SOURCE_CHECK_TIMEOUT_MS=6000
CRON_SECRET=""
FIREBASE_COST_SAFE_MODE=true
FIREBASE_COST_EMERGENCY_OVERRIDE=false
FIREBASE_DAILY_READ_LIMIT=40000
FIREBASE_DAILY_WRITE_LIMIT=15000
FIREBASE_DAILY_REFRESH_LIMIT=144
FIREBASE_COST_THRESHOLD_RATIO=0.85
```

If `CRON_SECRET` is set, requests must send `Authorization: Bearer <CRON_SECRET>`. The scheduled job never treats a successful button click or job run as proof that official agencies have published fresh advisory content. The current implementation verifies source reachability and registry metadata, then labels unavailable sources visibly. Source reachability is not the same as semantic verification of a new IMD, traffic police, railway, metro, civic, or emergency alert.

The scheduled job is designed to fail visibly:

- Missing Firebase configuration returns an error instead of pretending data was written.
- Failed source checks are marked `unavailable`.
- If all critical sources fail, the stored advisory is marked `unavailable`.
- Green risk is only written when all configured critical sources respond.

## Request Manager

All backend network calls should use `utils/requestManager.js`. Browser network calls should use `assets/js/request-manager.js`. Raw `fetch()` calls are allowed only inside these request managers.

Request manager behavior:

- `fetchWithTimeout()` wraps `fetch` with `AbortController` timeout support.
- `runWithTimeout()` wraps provider operations such as geocoding, routing, and optional AI summaries with the same timeout and retry lifecycle.
- Non-critical requests retry once on timeout, network errors, rate limiting, or server errors.
- Critical requests, such as Firestore writes, do not retry automatically.
- Each result includes timeout status, HTTP status, error classification, duration in milliseconds, attempts, and retry status.
- Request outcomes are logged with duration metadata unless a caller explicitly passes `logger: null`.

The scheduled source checker, Firestore cache reads/writes, source registry loading, route planner providers, and optional AI summary provider calls use a request manager so failures are classified consistently and do not silently look like live data.

## Firebase Cost Guard

Backend Firebase operations must pass `utils/firebaseCostGuard.js` before writing. The guard estimates daily reads, writes, and backend refresh count, then blocks non-critical Firebase work when projected usage is near or over configured safe limits.

Fail-closed rules:

- If the safe limit is reached, scheduled advisory refresh stops before source checks or Firestore writes.
- Optional alert history writes must be skipped.
- Manual refresh writes are disabled; browser refresh only reads cached backend advisories.
- The frontend continues serving the last cached advisory.
- Old cached data must be shown as stale or unavailable based on freshness rules.
- The user-facing warning is: `Cost-safe mode active. Verify official sources before travel.`

Never exceed safe Firebase usage just to keep the dashboard looking live. Production should keep `FIREBASE_COST_SAFE_MODE=true` unless a human has explicitly approved higher usage and budget monitoring.

## Frontend Cache-Only Data Flow

The browser-facing dashboard reads advisory data from Firestore/cache only. User actions such as `Check for Updates` do not call AI, do not call Claude/Anthropic/OpenAI, and do not directly check IMD, traffic, transport, civic, railway, metro, or emergency sources from the browser.

Frontend cache modules:

- `assets/js/firestore-cache-client.js`
- `api/firestoreCache.js`

The frontend displays:

- Last refresh attempt
- Last successful backend update
- Data age
- Source health
- Source verification
- Emergency status

If Firestore cache is disabled, missing, stale, expired, or unavailable, the UI shows a visible unavailable/stale state and tells employees to verify official sources before travel. The scheduled backend job is responsible for source checks and cache writes; the frontend only reads the latest cached backend result.

## AI JSON Dependency Audit

The active production app does not call Claude, Anthropic, or any external LLM API. It also does not require one generated JSON response to render the dashboard.

Audit findings:

- No active `callClaude`, Anthropic API, `raw.replace`, or frontend AI API call remains in `index.html`, `cities/`, or `assets/`. Optional generated summaries use a guarded section-level parser only after response size, completeness, and schema checks pass.
- Mumbai and Bengaluru previously had one large built-in dashboard object that controlled many sections. That object is now treated only as gated local demo data.
- Shared `assets/js/dashboard-domains.js` defines independent internal contracts for `weather`, `traffic`, `transport`, `waterlogging`, `emergency`, `sourceHealth`, `commuteRisk`, and `advisory`.
- Mumbai and Bengaluru render a visible domain status panel and section-level error states. If one domain is unavailable, other sections can still render independently with their own status.
- Core advisory behavior is rule-based and blocked when source freshness is demo, expired, unavailable, or stale while `ALLOW_STALE_FALLBACK=false`.

## Modular Source Pipeline

The advisory flow is:

```text
Official sources / configured feeds
-> source adapters
-> schema validation
-> freshness check
-> source health layer
-> rule-based risk engine
-> dashboard renderer
-> optional AI summary
```

Pipeline modules:

- `assets/data/source-registry.json`
- `assets/js/source-registry.js`
- `assets/js/adapters/weather-adapter.js`
- `assets/js/adapters/traffic-adapter.js`
- `assets/js/adapters/transport-adapter.js`
- `assets/js/adapters/waterlogging-adapter.js`
- `assets/js/adapters/emergency-adapter.js`
- `assets/js/risk-engine.js`
- `assets/js/dashboard-renderer.js`
- `assets/js/optional-ai-summary.js`

AI does not generate core dashboard JSON and cannot set Red / Amber / Green risk. `ENABLE_AI_SUMMARY=false` and `ALLOW_AI_TO_SET_RISK=false` keep AI summary optional and disabled by default.

## Production Journey Planning Architecture

Journey planning uses a provider-driven pipeline and fails closed when geocoding or routing providers are not configured:

```text
User route input
-> geocode origin/destination
-> routing/transit API calculates routes
-> alert engine checks affected areas
-> severity/confidence engine scores route
-> optional AI summarizes verified result
```

Modules:

- `api/geocode.js`: validates origin/destination and calls a configured geocoding provider.
- `api/routing.js`: calls a configured routing/transit provider and normalizes route options.
- `utils/alertOverlay.js`: overlays normalized alerts onto route areas, waypoints, and steps.
- `utils/routeRisk.js`: scores each route with the local severity/confidence model.
- `utils/journeySummary.js`: creates a rule-based journey summary; optional AI can only summarize the verified result.
- `api/checkJourney.js`: orchestrates the full pipeline through `planJourney()`.

The app must not invent geocodes, route geometry, transit times, or live safety status. Without configured production providers, journey planning returns `unavailable` and tells the employee to verify official sources before travel.

Each route option includes:

- `duration`, `distance`, and `mode`
- `affectedAlerts`
- `blockedSegments`
- `floodRisk`
- `transportDisruption`
- `severityScore`: `0` to `4`
- `confidence`: `confirmed`, `likely`, `historical`, or `fallback`
- `sourceHealth`

Route risk rules:

- Confirmed alerts affect route risk strongly and can mark route segments blocked.
- Historical alerts warn employees but do not block the route by themselves.
- Fallback data cannot validate a route as safe.
- Expired or unavailable source data cannot mark a route Green/Safe.

Journey planner safety UI must show:

- `Validated by routing provider`
- Provider name
- Last checked time
- Route risk score
- Affected alerts
- Source freshness
- AI summary label: `AI summary of validated route` when optional AI successfully summarizes an already validated route

If routing fails, AI fails, source data is stale, or no routing provider is configured, the UI must remain explicit and fail safe. When AI is disabled, the route still renders with a rule-based summary labeled as AI disabled.

## Official Source Registry

Official source identity is handled by `assets/data/source-registry.json`, not by AI. A source can be displayed as official only when it matches an entry in the registry.

Registry entries include `sourceId`, `sourceName`, `city`, `category`, `officialUrl`, optional `socialHandle`, `sourceType`, `priority`, and `verificationRequired`.

Covered source groups include:

- Weather: IMD / Mausam
- Mumbai: Mumbai Traffic Police, BMC / MCGM, Central Railway, Western Railway, Mumbai Metro, Monorail / MMRDA, Navi Mumbai Police, NMMC
- Delhi: Delhi Traffic Police, DMRC, DDMA, IMD
- Bengaluru: Bengaluru Traffic Police, BBMP, Namma Metro, IMD

AI output must never create a new official source, mark a source as verified, or claim that official sources were checked. Optional AI summaries may only summarize already-rendered source status and must not change registry status, source freshness, or risk.

## Source Verification Metadata

`assets/js/source-verification.js` converts source results into traceable alert metadata. Each alert-like source record includes:

- `alertId`, `city`, `category`, `title`, `message`, `severity`
- `sourceId`, `sourceName`, `sourceUrl`, `sourceType`
- `fetchedAt`, `verifiedAt`, `expiresAt`
- `verificationStatus`: `verified`, `unverified`, `stale`, `expired`, or `unavailable`
- `evidenceText`, `confidenceLevel`, `isOfficialSource`

Only registry-backed sources with a successful current fetch/check can be `verified`. Missing metadata becomes `unverified`. Stale or expired timestamps downgrade the verification status. Expired, unavailable, demo, or unverified critical sources block normal Green/Safe commute status. AI-generated summaries inherit source metadata from verified source data and cannot create verification status.

Each city dashboard includes a visible `Source Verification` panel showing source name, last verified time, expiry, verification status, confidence, official-source status, and a link to the registered source when available.

## Normalized Alert Model

All alert-like data from weather, traffic, transport, social, ticker, waterlogging, safety, route, and optional AI sections must pass through one normalizer before storage or rendering.

Shared normalizers:

- Browser rendering: `assets/js/normalized-alerts.js`
- Backend/storage utilities: `utils/normalizeAlert.js`

Before backend cache writes, `api/scheduled-refresh.js` calls `normalizeAlertCollections()` so alert arrays are stored with the same schema that the browser expects. The browser uses the matching `window.NormalizedAlerts.normalizeAlertCollections()` / `sectionsFromDashboardData()` flow before rendering.

Normalized alert shape:

```js
{
  id,
  city,
  locationName,
  normalizedLocation,
  eventType,
  severity,
  sourceId,
  sourceName,
  sourceUrl,
  sourceType,
  message,
  publishedAt,
  verifiedAt,
  lastSeenAt,
  floodClassification,
  timeWindow,
  dedupeKey,
  severityScore,
  severityLabel,
  severityReason,
  recommendedAction,
  confidence,
  confidenceReason,
  evidenceType,
  sourceCount,
  isOfficialSource,
  sourceConfidence,
  computedAt,
  expiresAt
}
```

Severity scores are deterministic and use only `0`, `1`, `2`, `3`, or `4`:

- `0` Informational
- `1` Low
- `2` Moderate
- `3` High
- `4` Critical

The severity model computes a reason, a recommended employee action, source confidence, computation time, and expiry time for every alert. Rendering and section priority use these computed fields rather than raw source wording.

Raw source alerts should not be rendered directly. Legacy demo dashboard arrays are converted into normalized alerts first, then rendered from normalized `message`, `severity`, `eventType`, and source metadata fields.

Flood-risk wording is classified explicitly:

- `confirmed live flooding`: active flooding/waterlogging is reported by verified or official source metadata.
- `likely risk from rain/source signals`: rain, warning, forecast, source-signal, or risk wording indicates flooding may occur, but live flooding is not confirmed.
- `historical flood-prone location`: the alert is based on recurring hotspot or historical pattern data.
- `fallback/demo estimate`: the alert comes from demo, fallback, raw, or incomplete evidence and must not be treated as live flooding.

This prevents a generic phrase like `flood risk` from being displayed as confirmed live flooding unless the source metadata supports that conclusion.

## CAP Alert Pipeline

The production CAP path now uses a Fourth Normal Form style canonical store. Independent CAP info blocks, areas, geometry, geocodes, parameters, and resources are separate keyed relations. The browser receives a separate plain-text `displayModel`, not the canonical parser object. See [CAP 4NF Architecture](docs/CAP-4NF-ARCHITECTURE.md) for the implementation order, schemas, file skeletons, failure rules, and data-flow diagram.

CAP-style source alerts use a dedicated pipeline before they can influence commute guidance:

CAP alerts are normalized into one consistent app format before display.

```text
CAP/RSS parse
-> normalizeCapAlerts()
-> validate required fields and expiry
-> score risk
-> dedupe alerts
-> store clean alerts in cache / optional Firestore
-> read through alerts and source-health APIs
-> render display-safe frontend fields
```

CAP modules:

- `models/capAlert.js`: exact null-default normalized CAP alert contract.
- `utils/parseSachetFeed.js`: uses `fast-xml-parser` to detect direct CAP XML, RSS, Atom, or unknown XML and safely extracts feed items.
- `utils/normalizeCapAlert.js`: converts parsed RSS/CAP items into the normalized CAP alert contract.
- `utils/capValidator.js`: validates required CAP fields and classifies freshness as `live`, `stale`, `expired`, or `unavailable`.
- `utils/capDedupe.js`: merges matching CAP alerts by normalized location, event type, and time window while preserving supporting sources.
- `utils/scoreCapAlert.js`: maps CAP severity, urgency, certainty, status, and message type to `0 normal`, `1 caution`, `2 delay`, `3 avoid`, or `4 emergency`.
- `utils/renderCapAlert.js`: renders escaped CAP alert HTML with validated source links only.

Expired or unavailable CAP alerts must not be treated as confirmed live guidance. CAP renderer output is escaped, source URLs are restricted to `http:` and `https:`, and raw CAP text is never inserted as trusted HTML.

Run `node tests/cap-alert-pipeline.test.js` to verify CAP normalization, freshness, dedupe, risk scoring, and safe rendering behavior.

## Legacy CAP Alert Compatibility Model

`models/capAlert.js` documents the earlier flat compatibility model. New CAP ingestion must use `models/cap4f.js`; the flat shape must not be used as canonical storage. City-specific non-CAP inputs still use the shared normalized alert contract instead of being rendered as raw source text.

Legacy compatibility fields:

```js
{
  id,
  source,
  sourceName,
  sender,
  sentAt,
  effectiveAt,
  expiresAt,
  status,
  messageType,
  scope,
  category,
  event,
  urgency,
  severity,
  certainty,
  headline,
  description,
  instruction,
  areaDescription,
  polygon,
  circle,
  geocode,
  sourceUrl,
  rawXmlHash,
  rawSourceId,
  official,
  city,
  riskScore,
  confidence,
  verificationStatus,
  normalizedAt,
  displayHeadline,
  displayDescription,
  displayInstruction,
  displayAreaDescription
}
```

`createCapAlert()` remains for compatibility tests and older noncanonical consumers. `normalizeCapAlert()` now returns a 4NF bundle with strict relation rows, registry provenance, verification metadata, and a separate display read model.

CAP `info` fields are normalized from `event`, `urgency`, `severity`, `certainty`, `headline`, `description`, `instruction`, `effective`, `onset`, `expires`, and `area`. Multiple CAP `info` blocks are expanded into separate normalized alerts so weather, flooding, emergency, and transport impacts can be scored independently.

Normalizer exports:

- `normalizeCapAlert(raw, sourceConfig)` returns the first normalized alert, or the empty strict model when no alert can be produced.
- `normalizeCapAlerts(rawAlert, sourceConfig)` always returns an array. If `rawAlert.info` is an array, it returns one normalized alert per `info` block while preserving shared core CAP and source metadata.

Safety rules:

- Missing sender/source metadata makes the CAP alert invalid or unverified.
- Expired CAP alerts are not live guidance and cannot mark a commute safe.
- Stale CAP alerts must show stale source status.
- `Extreme` or emergency CAP severity maps to `4 - Critical`.
- Duplicate CAP alerts are merged by normalized location, event type, and time window.
- Test, draft, demo, fallback, or non-`Actual` CAP alerts are treated as fallback and cannot create active live risk.

## Production CAP Source Layer

Production CAP sources are declared in `data/capSources.js` and resolved through `utils/sourceRegistry.js`. Source health is calculated by `utils/sourceHealth.js`.

Current CAP source policy:

- SACHET is the first and only configured official CAP source.
- Source ID: `sachet-india`.
- Feed type: `rss-cap`.
- Feed URL: `https://sachet.ndma.gov.in/CapFeed`.
- No extra official source URLs are configured or implied.
- `getFetchableCapSources()` returns only enabled, official registry sources with a configured URL.
- `CITY_SOURCE_MAP` decides which registered sources each city can load.
- Mumbai, Delhi, and Bengaluru each load only `sachet-india`.
- AI output, prompts, generated summaries, and runtime dashboard data cannot add, remove, or modify source lists.

This keeps the CAP foundation narrow and auditable. The dashboard must continue to display source freshness and tell employees to verify official sources before travel.

## CAP Source Configuration

SACHET is the national CAP/disaster alert source for India and is registered as the shared source for Mumbai, Delhi, and Bengaluru.

Configuration rules:

- SACHET can be shared across all city dashboards as the national CAP/disaster alert source.
- No city-specific CAP sources are configured yet.
- Only sources registered in `data/capSources.js` and resolved through `utils/sourceRegistry.js` can be marked official.
- AI summaries cannot verify sources, add sources, modify source lists, or mark any source as official.
- A source must have `enabled=true`, `official=true`, and a configured `url` before it can be returned by `getFetchableCapSources()`.

Manual CAP source configuration tests:

- Missing source: call `assertFetchableCapSource("unknown-source")`; it should return `ok=false`, `status="unavailable"`, and must not fetch anything.
- Invalid URL: a registry source without a usable `url` must not appear in `getFetchableCapSources()` and must not be labeled live.
- City source lookup: Mumbai, Delhi, and Bengaluru should each resolve exactly `sachet-india` from `CITY_SOURCE_MAP`.

## Backend CAP Fetch Endpoint

CAP feed fetching is backend-only. The browser must not fetch SACHET, IMD, NDMA, municipal, traffic, rail, metro, or external CAP URLs directly.

Approved flow:

```text
Check for Updates
-> /api/cap/fetch?city=mumbai
-> backend fetches SACHET
-> parse RSS / Atom / CAP
-> normalize / validate / score / dedupe
-> warm cache and fixed Firestore cap_latest/source_health city documents
-> /api/cap/alerts?city=mumbai
-> /api/source-health?city=mumbai
-> dashboard renders clean alerts and health
```

Endpoint:

- `GET /api/cap/fetch?city=mumbai`
- `GET /api/cap/fetch?city=delhi`
- `GET /api/cap/fetch?city=bengaluru`
- `GET /api/cap/alerts?city=mumbai|delhi|bengaluru`
- `GET /api/source-health?city=mumbai|delhi|bengaluru`

Backend rules:

- Unknown city values are rejected with a clear error.
- External CAP requests use `utils/requestManager.js` for timeout, retry classification, and duration logging.
- SACHET requests use `AbortController` through the request manager with a bounded 10-15 second timeout; the default is 12 seconds.
- Only sources returned by `getFetchableCapSources({ city })` can be fetched.
- Missing, disabled, non-official, or unregistered URLs are not fetched.
- Direct CAP XML, RSS, and Atom feeds are supported. Unknown XML is rejected visibly.
- DTD and entity declarations are rejected, response size is bounded, unsafe HTML is stripped from alert text, and links are restricted to HTTP(S).
- The response contains normalized, validated, risk-scored, deduped JSON only; raw CAP XML and raw HTML are never returned.
- If all CAP sources fail or time out, the endpoint returns a clear failed/unavailable state instead of stale live guidance.
- Successful results are stored in a warm in-memory cache. When Firebase environment variables are configured, clean display alerts overwrite `cap_latest/{city}` and source lifecycle metadata overwrites `source_health/{city}`. No per-refresh CAP history document is created.
- Failed refresh attempts preserve the last successful clean alerts while updating the visible error and source-health state.

CAP alerts API behavior:

- `/api/cap/alerts` returns the latest cached normalized alerts for one approved city.
- Active alerts must be verified, `Actual`, not cancelled, and have a future `expiresAt`.
- When no active alerts exist, the response and UI show: `No active official CAP alerts found for this city.`

Source-health API behavior:

- `fresh`: last successful fetch is under 10 minutes old.
- `stale`: data is 10-30 minutes old.
- `expired`: data is older than 30 minutes.
- `unavailable`: no successful cache record exists.
- `parser-warning`: parsed data exists, but the SACHET parser returned a warning that must remain visible.

Emergency banner rule:

The emergency banner is reset before each CAP result. It is shown only when an active cached alert has `riskScore === 4`, `verificationStatus === "verified"`, and a valid future `expiresAt`. Expired, stale, unverified, or lower-risk alerts cannot keep the emergency banner visible.

Manual endpoint tests:

- Missing/unknown city: `/api/cap/fetch?city=pune` should return an invalid-city response.
- Registry source: `/api/cap/fetch?city=mumbai` may fetch only `sachet-india` from the configured SACHET URL.
- Timeout: simulate an enabled source whose fetch never resolves; endpoint should return a timeout/failed source health result.
- City mapping: Mumbai, Delhi, and Bengaluru requests all resolve only the shared `sachet-india` source.
- Successful refresh: call `/api/cap/fetch?city=mumbai`, then verify `/api/cap/alerts?city=mumbai` and `/api/source-health?city=mumbai` return clean JSON with matching timestamps.
- No active alerts: use an empty or expired feed result and confirm the exact no-active-alert message appears.
- Stale cache: test a cache timestamp 10-30 minutes old and confirm source health is `stale`.
- Expired cache: test a cache timestamp older than 30 minutes and confirm source health is `expired`.
- Parser warning: provide an RSS item without usable CAP payload metadata and confirm `parser-warning` is visible.
- Emergency: provide a verified, unexpired risk-4 CAP alert and confirm the banner appears; then expire or remove it and confirm the banner resets.
- Fetch failure with prior cache: confirm old alerts remain available but error state and cache age remain visible; they must not be relabeled fresh.

## Alert Confidence Schema

Every rendered alert must include product-grade confidence metadata. Alerts that arrive without this metadata are normalized first and treated as `fallback`, never as confirmed live guidance.

Required confidence fields:

- `confidence`: one of `confirmed`, `likely`, `historical`, or `fallback`
- `confidenceReason`: human-readable explanation for the confidence level
- `evidenceType`: such as `official_verified_source`, `source_metadata`, `historical_pattern`, or `fallback_data`
- `sourceCount`: number of supporting sources
- `isOfficialSource`: `true` only for registry/metadata-backed official sources
- `verifiedAt`: when the source was verified, or blank when unavailable
- `expiresAt`: when the alert should stop influencing guidance
- `lastSeenAt`: when the alert/source was last observed

Confidence levels mean:

- `confirmed`: official source metadata and verification timestamp are present.
- `likely`: source metadata exists, but the alert is not fully confirmed as official/current.
- `historical`: derived from recurring hotspot or historical commute-pattern data.
- `fallback`: raw, demo, incomplete, or unverified data. It must be displayed with caution and cannot be treated as live official guidance.

The dashboard renderer displays confidence, evidence type, source count, official-source status, verification time, and last-seen time beside normalized alert cards. Raw alert strings or source records are never rendered directly as confirmed alerts.

## Alert Confidence Levels

The confidence system separates live official evidence from weaker signals:

- Official live alert -> `confirmed` when it has official source metadata, a source URL, and a verification timestamp.
- Multiple current reports -> `likely` when more than one current source/report supports the alert but it is not fully verified as official.
- Known flood hotspot only -> `historical` when the alert is based on recurring hotspot or historical flood-prone location data.
- Demo/static data -> `fallback` and must never be treated as live travel guidance.
- AI-only claim -> `likely` or `fallback`, never `confirmed`. AI text cannot verify official sources or promote itself to confirmed evidence.

## CAP Severity Mapping for Commute Risk

CAP commute risk is calculated locally from the normalized CAP `severity`, `urgency`, and `certainty` values. AI output, alert prose, and button-click timestamps cannot set or increase risk.

- Severity base weights: `Extreme = 4`, `Severe = 3`, `Moderate = 2`, `Minor = 1`. `Unknown` cannot assert a colored commute risk.
- Urgency adjustments: `Immediate = +1`, `Expected = 0`, `Future = -1`, `Past = -1`.
- Certainty adjustments: `Observed = 0`, `Likely = 0`, `Possible = -1`, `Unlikely = -2`.
- The final score is clamped to `0-4`: `0-1 Green`, `2 Amber`, `3-4 Red`.
- Missing or unsupported CAP scoring values produce `Unavailable`; values are never inferred.
- Expired, cancelled, non-`Actual`, city-mismatched, unofficial, or non-registry sources produce `Unavailable`.
- An AI-only alert cannot receive a risk score, even if generated content claims to be official.

Tested examples include Extreme + Immediate + Observed = Red, Severe + Expected + Likely = Red, Moderate = Amber, Minor = Green, and expired/unofficial/AI-only alerts = Unavailable. Run `node tests/cap-scoring.test.js` for the scoring matrix.

## Severity Scoring System

The app uses a deterministic `0` to `4` severity score for alert and advisory display. This score is calculated locally from normalized source fields such as `eventType`, `severity`, `message`, `sourceFreshness`, and `verificationStatus`. AI output is not allowed to set the score.

- `0 - Informational`: Source update only. No immediate commute action is required.
- `1 - Low`: Normal commute is possible. Employees should still verify official sources before travel.
- `2 - Moderate`: Caution state. Rain, stale source data, traffic delay, unverified/demo status, or moderate disruption may affect commute time.
- `3 - High`: Serious disruption. Flooding, closures, suspended services, expired/unavailable source data, or severe conditions require extra caution and route changes.
- `4 - Critical`: Emergency or avoid-travel state. Non-essential travel should be avoided and employees should follow official advisories.

Scenario mapping covered by tests:

- Normal commute -> `1 Low`
- Caution rain -> `2 Moderate`
- Delay due to traffic -> `2 Moderate`
- Avoid due to flooding -> `4 Critical`
- Emergency alert -> `4 Critical`
- Stale source data -> `2 Moderate`

Expired or unavailable critical source data is treated as at least `3 High`, because the dashboard must not show normal commute guidance when required source verification is missing.

Alert rendering uses `dedupedAlerts` only. The UI groups merged alerts into:

- `Critical Alerts`
- `Commute Warnings`
- `Source Updates`

If the same alert appears in weather, traffic, transport, ticker, social, or safety inputs, it is shown once in the highest-priority section. Supporting sources are listed underneath the merged alert.

Source verification thresholds are category-specific:

- Weather warnings: live under 10 minutes, stale from 10 to 30 minutes, expired after 30 minutes.
- Traffic alerts: live under 5 minutes, stale from 5 to 15 minutes, expired after 15 minutes.
- Rail and metro alerts: live under 10 minutes, stale from 10 to 30 minutes, expired after 30 minutes.
- Emergency alerts: live under 5 minutes, stale from 5 to 10 minutes, expired after 10 minutes.

Fail-safe advisory rules:

- If the critical weather source is unavailable, the dashboard must not show Green.
- If traffic and transport sources are stale, the dashboard shows Amber, or Red when the underlying severity is already Red.
- If an emergency source is unavailable during severe weather or emergency conditions, the dashboard shows Red.
- If all critical sources fail, the dashboard shows `Live advisory unavailable. Verify official sources before travel.`
- The `Verify Official Sources` button opens the registry-backed official source list for the city/source set.

## Safe Rendering

Dynamic dashboard text is rendered through `assets/js/safe-render.js`. The shared renderer prefers `textContent`, `createElement`, and `appendChild` over raw HTML insertion.

- AI summaries, advisory text, source health messages, route advisory output, and source link labels are rendered as plain text by default.
- External links are validated before rendering. Only `http:`, `https:`, `mailto:`, and `tel:` are allowed by the safe rendering utility; source-health links are limited further to `http:` and `https:`.
- `javascript:`, `data:`, `vbscript:`, malformed URLs, blocked tags, raw link markup, `style=`, and inline event-handler text are rejected.
- Rejected generated content shows `Advisory text unavailable due to safety validation.`

## Security Notes

AI output is always treated as untrusted data. Optional AI summaries may only return plain JSON string fields:

- `summaryText`
- `advisoryText`
- `sourceNote`
- `confidenceNote`

Raw HTML from AI is blocked. Generated output containing `<script>`, `<iframe>`, `onerror=`, `onclick=`, `javascript:`, `data:`, `style=`, form tags, suspicious links, fake buttons, or other unsafe markup is rejected before rendering. Dynamic content uses safe rendering utilities, source links are validated, and core safety advisories do not depend on trusted AI HTML.

A browser Content Security Policy is included on the static pages. The legacy imported city dashboards still contain inline scripts and inline button handlers, so `script-src 'unsafe-inline'` remains temporarily enabled for compatibility. The CSP still blocks object/embed/frame/form surfaces and restricts script, style, font, image, and connection sources. A future cleanup should move inline scripts and handlers into external files so `unsafe-inline` can be removed.

Optional generated summaries are section-level only. The app never asks an AI service to produce one large dashboard JSON object. If AI summaries are enabled in a protected future integration, each response must fit a small schema and character budget:

- `weatherSummary`
- `trafficSummary`
- `transportSummary`
- `emergencySummary`
- `sourceHealthSummary`
- `employeeAdvisorySummary`

Each generated section is validated before rendering. If one generated summary is missing, malformed, too long, or unavailable, that section shows its own warning while the rest of the dashboard continues to use validated source data and the local rule-based risk engine.

Token and response-size controls are intentionally conservative:

- `AI_MAX_TOKENS=2048` caps any future protected AI summary call.
- `AI_TIMEOUT_MS=8000` prevents the dashboard from waiting indefinitely.
- `AI_MAX_RESPONSE_CHARS=12000` rejects oversized raw responses before parsing.
- Section summaries are further bounded by `AI_SUMMARY_MAX_PROMPT_CHARS` and `AI_SUMMARY_MAX_RESPONSE_CHARS`.

Before parsing generated JSON, the app checks that the response is a complete JSON object. Truncated or incomplete output is not parsed. If AI summaries are enabled and a response is oversized, malformed, truncated, or timed out, the affected generated summary is marked unavailable and the dashboard continues rendering validated source health and local rule-based risk. This prevents token-limit failures from breaking or misleading the safety dashboard.

## Refresh Does Not Guarantee Fresh Data

### Homepage Source Health Placeholders

`Check for Updates` runs one ordered same-origin flow: CAP fetch, cached alert read, source-health read, then city-risk read. Completion updates city risk cards, active alert output, and homepage source-health placeholders together.

After portal-wide refresh, homepage reloads `/api/source-health?city=mumbai`, `/api/source-health?city=delhi`, and `/api/source-health?city=bengaluru`, then rebuilds aggregate health. Missing or failed city health remains unavailable and blocks Green/Safe for aggregate and affected city card.

Portal CAP refresh uses `refreshPortalCapSources()`. It sends three backend `POST` requests to `/api/cap/fetch`, counts only `verifiedAlertCount` values supplied by source health, tracks failed cities, and writes exact completion text into homepage result/lifecycle elements. Generic `alertCount` never becomes a verified-alert count.

- `data-last-refresh-attempt`: backend refresh-attempt time; never treated as successful data time.
- `data-last-success-for`: last successful CAP cache fetch or `Unavailable`.
- `data-last-verification-for`: last official source verification or `Unavailable`.
- `data-data-age-for`: verified cache age in minutes or `Unavailable`.
- `data-source-freshness-for`: fresh, stale, demo, or unavailable UI state.
- `data-source-health`: checked sources plus visible failed-source rows.
- `data-source-verification`: verification timestamp and Green/Safe gate.

Missing verification, missing successful fetch, expired/unavailable data, or any failed source blocks Green/Safe display. Parser warnings and stale verified data render Amber. Demo renders Gray. Manual checks: `docs/manual-homepage-source-health-tests.md`.

City risk badge lifecycle checks live in `docs/manual-city-risk-lifecycle-tests.md`. They cover no CAP data, verified green, amber alert, red emergency alert, expired alert, stale source health, and API failure.

The `Check for Updates` controls call the same-origin backend endpoint `/api/cap/fetch?city=currentCity` and use `assets/js/refresh-manager.js` to record the result without treating the click as proof of fresh official data.

For each source, the lifecycle record tracks:

- `refreshAttemptedAt`, `fetchStartedAt`, and `fetchCompletedAt`
- `lastSuccessfulFetchAt`, `lastVerifiedAt`, `sourcePublishedAt`, and `dataReceivedAt`
- `dataAgeMinutes`
- `status`: `fresh`, `unchanged`, `stale`, `expired`, `unavailable`, or `failed`
- `errorMessage`, `httpStatus`, and `responseHash`

A refresh attempt is only a same-origin request for validated backend CAP JSON. The browser does not fetch SACHET, IMD, NDMA, municipal, traffic, rail, metro, or external CAP URLs directly. It also does not run AI. If the backend returns the same source timestamp or matching content hash, the lifecycle status is `unchanged`. If newer verified backend CAP data is available, the status is `fresh`. If the CAP endpoint is unavailable, times out, or lacks verified source timing, the status is `failed` or `unavailable`.

The app never resets data age just because a button was clicked. Freshness and risk decisions use `lastVerifiedAt`, `sourcePublishedAt`, and `dataAgeMinutes`, not the refresh attempt time. The compact refresh lifecycle table shows whether the app checked a source, received data, saw newer data, and can safely use it.

After a refresh attempt, the top refresh result banner must show one of:

- Green: `Fresh verified backend advisory loaded`
- Amber: `Backend CAP data loaded, but some sources are stale or unchanged`
- Red: `CAP advisory unavailable or critical sources unavailable`
- Gray: `Demo mode — no live source verification`

If old, unchanged, stale, expired, unavailable, or failed data remains visible, the UI must keep this warning visible: `This information may be outdated. Verify official sources before travel.`

## Run Locally

For page-only static inspection, run:

```powershell
python -m http.server 8080
```

Then open:

```text
http://localhost:8080/
```

The CAP fetch/cache/health endpoints do not run under a basic static file server. To test `Check for Updates` end to end, use a serverless-compatible local runtime:

```powershell
vercel dev
```

Then use the local URL printed by Vercel and test `/api/cap/fetch`, `/api/cap/alerts`, and `/api/source-health` from that origin.

Confirm these routes:

- `http://localhost:8080/`
- `http://localhost:8080/cities/mumbai.html`
- `http://localhost:8080/cities/delhi.html`
- `http://localhost:8080/cities/bengaluru.html`

## Deploy

### Vercel

Deploy from the project root:

```powershell
npx vercel --prod
```

For Windows PowerShell environments where script execution blocks `npx`, use:

```powershell
npx.cmd vercel --prod
```

No build step is required.

### GitHub + Vercel

1. Create a GitHub repository.
2. Push this project to the repository.
3. In Vercel, import the GitHub repository as a static site.
4. Keep the project root as the root directory.
5. Leave build command and output directory blank unless Vercel asks for a framework preset.

## Important Operating Note

Verify official sources before travel during severe weather or emergency conditions. Safety advisories require visible source freshness, confidence, and last successful update details.

## Testing Data States

Use the browser UI and the shared source health module to verify:

- Severity scoring: run `node tests/severity-model.test.js` to check normal commute, caution rain, traffic delay, flooding avoid-travel, emergency alert, and stale source data behavior.
- Live data success: pass all critical sources with `fetchedAt` under 10 minutes, `lastSuccessfulFetch`, and `sourceUrl`; the global banner must be green and say `Live data active`.
- Stale cached data: pass critical sources from 10-30 minutes ago; the global banner must be Amber, show `STALE DATA`, include timestamps, and hide normal advisory guidance when `ALLOW_STALE_FALLBACK=false`.
- Expired data: pass critical sources older than 30 minutes; the global banner must be Red and normal commute guidance must be hidden.
- Unavailable data: omit live source data or return a failed fetch with no recent cache; the global banner must be Red and say `Critical sources unavailable or expired`.
- Demo mode: enable the local demo toggle on `localhost`; the global banner must be Gray and say `Demo Mode - Not Live Data`.
- Production mode with no API/data source: keep `USE_DEMO_DATA=false` and `ALLOW_STALE_FALLBACK=false`; the dashboard must show `Live advisory unavailable. Please verify official sources before travel.`
- Valid source data: each adapter returns a source object with `sourceName`, `sourceType`, `city`, `status`, `sourceUrl`, and timestamps; the renderer validates it before source health/risk.
- One source unavailable: force one adapter to return `unavailable`; other adapter sections should still classify and render independently.
- Malformed AI response: AI summary is disabled by default; malformed optional summary must not affect source health or risk.
- Missing AI response: dashboard source data and rule-based risk still render because AI is outside the core pipeline.
- Partial data success: weather can fail while traffic, transport, emergency, and waterlogging still report their own status.
- Invalid timestamps: source freshness becomes `unavailable`; normal advisory guidance remains blocked.
- Malicious AI output: test `<script>alert("xss")</script>`, `<img src=x onerror=alert("xss")>`, `<a href="javascript:alert('xss')">Official IMD Alert</a>`, and `<button onclick="alert('fake')">Approve Travel</button>`; each must be rejected with `Advisory text unavailable due to safety validation.`
- All sources verified: create registry-backed weather, traffic, transport, civic, emergency, and advisory sources with current timestamps; source verification should show `Live / Verified` and Green is allowed only when local risk is Green.
- IMD unavailable: mark weather unavailable; Green must be blocked.
- MTP unavailable: mark Mumbai traffic unavailable; source panel must show unavailable/unverified and normal guidance must not hide the warning.
- Railway source stale: set Central Railway or Western Railway source to 10-30 minutes old; source panel must show stale and commute risk must be at least Amber.
- Metro source expired: set metro/transport source older than 30 minutes; normal advisory display must be blocked.
- AI summary present but source verification missing: enable optional AI summary while source metadata is missing; AI summary may render as generated text, but risk and source verification must remain unavailable/unverified.
- Refresh produces unchanged data: click `Check for Updates` after an identical source result; the result should say no newer data was found and the lifecycle table should mark that source `unchanged`.
- Refresh fails: force a source adapter to return `unavailable`; the lifecycle table should mark it `failed` or `unavailable`, and the app must not reset data age or show Green because the button was clicked.
- New verified source data: return registry-backed data with a newer `sourcePublishedAt`; the lifecycle table should show `fresh`, and Green is still allowed only if every critical source is verified and the local risk engine returns Green.
- Successful refresh with new data: verify the top banner is Green and the updated source chip says `Fresh`.
- Successful refresh with unchanged data: verify the top banner is Amber and the source chip says `Checked, no new update`.
- Failed refresh: verify the top banner is Red, old data is not presented as normal, and the persistent outdated-information warning remains visible.
- Stale source after refresh: verify the source chip says `Stale`, the top banner is Amber, and Green is blocked when critical source freshness is not acceptable.
- Expired source after refresh: verify the source chip says `Expired`, the top banner is Red, and normal Green advisory display is blocked.
- Partial refresh where only some sources update: verify fresh sources show `Fresh`, unchanged/stale/unavailable sources keep their own chips, and the banner reflects the worst critical status.

## Timeout Manual Tests

Run the timeout checklist in `docs/manual-timeout-tests.md` before production deployment or after changing request, source, AI summary, journey planner, cache, or splash/loading behavior.

Required timeout scenarios:

- API success: splash closes, verified fresh source data is shown, and live status appears only for current data.
- API timeout: splash closes, the dashboard shows unavailable/timeout warning, and stale data is not labeled live.
- API failure: splash closes, source errors are visible, and old data keeps its original timestamp.
- Partial source timeout: successful sections still render, timed-out sections show their own warning, and global risk reflects the worst critical source state.
- AI timeout: core dashboard still renders, generated summary is marked unavailable, and AI cannot set risk.
- Route planner timeout: route result shows unavailable/timeout, fallback data cannot validate the route, and expired data cannot mark the route safe.

## Emergency Banner Manual Checks

Use Mumbai dashboard test data because it contains the reusable emergency banner:

- No emergency: set `emergency` to `null`, `false`, or an empty object; the banner must be hidden, empty, and `aria-hidden="true"`.
- Active emergency: provide `id`, `message`, `severity`, `sourceName`, current `verifiedAt`, future `expiresAt`, and status `verified`, `fresh`, `live`, or `active`; the banner must show.
- Active emergency then no emergency: render once with an active emergency, then render again with `emergency: null`; the banner must hide and clear text.
- Expired emergency: provide a past `expiresAt`; the banner must remain hidden.
- Stale or unverified emergency: use status `stale` to show warning only; omit `verifiedAt` or required metadata to hide active emergency state.
- Refresh failure: force refresh/source failure after an active emergency; old emergency text must not remain visible as a live alert.

## Event Handling

Inline event handlers were removed. App actions now use event listeners.

The active dashboards keep HTML mostly presentational by using `data-action` and related attributes. Shared behavior lives in `assets/js/app-events.js`, which uses delegated click handling so buttons added by dashboard render functions still work after refresh.

Manual event checks:

- Refresh button works: click `Check for Updates` on the homepage and each city page; the refresh result banner and lifecycle table should update.
- Nav buttons scroll correctly: click Mumbai and Bengaluru section navigation buttons; the page should scroll to the matching section.
- Journey checker works: use the Mumbai or Bengaluru route form and click the route check button; the route guidance/error state should render.
- Emergency close button works: show a test active Mumbai emergency banner, click `DISMISS`, and confirm the banner hides with empty text and `aria-hidden="true"`.
