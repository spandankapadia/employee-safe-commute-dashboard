function parseTime(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : null;
}

function cacheAgeMinutes(value, nowMs = Date.now()) {
  const time = parseTime(value);
  return time === null ? null : Math.max(0, Math.round((nowMs - time) / 60000));
}

function freshnessStatus(lastSuccessfulFetch, nowMs = Date.now()) {
  const age = cacheAgeMinutes(lastSuccessfulFetch, nowMs);
  if (age === null) return "unavailable";
  if (age < 10) return "fresh";
  if (age <= 30) return "stale";
  return "expired";
}

function sourceHealthFromCache(record, nowMs = Date.now()) {
  if (!record) {
    return {
      city: null,
      status: "unavailable",
      lastCheckedAt: null,
      lastSuccessfulFetch: null,
      lastVerifiedAt: null,
      errorState: "Cache unavailable. No cached CAP source result is available.",
      failures: [],
      cacheAgeMinutes: null,
      sources: []
    };
  }
  const baseStatus = freshnessStatus(record.lastSuccessfulFetch, nowMs);
  const parserWarning = Array.isArray(record.parserWarnings) && record.parserWarnings.length > 0;
  const failedRefresh = record.fetchStatus === "failed" || record.fetchStatus === "unavailable";
  const safeBaseStatus = failedRefresh && baseStatus !== "expired" ? "stale" : baseStatus;
  const status = parserWarning && safeBaseStatus !== "unavailable" && safeBaseStatus !== "expired" ? "parser-warning" : safeBaseStatus;
  return {
    city: record.city,
    status,
    lastCheckedAt: record.checkedAt || null,
    lastSuccessfulFetch: record.lastSuccessfulFetch || null,
    lastVerifiedAt: (record.sourceHealth || []).map((source) => source.lastVerifiedAt).filter(Boolean).sort().pop() || null,
    errorState: record.errorState || null,
    failures: record.errors || [],
    cacheAgeMinutes: cacheAgeMinutes(record.lastSuccessfulFetch, nowMs),
    parserWarnings: record.parserWarnings || [],
    sources: (record.sourceHealth || []).map((source) => ({
      sourceId: source.sourceId || null,
      sourceName: source.sourceName || null,
      status: source.warnings && source.warnings.length ? "parser-warning" : source.status === "live" ? baseStatus : source.status || "unavailable",
      lastCheckedAt: source.lastCheckedAt || record.checkedAt || null,
      lastSuccessfulFetch: source.lastSuccessfulFetch || record.lastSuccessfulFetch || null,
      lastVerifiedAt: source.lastVerifiedAt || null,
      errorState: source.errorMessage || null,
      cacheAgeMinutes: cacheAgeMinutes(source.lastSuccessfulFetch || record.lastSuccessfulFetch, nowMs),
      parserWarnings: source.warnings || []
    }))
  };
}

module.exports = {
  cacheAgeMinutes,
  freshnessStatus,
  sourceHealthFromCache
};
