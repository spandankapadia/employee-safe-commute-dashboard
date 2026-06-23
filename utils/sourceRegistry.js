const { CAP_SOURCES, CITY_SOURCE_MAP } = require("../data/capSources");

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function normalize(value) {
  return asText(value).toLowerCase();
}

function canonicalCity(city) {
  const value = normalize(city);
  if (value === "mumbai") return "mumbai";
  if (value === "delhi" || value === "delhi ncr" || value === "ncr") return "delhi";
  if (value === "bengaluru" || value === "bangalore") return "bengaluru";
  return "";
}

function sourceForRuntime(source) {
  if (!source) return null;
  return {
    id: source.id,
    name: source.name,
    type: source.type,
    url: source.url,
    country: source.country,
    official: source.official === true,
    enabled: source.enabled === true,
    sourceId: source.id,
    sourceName: source.name,
    sourceType: source.type,
    officialUrl: source.url,
    capFeedUrl: source.url,
    capFeedEnabled: source.enabled === true,
    verificationRequired: source.official === true,
    priority: "critical",
    category: "emergency",
    city: "All"
  };
}

function allSources() {
  return CAP_SOURCES.map(sourceForRuntime);
}

function getSourceById(sourceId) {
  const id = normalize(sourceId);
  return sourceForRuntime(CAP_SOURCES.find((source) => normalize(source.id) === id) || null);
}

function getApprovedSourceIdsForCity(city) {
  const key = canonicalCity(city);
  return key && CITY_SOURCE_MAP[key] ? CITY_SOURCE_MAP[key].slice() : [];
}

function getSourcesByCity(city, options = {}) {
  return getApprovedSourceIdsForCity(city)
    .map(getSourceById)
    .filter(Boolean)
    .filter((source) => options.includeDisabled === true || source.enabled === true);
}

function getSourcesByCategory(category, options = {}) {
  const wanted = normalize(category);
  return allSources()
    .filter((source) => !wanted || normalize(source.category) === wanted)
    .filter((source) => options.includeDisabled === true || source.enabled === true);
}

function getFetchableCapSources(options = {}) {
  const approved = options.city ? new Set(getApprovedSourceIdsForCity(options.city)) : null;
  return allSources().filter((source) => {
    return (!approved || approved.has(source.sourceId)) && source.enabled === true && source.official === true && Boolean(source.capFeedUrl);
  });
}

function isOfficialCapSource(sourceIdOrSource) {
  const source = typeof sourceIdOrSource === "string" ? getSourceById(sourceIdOrSource) : sourceIdOrSource;
  return Boolean(source && source.official === true && source.officialUrl);
}

function assertFetchableCapSource(sourceId) {
  const source = getSourceById(sourceId);
  if (!source) return { ok: false, status: "unavailable", errorMessage: "CAP source is not registered." };
  if (source.enabled !== true) return { ok: false, source, status: "disabled", errorMessage: "CAP source is disabled." };
  if (source.official !== true || !source.capFeedUrl) return { ok: false, source, status: "unavailable", errorMessage: "CAP source is not an enabled official feed." };
  return { ok: true, source, status: "fetchable", errorMessage: "" };
}

function validateCitySourceMap() {
  const ids = new Set(CAP_SOURCES.map((source) => source.id));
  return Object.entries(CITY_SOURCE_MAP).map(([city, sourceIds]) => ({
    city,
    ok: sourceIds.every((sourceId) => ids.has(sourceId)),
    sourceIds: sourceIds.slice(),
    missing: sourceIds.filter((sourceId) => !ids.has(sourceId)),
    crossCity: []
  }));
}

module.exports = {
  CITY_SOURCE_MAP,
  allSources,
  assertFetchableCapSource,
  canonicalCity,
  getApprovedSourceIdsForCity,
  getFetchableCapSources,
  getSourceById,
  getSourcesByCategory,
  getSourcesByCity,
  isOfficialCapSource,
  validateCitySourceMap
};
