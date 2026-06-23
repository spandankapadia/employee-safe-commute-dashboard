(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SourceHealthClient = api;
}(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";

  const PORTAL_HEALTH_URL = "/api/source-health?city=Employee%20Safe%20Commute%20Portal";
  const PORTAL_CITIES = Object.freeze(["mumbai", "delhi", "bengaluru"]);
  const FRESHNESS = new Set(["fresh", "stale", "expired", "unavailable", "parser-warning"]);
  const MODES = new Set(["live", "stale", "unavailable", "demo"]);

  function timestamp(value) {
    return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
  }

  function sourceRows(value) {
    return Array.isArray(value) ? value.filter((source) => source && typeof source === "object").map((source) => ({
      sourceId: source.sourceId || null,
      sourceName: source.sourceName || null,
      city: source.city || null,
      status: source.status || "unavailable",
      lastCheckedAt: timestamp(source.lastCheckedAt),
      lastSuccessfulFetch: timestamp(source.lastSuccessfulFetch),
      lastVerifiedAt: timestamp(source.lastVerifiedAt),
      error: source.errorState || source.errorMessage || null
    })) : [];
  }

  function normalizeSourceHealth(input) {
    const response = input && typeof input === "object" ? input : {};
    const sources = sourceRows(response.sources);
    const checkedSources = Array.isArray(response.checkedSources)
      ? sourceRows(response.checkedSources)
      : sources.filter((source) => source.lastCheckedAt);
    const failedSources = Array.isArray(response.failedSources)
      ? sourceRows(response.failedSources)
      : sources.filter((source) => ["failed", "unavailable", "expired"].includes(source.status));
    const sourceFreshness = FRESHNESS.has(response.sourceFreshness)
      ? response.sourceFreshness
      : FRESHNESS.has(response.status) ? response.status : "unavailable";
    const mode = MODES.has(response.mode) ? response.mode : "unavailable";
    const age = Number(response.dataAgeMinutes ?? response.cacheAgeMinutes);
    const missingCore = !timestamp(response.lastRefreshAttempt || response.lastCheckedAt) ||
      !timestamp(response.lastSuccessfulFetch) || !timestamp(response.lastVerification || response.lastVerifiedAt);
    return {
      lastRefreshAttempt: timestamp(response.lastRefreshAttempt || response.lastCheckedAt),
      lastSuccessfulFetch: timestamp(response.lastSuccessfulFetch),
      lastVerification: timestamp(response.lastVerification || response.lastVerifiedAt),
      dataAgeMinutes: Number.isFinite(age) && age >= 0 ? age : null,
      sourceFreshness: missingCore ? "unavailable" : sourceFreshness,
      mode: missingCore ? "unavailable" : mode,
      checkedSources,
      failedSources,
      lastError: response.lastError || response.errorState || response.errorMessage || (missingCore ? "Source health data unavailable." : null)
    };
  }

  function uiStateFor(health) {
    const item = health || {};
    if (item.mode === "demo") {
      return { status: "demo", className: "escd-health-demo", label: "Demo mode", message: "Demo data only - not live." };
    }
    const verificationMissing = !timestamp(item.lastVerification);
    const failures = Array.isArray(item.failedSources) ? item.failedSources.length : 0;
    if (verificationMissing || failures || item.sourceFreshness === "expired" || item.sourceFreshness === "unavailable") {
      return {
        status: "unavailable", className: "escd-health-unavailable", label: "Source health unavailable",
        message: item.lastError || "Verification missing or source unavailable. Verify official sources before travel."
      };
    }
    if (item.sourceFreshness === "stale" || item.sourceFreshness === "parser-warning" || item.mode === "stale") {
      return {
        status: "stale", className: "escd-health-stale", label: "Some sources stale",
        message: "Verified cache exists, but source data may be outdated."
      };
    }
    if (item.sourceFreshness === "fresh" && item.mode === "live") {
      return {
        status: "fresh", className: "escd-health-fresh", label: "Fresh verified sources",
        message: "Official source cache verified and fresh."
      };
    }
    return {
      status: "unavailable", className: "escd-health-unavailable", label: "Source health unavailable",
      message: "Source health state is incomplete. Verify official sources before travel."
    };
  }

  async function fetchPortalSourceHealth(options = {}) {
    const manager = options.requestManager || root.RequestManager;
    if (!manager || typeof manager.fetchWithTimeout !== "function") {
      return normalizeSourceHealth({ errorMessage: "Source health request manager unavailable." });
    }
    const managed = await manager.fetchWithTimeout(PORTAL_HEALTH_URL, { method: "GET", cache: "no-store" }, {
      timeoutMs: Number(options.timeoutMs || 8000), critical: false, retry: false,
      requestName: "portal-source-health"
    });
    if (!managed.ok || !managed.response) {
      return normalizeSourceHealth({ errorMessage: "Source health cache unavailable." });
    }
    try {
      return normalizeSourceHealth(await managed.response.json());
    } catch (_error) {
      return normalizeSourceHealth({ errorMessage: "Source health response unavailable." });
    }
  }

  function withCity(health, city) {
    const item = Object.assign({}, health);
    item.checkedSources = (item.checkedSources || []).map((source) => Object.assign({}, source, { city: source.city || city }));
    item.failedSources = (item.failedSources || []).map((source) => Object.assign({}, source, { city: source.city || city }));
    return item;
  }

  function unavailableCity(city, message) {
    const health = normalizeSourceHealth({ errorMessage: message || "City source health unavailable." });
    health.failedSources = [{
      sourceId: `${city}-source-health`, sourceName: "City source health", city,
      status: "unavailable", lastCheckedAt: null, lastSuccessfulFetch: null,
      lastVerifiedAt: null, error: health.lastError
    }];
    return health;
  }

  async function fetchCitySourceHealth(city, options = {}) {
    const key = PORTAL_CITIES.includes(String(city || "").toLowerCase()) ? String(city).toLowerCase() : "";
    if (!key) return unavailableCity(String(city || "unknown"), "Unsupported city source-health request.");
    const manager = options.requestManager || root.RequestManager;
    if (!manager || typeof manager.fetchWithTimeout !== "function") return unavailableCity(key, "Source health request manager unavailable.");
    const managed = await manager.fetchWithTimeout(`/api/source-health?city=${encodeURIComponent(key)}`, { method: "GET", cache: "no-store" }, {
      timeoutMs: Number(options.timeoutMs || 8000), critical: false, retry: false,
      requestName: `city-source-health:${key}`
    });
    if (!managed.ok || !managed.response) return unavailableCity(key, "City source health unavailable.");
    try {
      const health = withCity(normalizeSourceHealth(await managed.response.json()), key);
      return health.mode === "unavailable" && !health.failedSources.length
        ? unavailableCity(key, health.lastError)
        : health;
    } catch (_error) {
      return unavailableCity(key, "City source health response unavailable.");
    }
  }

  function dateBoundary(values, newest) {
    const times = values.map((value) => Date.parse(value || "")).filter(Number.isFinite);
    if (times.length !== values.length || !times.length) return null;
    return new Date((newest ? Math.max : Math.min)(...times)).toISOString();
  }

  function aggregateCitySourceHealth(results) {
    const health = Array.isArray(results) ? results : [];
    const complete = health.length === PORTAL_CITIES.length && health.every((item) => {
      return item.lastSuccessfulFetch && item.lastVerification && item.mode !== "unavailable" && !item.failedSources.length;
    });
    const rank = { fresh: 0, "parser-warning": 1, stale: 2, expired: 3, unavailable: 4 };
    const worst = health.reduce((status, item) => {
      const next = item.sourceFreshness || "unavailable";
      return (rank[next] ?? 4) > (rank[status] ?? 4) ? next : status;
    }, "fresh");
    const checkedSources = health.flatMap((item) => item.checkedSources || []);
    const failedSources = health.flatMap((item) => item.failedSources || []);
    const ages = health.map((item) => item.dataAgeMinutes);
    const sourceFreshness = complete ? worst : "unavailable";
    return {
      lastRefreshAttempt: dateBoundary(health.map((item) => item.lastRefreshAttempt), true),
      lastSuccessfulFetch: complete ? dateBoundary(health.map((item) => item.lastSuccessfulFetch), false) : null,
      lastVerification: complete ? dateBoundary(health.map((item) => item.lastVerification), false) : null,
      dataAgeMinutes: complete && ages.every((age) => Number.isFinite(age)) ? Math.max(...ages) : null,
      sourceFreshness,
      mode: complete ? (sourceFreshness === "fresh" ? "live" : sourceFreshness === "stale" || sourceFreshness === "parser-warning" ? "stale" : "unavailable") : "unavailable",
      checkedSources,
      failedSources,
      lastError: failedSources.map((source) => source.error).filter(Boolean).join(" ") || (complete ? null : "One or more city source-health checks are unavailable.")
    };
  }

  async function fetchPortalCitySourceHealth(options = {}) {
    const results = await Promise.all(PORTAL_CITIES.map((city) => fetchCitySourceHealth(city, options)));
    return aggregateCitySourceHealth(results);
  }

  return {
    PORTAL_CITIES, PORTAL_HEALTH_URL, aggregateCitySourceHealth, fetchCitySourceHealth,
    fetchPortalCitySourceHealth, fetchPortalSourceHealth, normalizeSourceHealth, uiStateFor
  };
}));
