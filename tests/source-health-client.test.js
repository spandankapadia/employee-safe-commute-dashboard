const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  PORTAL_HEALTH_URL, aggregateCitySourceHealth, fetchPortalCitySourceHealth,
  fetchPortalSourceHealth, normalizeSourceHealth, uiStateFor
} = require("../utils/sourceHealthClient");
const { clearCapCache, writeCapCache } = require("../utils/capCache");
const { getPortalSourceHealth } = require("../api/source-health");

const completeResponse = {
  lastRefreshAttempt: "2026-06-22T10:00:00Z",
  lastSuccessfulFetch: "2026-06-22T09:59:00Z",
  lastVerification: "2026-06-22T09:59:00Z",
  dataAgeMinutes: 1,
  sourceFreshness: "fresh",
  mode: "live",
  sources: [{ sourceId: "sachet-india", sourceName: "SACHET", city: "mumbai", status: "fresh", lastCheckedAt: "2026-06-22T10:00:00Z", lastSuccessfulFetch: "2026-06-22T09:59:00Z", lastVerifiedAt: "2026-06-22T09:59:00Z" }]
};

const normalized = normalizeSourceHealth(completeResponse);
assert.deepEqual(Object.keys(normalized), [
  "lastRefreshAttempt", "lastSuccessfulFetch", "lastVerification", "dataAgeMinutes",
  "sourceFreshness", "mode", "checkedSources", "failedSources", "lastError"
], "client returns exact homepage status contract");
assert.equal(normalized.sourceFreshness, "fresh", "complete response can remain fresh");
assert.equal(normalized.mode, "live", "complete response can remain live");
assert.equal(uiStateFor(normalized).status, "fresh", "fresh verified response renders green state");

const missing = normalizeSourceHealth({ sourceFreshness: "fresh", mode: "live" });
assert.equal(missing.sourceFreshness, "unavailable", "missing timestamps cannot remain fresh");
assert.equal(missing.mode, "unavailable", "missing timestamps cannot remain live");
assert.match(missing.lastError, /unavailable/i, "missing fields expose error");
assert.equal(uiStateFor(missing).status, "unavailable", "missing verification blocks green state");

const stale = normalizeSourceHealth(Object.assign({}, completeResponse, { sourceFreshness: "stale", mode: "stale" }));
assert.equal(uiStateFor(stale).status, "stale", "stale verified response renders amber state");
const parserWarning = normalizeSourceHealth(Object.assign({}, completeResponse, { sourceFreshness: "parser-warning", mode: "stale" }));
assert.equal(uiStateFor(parserWarning).status, "stale", "parser warning renders amber state");
const expired = normalizeSourceHealth(Object.assign({}, completeResponse, { sourceFreshness: "expired", mode: "unavailable" }));
assert.equal(uiStateFor(expired).status, "unavailable", "expired response renders red state");
const demo = normalizeSourceHealth(Object.assign({}, completeResponse, { mode: "demo" }));
assert.equal(uiStateFor(demo).status, "demo", "demo response renders gray state");
const withFailure = normalizeSourceHealth(Object.assign({}, completeResponse, {
  failedSources: [{ sourceId: "failed-source", sourceName: "Failed source", status: "failed", errorMessage: "Timeout" }]
}));
assert.equal(uiStateFor(withFailure).status, "unavailable", "failed sources block green state");
const noSuccessfulFetch = normalizeSourceHealth(Object.assign({}, completeResponse, { lastSuccessfulFetch: null }));
assert.equal(uiStateFor(noSuccessfulFetch).status, "unavailable", "missing successful fetch renders unavailable");

const sharedFlow = fs.readFileSync(path.join(__dirname, "..", "assets/js/shared.js"), "utf8");
const homepage = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const mainFlow = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
const portalFlow = fs.readFileSync(path.join(__dirname, "..", "utils/portalCapRefresh.js"), "utf8");
assert.match(homepage, /data-city="Employee Safe Commute Portal"/, "homepage button retains portal-wide scope label");
assert.match(portalFlow, /\["mumbai", "delhi", "bengaluru"\]/, "portal-wide refresh fans out to three valid city keys");
assert.match(sharedFlow, /function isPortalWideCity\(city\)/, "portal handling uses explicit scope check");
assert.doesNotMatch(sharedFlow, /api\/cap\/fetch\?city=[^\n]*Employee Safe Commute Portal/i, "portal label is never sent to CAP fetch endpoint");
assert.match(mainFlow, /fetchPortalCitySourceHealth/, "portal refresh rebuilds homepage health from city endpoints");
assert.ok(
  mainFlow.indexOf("await updatePortalSourceHealth(portalWide);") < mainFlow.indexOf("await updateCityRisks();", mainFlow.indexOf("cap:updated")),
  "portal completion updates source health before city risk cards"
);
const fetchStep = sharedFlow.indexOf('managedJson("/api/cap/fetch?city="');
const alertsStep = sharedFlow.indexOf('managedJson("/api/cap/alerts?city="', fetchStep);
const healthStep = sharedFlow.indexOf('managedJson("/api/source-health?city="', alertsStep);
assert.ok(fetchStep >= 0 && alertsStep > fetchStep && healthStep > alertsStep, "Check for Updates keeps CAP fetch, alerts, source-health order");
assert.match(sharedFlow, /dispatchEvent\(new CustomEvent\("cap:updated"/, "refresh completion triggers homepage updates");

async function run() {
  let requestedUrl = null;
  const fetched = await fetchPortalSourceHealth({
    requestManager: {
      fetchWithTimeout: async (url) => {
        requestedUrl = url;
        return { ok: true, response: { json: async () => completeResponse } };
      }
    }
  });
  assert.equal(requestedUrl, PORTAL_HEALTH_URL, "client fetches portal source-health endpoint");
  assert.equal(fetched.mode, "live", "valid fetched response normalizes live");

  const cityUrls = [];
  const cityAggregate = await fetchPortalCitySourceHealth({
    requestManager: {
      fetchWithTimeout: async (url) => {
        cityUrls.push(url);
        if (url.endsWith("city=delhi")) return { ok: false, response: null };
        const city = url.endsWith("city=mumbai") ? "mumbai" : "bengaluru";
        return {
          ok: true,
          response: { json: async () => Object.assign({}, completeResponse, {
            sources: completeResponse.sources.map((source) => Object.assign({}, source, { city }))
          }) }
        };
      }
    }
  });
  assert.deepEqual(cityUrls, [
    "/api/source-health?city=mumbai",
    "/api/source-health?city=delhi",
    "/api/source-health?city=bengaluru"
  ], "portal refresh loads source health for each city");
  assert.equal(cityAggregate.mode, "unavailable", "one failed city keeps aggregate unavailable");
  assert.ok(cityAggregate.failedSources.some((source) => source.city === "delhi"), "failed city remains visible in aggregate");
  assert.equal(aggregateCitySourceHealth([normalized, normalized, normalized]).mode, "live", "all verified city health can produce live aggregate");

  clearCapCache();
  const nowMs = Date.parse("2026-06-22T10:00:00Z");
  for (const city of ["mumbai", "delhi", "bengaluru"]) {
    writeCapCache(city, {
      status: "success", checkedAt: "2026-06-22T09:59:00Z", alerts: [], errors: [],
      sourceHealth: [{ sourceId: "sachet-india", sourceName: "SACHET", status: "live", lastCheckedAt: "2026-06-22T09:59:00Z", lastSuccessfulFetch: "2026-06-22T09:59:00Z", lastVerifiedAt: "2026-06-22T09:59:00Z" }]
    }, nowMs);
  }
  const portal = await getPortalSourceHealth({ nowMs, memoryOnly: true });
  assert.equal(portal.mode, "live", "all three complete city caches produce live portal mode");
  assert.equal(portal.checkedSources.length, 3, "portal reports checked sources across cities");
  assert.equal(portal.failedSources.length, 0, "portal reports no failures when all city caches are complete");
}

run().then(() => console.log("Source health client tests passed")).catch((error) => {
  console.error(error);
  process.exit(1);
});
