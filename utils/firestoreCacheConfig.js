const ALLOWED_CAP_CITIES = Object.freeze(["mumbai", "delhi", "bengaluru"]);

function boolEnv(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
}

function numberEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function firestoreCacheConfig(overrides = {}) {
  return {
    enabled: overrides.enabled !== undefined ? overrides.enabled === true : boolEnv("FIRESTORE_CACHE_ENABLED", true),
    costSafeMode: overrides.costSafeMode !== undefined ? overrides.costSafeMode === true : boolEnv("FIRESTORE_COST_SAFE_MODE", true),
    maxHistoryHours: Number(overrides.maxHistoryHours ?? numberEnv("MAX_CAP_HISTORY_HOURS", 72)),
    writeOnlyOnChange: overrides.writeOnlyOnChange !== undefined ? overrides.writeOnlyOnChange === true : boolEnv("WRITE_ONLY_ON_CHANGE", true)
  };
}

function isAllowedCapCity(city) {
  return ALLOWED_CAP_CITIES.includes(String(city || "").trim().toLowerCase());
}

module.exports = { ALLOWED_CAP_CITIES, firestoreCacheConfig, isAllowedCapCity };
