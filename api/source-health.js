const { readCapCache } = require("../utils/capCache");
const { canonicalCity } = require("../utils/sourceRegistry");
const { sourceHealthFromCache } = require("../utils/sourceHealth");

function queryCity(request) {
  if (request.query && request.query.city) return request.query.city;
  try { return new URL(request.url || "", "http://localhost").searchParams.get("city") || ""; } catch (_error) { return ""; }
}

function isPortalCity(city) {
  return /employee\s*safe\s*commute\s*(portal|dashboard)?/i.test(String(city || "").trim());
}

function modeForStatus(status) {
  if (status === "fresh") return "live";
  if (status === "stale" || status === "parser-warning") return "stale";
  return "unavailable";
}

async function getSourceHealth(city, options = {}) {
  const canonical = canonicalCity(city);
  if (!canonical) return { ok: false, status: "invalid-city", errorMessage: "Unknown city. Use mumbai, delhi, or bengaluru." };
  const record = await readCapCache(canonical, options);
  const health = sourceHealthFromCache(record, Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now());
  const checkedSources = (health.sources || []).filter((source) => source.lastCheckedAt);
  const failedSources = (health.sources || []).filter((source) => ["failed", "unavailable", "expired"].includes(source.status));
  return Object.assign({ ok: Boolean(record), city: canonical }, health, {
    lastRefreshAttempt: health.lastCheckedAt || null,
    lastVerification: health.lastVerifiedAt || null,
    dataAgeMinutes: health.cacheAgeMinutes,
    sourceFreshness: health.status,
    mode: modeForStatus(health.status),
    checkedSources,
    failedSources,
    lastError: health.errorState || null
  });
}

function oldestTimestamp(values) {
  const valid = values.map((value) => Date.parse(value || "")).filter(Number.isFinite);
  return valid.length === values.length && valid.length ? new Date(Math.min(...valid)).toISOString() : null;
}

function newestTimestamp(values) {
  const valid = values.map((value) => Date.parse(value || "")).filter(Number.isFinite);
  return valid.length ? new Date(Math.max(...valid)).toISOString() : null;
}

async function getPortalSourceHealth(options = {}) {
  const cities = ["mumbai", "delhi", "bengaluru"];
  const results = await Promise.all(cities.map((city) => getSourceHealth(city, options)));
  const rank = { fresh: 0, "parser-warning": 1, stale: 2, expired: 3, unavailable: 4 };
  const sourceFreshness = results.reduce((worst, result) => {
    const status = result.sourceFreshness || "unavailable";
    return (rank[status] ?? 4) > (rank[worst] ?? 4) ? status : worst;
  }, "fresh");
  const sources = results.flatMap((result) => (result.sources || []).map((source) => Object.assign({ city: result.city }, source)));
  const checkedSources = sources.filter((source) => source.lastCheckedAt);
  const failedSources = sources.filter((source) => ["failed", "unavailable", "expired"].includes(source.status));
  const ages = results.map((result) => result.dataAgeMinutes).filter((age) => Number.isFinite(age));
  const complete = results.every((result) => result.ok && result.lastSuccessfulFetch && result.lastVerification);
  return {
    ok: results.some((result) => result.ok),
    city: "Employee Safe Commute Portal",
    status: complete ? sourceFreshness : "unavailable",
    lastRefreshAttempt: newestTimestamp(results.map((result) => result.lastRefreshAttempt)),
    lastSuccessfulFetch: complete ? oldestTimestamp(results.map((result) => result.lastSuccessfulFetch)) : null,
    lastVerification: complete ? oldestTimestamp(results.map((result) => result.lastVerification)) : null,
    dataAgeMinutes: complete && ages.length === cities.length ? Math.max(...ages) : null,
    sourceFreshness: complete ? sourceFreshness : "unavailable",
    mode: complete ? modeForStatus(sourceFreshness) : "unavailable",
    checkedSources,
    failedSources,
    sources,
    lastError: results.map((result) => result.lastError).filter(Boolean).join(" ") || (complete ? null : "One or more city source-health caches are unavailable.")
  };
}

module.exports = async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "GET") return response.status(405).json({ ok: false, status: "method-not-allowed", errorMessage: "Method not allowed." });
  const city = queryCity(request);
  const result = isPortalCity(city) ? await getPortalSourceHealth() : await getSourceHealth(city);
  response.status(result.status === "invalid-city" ? 400 : result.ok ? 200 : 404).json(result);
};

module.exports.getSourceHealth = getSourceHealth;
module.exports.getPortalSourceHealth = getPortalSourceHealth;
module.exports.isPortalCity = isPortalCity;
