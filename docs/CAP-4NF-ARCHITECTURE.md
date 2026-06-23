# CAP 4NF Architecture

This document is the implementation plan and contract for the backend-only CAP pipeline. The current implementation follows it. "4NF" here means Fourth Normal Form: independent multivalued CAP facts are stored in separate relations and connected with stable keys. It does not mean that CAP itself defines a database normal form named 4F.

## Recommended File Structure

```text
data/
  capSources.js                 # enabled registry sources and CITY_SOURCE_MAP
models/
  cap4f.js                      # strict relation schemas and store builder
  capAlert.js                   # legacy flat contract; compatibility only
utils/
  parseSachetFeed.js            # XML format detection and safe extraction
  normalizeCapAlert.js          # parsed CAP -> relation bundles
  scoreCapAlert.js              # validation, verification, and 0-4 risk
  capDedupe.js                  # duplicate info-block removal
  capCache.js                   # memory/Firestore canonical cache
  sourceHealth.js               # cache freshness classification
  sourceRegistry.js             # city allowlist and official-source lookup
api/
  cap/fetch.js                  # backend fetch/parse/normalize/store endpoint
  cap/alerts.js                 # active display read model by city
  cap/city-risk.js              # conservative city CAP risk read model
  source-health.js              # refresh, verification, age, and failures
assets/js/
  shared.js                     # safe city-page CAP rendering
main.js                         # homepage risk badge controller
tests/
  cap-alert-pipeline.test.js
  cap-fetch-endpoint.test.js
  cap-cache-api.test.js
  cap-city-risk.test.js
```

## Canonical Relations

| Relation | Key | Purpose |
|---|---|---|
| `alertCore` | `alertId` | One CAP envelope: identifier, sender, sent, status, message type, scope. |
| `alertInfo` | `infoId` | One row per CAP `info` block, linked to `alertId`. |
| `alertAreas` | `areaId` | One row per area in an info block. |
| `alertGeometry` | `geometryId` | One row per polygon or circle, linked to its area. |
| `alertGeocodes` | `geocodeId` | One row per geocode pair, linked to its area. |
| `alertParameters` | `parameterId` | One row per parameter pair, linked to its info block. |
| `alertResources` | `resourceId` | One row per safe resource reference, linked to its info block. |
| `sourceMetadata` | `sourceKey` | Registry-derived source identity; CAP/AI cannot promote a source. |
| `verificationMetadata` | `verificationId` | Validation failures, city match, verification, confidence, and expiry. |
| `displayModel` | `displayId` | Plain-text browser read model; never the canonical source of truth. |

Technical keys are deterministic SHA-256 values derived from source identifiers and CAP keys. They are relationship keys, not fabricated alert evidence.

## Implementation Order

1. Register SACHET and city allowlists in `data/capSources.js`.
2. Parse XML server-side and reject DTDs, entities, oversized input, and malformed XML.
3. Resolve RSS/Atom alert links only on the configured SACHET HTTPS host.
4. Expand every CAP `info`, `area`, geocode, parameter, resource, and geometry into independent rows.
5. Validate required CAP fields, expiry, official source metadata, and explicit city match.
6. Score only valid, current, official, city-matched `Actual` alerts.
7. Dedupe by deterministic `infoId`, then build the canonical relation store.
8. Cache canonical relations and the separate display read model.
9. Expose active display rows, city risk, and source health through same-origin APIs.
10. Render with DOM creation and `textContent`; verify stale, expired, unavailable, malformed, mismatch, and empty states.

## File Skeletons

### `data/capSources.js`

```js
const CAP_SOURCES = [{ id, name, type, url, country, official, enabled }];
const CITY_SOURCE_MAP = { mumbai: [id], delhi: [id], bengaluru: [id] };
module.exports = { CAP_SOURCES, CITY_SOURCE_MAP };
```

### `models/cap4f.js`

```js
const ENTITY_FIELDS = { alertCore: [], alertInfo: [], alertAreas: [], alertGeometry: [],
  alertGeocodes: [], alertParameters: [], alertResources: [], sourceMetadata: [],
  verificationMetadata: [], displayModel: [] };
function createEntity(type, input) { /* strict fields; null defaults */ }
function createCap4fBundle(input) { /* one info block and its related rows */ }
function createCap4fStore(bundles) { /* deduplicated relation arrays */ }
```

### `utils/parseSachetFeed.js`

```js
function parseSachetFeed(xml) {
  // validate XML, detect CAP/RSS/Atom, extract embedded CAP and safe alert links
  return { format, items, warnings };
}
```

### `utils/normalizeCapAlert.js`

```js
function normalizeCapAlerts(raw, sourceConfig) {
  // always returns one 4NF bundle per CAP info block
  return bundles;
}
function normalizeCapAlert(raw, sourceConfig) { return normalizeCapAlerts(raw, sourceConfig)[0]; }
function toCap4fStore(bundles) { return canonicalRelations; }
```

### `utils/scoreCapAlert.js`

```js
function validationFor(bundle, nowMs) { /* required fields, expiry, city, official source */ }
function scoreCapAlert(bundle, options) {
  // Adds riskScore, riskLevel, riskReason, severityWeight, urgencyWeight,
  // certaintyWeight, and scoredAt to the display read model; missing CAP values fail closed.
}
function scoreCapAlerts(bundles, options) { return bundles.map(/* ... */); }
```

### `utils/capDedupe.js`

```js
function keyFor(bundle) { return bundle.alertInfo.infoId; }
function dedupeCapAlerts(bundles) { /* keep newest/highest-risk duplicate */ }
```

### `utils/capCache.js`

```js
function writeCapCache(city, result) { /* preserve canonical entities and display rows */ }
async function storeCapCache(city, result) { /* optional guarded Firestore write */ }
async function readCapCache(city) { /* memory first, optional Firestore */ }
```

### `utils/sourceHealth.js`

```js
function freshnessStatus(lastSuccess, now) { /* fresh <10, stale <=30, else expired */ }
function sourceHealthFromCache(record, now) { /* attempts, success, verification, age, failures */ }
```

### `utils/sourceRegistry.js`

```js
function canonicalCity(value) { /* accept only Mumbai, Delhi, Bengaluru aliases */ }
function getFetchableCapSources({ city }) { /* CITY_SOURCE_MAP + enabled + official + URL */ }
function isOfficialCapSource(source) { /* registry decision only; never CAP/AI supplied */ }
```

### `api/cap/fetch.js`

```js
async function runCapFetch(city) {
  // allowlisted source -> fetch -> parse -> linked CAP -> normalize -> validate
  // -> score -> dedupe -> relation store -> cache -> clean JSON
}
module.exports = handler;
```

### `api/cap/alerts.js`

```js
function isActiveCapAlert(row, now) { /* verified Actual, not Cancel, future expiry */ }
async function getCachedAlerts(city) { return { alerts, activeAlerts, cacheAgeMinutes, status }; }
```

### `api/cap/city-risk.js`

```js
function riskFrom(alerts, health) { /* fresh max score; stale amber; expired unavailable */ }
async function getCityRisk(city) { return { riskScore, riskLevel, sourceFreshness, timestamps }; }
```

### `api/source-health.js`

```js
async function getSourceHealth(city) {
  return { lastCheckedAt, lastSuccessfulFetch, lastVerifiedAt, cacheAgeMinutes, status, failures, sources };
}
```

### `main.js`

```js
async function readCityRisk(city) { /* same-origin request through RequestManager */ }
function renderCityRisk(city, model) { /* class changes + textContent only */ }
async function updateCityRisks() { /* Mumbai, Delhi, Bengaluru independently */ }
```

### `assets/js/shared.js`

```js
function renderCapAlertsElement(result) {
  // createElement + SafeRender/textContent for source, times, CAP codes, area, instruction
}
function updateCapEmergencyBanner(alerts) {
  // only risk 4 + verified + unexpired
}
```

### Tests

```js
// cap-alert-pipeline: CAP/RSS/Atom, unsafe markup, info expansion, child relations
// cap-fetch-endpoint: validation, dedupe, source allowlist, failure and clean JSON
// cap-cache-api: active/expired emergency and fresh/stale/expired cache
// cap-city-risk: unavailable, fresh empty feed, stale, and expired risk gates
```

## Why This Is Fourth Normal Form

CAP contains independent one-to-many facts: an alert has many info blocks; each info block can have many areas, parameters, and resources; each area can have many geocodes and geometries. Keeping all of these as arrays in one record creates independent multivalued dependencies and repeated combinations. The relation model stores each fact once under its own key, so adding a resource does not duplicate every area and adding a geocode does not duplicate every parameter.

`displayModel` is intentionally denormalized, but it is a disposable read model rather than canonical data. It contains only validated, display-safe scalar text. Verification and risk are computed from canonical relations, never from the read model.

## Failure Semantics

- Feed unavailable: cache remains, source check is failed, retained data is marked stale or expired.
- Malformed/unknown XML: no parsing fallback; a parser failure is visible.
- No active alerts: shown only as “No active official CAP alerts found” when the source cache is fresh.
- City mismatch or unresolved area: alert remains unverified and cannot affect city risk.
- Stale cache: city risk is at least Amber and the old timestamp remains visible.
- Expired cache: city risk is unavailable and normal guidance is blocked.
- Duplicate alert: deterministic `infoId` keeps one read row while canonical child rows stay unique.

## Data Flow

```text
Browser: Check for Updates
  -> GET /api/cap/fetch?city=mumbai
    -> CITY_SOURCE_MAP allowlist
    -> backend RequestManager -> SACHET RSS/CAP
    -> parseSachetFeed (CAP | RSS | Atom | embedded CAP | approved alert links)
    -> normalizeCapAlerts
       -> alertCore
       -> alertInfo
       -> alertAreas -> alertGeometry + alertGeocodes
       -> alertParameters
       -> alertResources
       -> sourceMetadata + verificationMetadata
    -> validate -> scoreCapAlert -> capDedupe -> createCap4fStore
    -> cache canonical relations + displayModel
  -> GET /api/cap/alerts?city=mumbai
  -> GET /api/cap/city-risk?city=mumbai
  -> GET /api/source-health?city=mumbai
  -> safe DOM rendering (plain text only)
```

Raw XML, parser objects, and raw HTML stop at the backend parser boundary. AI is not part of this pipeline.
