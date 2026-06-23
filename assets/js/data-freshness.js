(function (global) {
  "use strict";

  var LIVE_LIMIT_MINUTES = 10;
  var EXPIRED_LIMIT_MINUTES = 30;
  var CRITICAL_TYPES = ["weather", "traffic", "transport", "waterlogging", "emergency", "advisory"];

  function getConfig() {
    return global.ESC_CONFIG || { USE_DEMO_DATA: false, ALLOW_STALE_FALLBACK: false, ENVIRONMENT: "production" };
  }

  function parseTime(value) {
    if (!value) return null;
    var time = Date.parse(value);
    return Number.isFinite(time) ? time : null;
  }

  function isoFromMs(value) {
    return value ? new Date(value).toISOString() : "";
  }

  function ageMinutes(source) {
    var time = parseTime(source.sourcePublishedAt || source.lastVerifiedAt || source.verifiedAt || source.lastSuccessfulFetch || source.fetchedAt);
    if (time === null) return Infinity;
    return Math.max(0, Math.round((Date.now() - time) / 60000));
  }

  function statusFromAge(source) {
    var verification = String(source.verificationStatus || "").toLowerCase();
    if (verification === "unverified") return "unavailable";
    if (verification === "unavailable") return "unavailable";
    if (verification === "expired") return "expired";
    if (verification === "stale") return "stale";
    if (verification === "verified") return "live";
    var status = String(source.status || "").toLowerCase();
    if (status === "demo") return "demo";
    if (status === "unavailable") return "unavailable";
    if (!source.sourceUrl) return "unavailable";
    if (source.errorMessage && !source.lastSuccessfulFetch) return "unavailable";

    var age = ageMinutes(source);
    if (!Number.isFinite(age)) return "unavailable";
    if (age < LIVE_LIMIT_MINUTES) return "live";
    if (age <= EXPIRED_LIMIT_MINUTES) return "stale";
    return "expired";
  }

  function confidenceFor(status) {
    if (status === "live") return "high";
    if (status === "stale") return "medium";
    if (status === "expired" || status === "unavailable") return "low";
    if (status === "demo") return "demo";
    return "low";
  }

  function formatAge(minutes) {
    if (!Number.isFinite(minutes)) return "No successful update";
    if (minutes < 1) return "Under 1 minute old";
    if (minutes === 1) return "1 minute old";
    return minutes + " minutes old";
  }

  function normalize(source) {
    var item = Object.assign({}, source || {});
    item.sourceName = item.sourceName || "Unnamed source";
    item.sourceType = item.sourceType || "advisory";
    item.city = item.city || "Unknown";
    item.data = Object.prototype.hasOwnProperty.call(item, "data") ? item.data : null;
    item.fetchedAt = item.fetchedAt || item.lastSuccessfulFetch || "";
    item.lastSuccessfulFetch = item.lastSuccessfulFetch || item.fetchedAt || "";
    item.lastVerifiedAt = item.lastVerifiedAt || item.verifiedAt || "";
    item.sourcePublishedAt = item.sourcePublishedAt || item.lastVerifiedAt || item.lastSuccessfulFetch || item.fetchedAt || "";
    item.dataReceivedAt = item.dataReceivedAt || item.fetchedAt || "";
    item.expiresAt = item.expiresAt || (parseTime(item.fetchedAt) ? isoFromMs(parseTime(item.fetchedAt) + EXPIRED_LIMIT_MINUTES * 60000) : "");
    item.sourceUrl = item.sourceUrl || "";
    item.errorMessage = item.errorMessage || "";
    item.status = statusFromAge(item);
    item.ageMinutes = ageMinutes(item);
    item.dataAge = formatAge(item.ageMinutes);
    item.confidenceLevel = item.confidenceLevel || confidenceFor(item.status);
    return item;
  }

  function assess(sources) {
    var normalized = (sources || []).map(normalize);
    var critical = normalized.filter(function (source) {
      return CRITICAL_TYPES.indexOf(source.sourceType) !== -1;
    });
    var hasLive = normalized.some(function (source) { return source.status === "live"; });
    var hasStale = normalized.some(function (source) { return source.status === "stale"; });
    var hasExpired = normalized.some(function (source) { return source.status === "expired"; });
    var hasUnavailable = normalized.some(function (source) { return source.status === "unavailable"; });
    var hasDemo = normalized.some(function (source) { return source.status === "demo"; });
    var criticalStale = critical.some(function (source) { return source.status === "stale"; });
    var criticalBlocked = critical.some(function (source) {
      return source.status === "expired" || source.status === "unavailable" || source.status === "demo";
    });
    var allCriticalLive = critical.length > 0 && critical.every(function (source) { return source.status === "live"; });
    var allowStaleFallback = getConfig().ALLOW_STALE_FALLBACK === true;
    var advisoryStatus = hasDemo ? "demo" : criticalBlocked ? "unavailable" : criticalStale ? "stale" : allCriticalLive ? "live" : "unavailable";
    var lastSuccessful = normalized
      .map(function (source) { return parseTime(source.lastSuccessfulFetch); })
      .filter(function (time) { return time !== null; })
      .sort(function (a, b) { return b - a; })[0];
    return {
      sources: normalized,
      criticalSources: critical,
      hasLive: hasLive,
      hasStale: hasStale,
      hasExpired: hasExpired,
      hasUnavailable: hasUnavailable,
      hasDemo: hasDemo,
      criticalStale: criticalStale,
      criticalBlocked: criticalBlocked,
      allCriticalLive: allCriticalLive,
      allowStaleFallback: allowStaleFallback,
      advisoryStatus: advisoryStatus,
      lastSuccessfulFetch: lastSuccessful ? new Date(lastSuccessful).toISOString() : "",
      lastSuccessfulUpdate: lastSuccessful ? new Date(lastSuccessful).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST" : "No successful live update",
      confidenceLevel: hasDemo ? "demo" : criticalBlocked ? "low" : criticalStale ? "medium" : allCriticalLive ? "high" : "low"
    };
  }

  global.DataFreshness = {
    LIVE_LIMIT_MINUTES: LIVE_LIMIT_MINUTES,
    EXPIRED_LIMIT_MINUTES: EXPIRED_LIMIT_MINUTES,
    CRITICAL_TYPES: CRITICAL_TYPES,
    getConfig: getConfig,
    normalize: normalize,
    assess: assess,
    ageMinutes: ageMinutes,
    formatAge: formatAge
  };
}(window));
