const { createHash } = require("node:crypto");
const { fetchWithTimeout } = require("./requestManager");
const { evaluateFirebaseCostGuard } = require("./firebaseCostGuard");
const { firestoreCacheConfig, isAllowedCapCity } = require("./firestoreCacheConfig");

const CACHE_KEY = Symbol.for("employee-safe-commute.cap-cache");
const CAP_COLLECTION = "cap_latest";
const HEALTH_COLLECTION = "source_health";

function cache() {
  if (!globalThis[CACHE_KEY]) globalThis[CACHE_KEY] = new Map();
  return globalThis[CACHE_KEY];
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.keys(value).sort().reduce((result, key) => {
    if (!["scoredAt", "normalizedAt", "verifiedAt"].includes(key)) result[key] = stableValue(value[key]);
    return result;
  }, {});
}

function dataHash(city, alerts) {
  const identity = (alerts || []).map((alert) => ({
    id: alert.alertId || alert.id || null,
    sentAt: alert.sentAt || null,
    expiresAt: alert.expiresAt || null,
    riskLevel: alert.riskLevel || null,
    source: alert.source || alert.sourceId || alert.sourceKey || alert.sourceName || null
  })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return createHash("sha256").update(JSON.stringify(stableValue({ city, alerts: identity })), "utf8").digest("hex");
}

function sourceFreshnessFor(result) {
  if (!result || result.status === "failed" || result.status === "unavailable") return "unavailable";
  if (result.status === "partial") return "stale";
  const sources = result.sourceHealth || [];
  if (sources.some((source) => Array.isArray(source.warnings) && source.warnings.length)) return "stale";
  return sources.length && sources.every((source) => source.status === "live") ? "fresh" : "stale";
}

function isAlertWithinHistory(alert, nowMs = Date.now(), maxHistoryHours = firestoreCacheConfig().maxHistoryHours) {
  const timestamp = Date.parse(alert && (alert.expiresAt || alert.sentAt) || "");
  if (!Number.isFinite(timestamp)) return true;
  return timestamp >= nowMs - Math.max(0, maxHistoryHours) * 60 * 60 * 1000;
}

function limitAlertHistory(alerts, nowMs = Date.now(), maxHistoryHours = firestoreCacheConfig().maxHistoryHours) {
  return (Array.isArray(alerts) ? alerts : []).filter((alert) => isAlertWithinHistory(alert, nowMs, maxHistoryHours));
}

function highestRiskLevel(alerts, freshness) {
  if (freshness === "unavailable") return "unavailable";
  const priority = { unavailable: -1, green: 0, amber: 1, red: 2 };
  const input = alerts || [];
  const highest = input.reduce((current, alert) => {
    const level = ["green", "amber", "red"].includes(alert.riskLevel) && alert.verificationStatus === "verified"
      ? alert.riskLevel : "unavailable";
    return priority[level] > priority[current] ? level : current;
  }, freshness === "fresh" ? "green" : "unavailable");
  if (highest !== "red" && input.some((alert) => alert.verificationStatus !== "verified")) return "unavailable";
  return highest;
}

function buildCapLatestDocument(city, result, record) {
  const successful = result && (result.status === "success" || result.status === "partial");
  const alerts = clone(successful ? result.alerts || [] : record && record.alerts || []);
  const sourceFreshness = sourceFreshnessFor(result);
  const fetchedAt = result && result.checkedAt || record && record.checkedAt || null;
  const lastSuccessfulFetch = record && record.lastSuccessfulFetch || null;
  return {
    city,
    alerts,
    highestRiskLevel: highestRiskLevel(alerts, sourceFreshness),
    alertCount: alerts.length,
    fetchedAt,
    lastSuccessfulFetch,
    dataHash: result && result.dataHash || dataHash(city, alerts),
    sourceFreshness,
    mode: sourceFreshness === "fresh" ? "live" : sourceFreshness === "stale" ? "stale" : "unavailable"
  };
}

function buildSourceHealthDocument(city, result, record) {
  return {
    city,
    status: sourceFreshnessFor(result),
    lastRefreshAttempt: record.checkedAt,
    lastSuccessfulFetch: record.lastSuccessfulFetch,
    lastVerification: (record.sourceHealth || []).map((source) => source.lastVerifiedAt).filter(Boolean).sort().pop() || null,
    sourceFreshness: sourceFreshnessFor(result),
    fetchStatus: record.fetchStatus,
    sources: clone(record.sourceHealth || []),
    failures: clone(record.errors || []),
    errorState: record.errorState,
    parserWarnings: clone(record.parserWarnings || [])
  };
}

function writeCapCache(city, result, nowMs = Date.now()) {
  const store = cache();
  const previous = store.get(city) || null;
  const successful = result && (result.status === "success" || result.status === "partial");
  const checkedAt = result && result.checkedAt || new Date(nowMs).toISOString();
  const record = {
    city,
    alerts: successful ? clone(result.alerts || []) : previous ? previous.alerts : [],
    entities: successful ? clone(result.entities || null) : previous ? previous.entities || null : null,
    sourceHealth: clone(result && result.sourceHealth || []),
    checkedAt,
    lastSuccessfulFetch: successful ? checkedAt : previous && previous.lastSuccessfulFetch || null,
    errorState: result && result.errorMessage || null,
    errors: clone(result && result.errors || []),
    parserWarnings: clone((result && result.sourceHealth || []).flatMap((source) => source.warnings || [])),
    fetchStatus: result && result.status || "unavailable"
  };
  const capDocument = buildCapLatestDocument(city, result, record);
  Object.assign(record, {
    highestRiskLevel: capDocument.highestRiskLevel,
    alertCount: capDocument.alertCount,
    fetchedAt: capDocument.fetchedAt,
    dataHash: capDocument.dataHash,
    sourceFreshness: capDocument.sourceFreshness,
    mode: capDocument.mode
  });
  store.set(city, record);
  return clone(record);
}

function getCapCache(city) {
  return clone(cache().get(city) || null);
}

function firestoreEnabled() {
  return Boolean(firestoreCacheConfig().enabled && process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_API_KEY);
}

function firestoreUrl(collection, city) {
  if (!isAllowedCapCity(city)) throw new Error("Firestore CAP cache supports only Mumbai, Delhi, and Bengaluru.");
  const project = encodeURIComponent(process.env.FIREBASE_PROJECT_ID);
  const database = encodeURIComponent(process.env.FIRESTORE_DATABASE_ID || "(default)");
  const key = encodeURIComponent(process.env.FIREBASE_API_KEY);
  return `https://firestore.googleapis.com/v1/projects/${project}/databases/${database}/documents/${encodeURIComponent(collection)}/${encodeURIComponent(city)}?key=${key}`;
}

function encodeFirestoreValue(value, fieldName = "") {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "string") {
    const time = /(?:At|Fetch|Attempt|Verification)$/.test(fieldName) ? Date.parse(value) : NaN;
    return Number.isFinite(time) ? { timestampValue: new Date(time).toISOString() } : { stringValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map((item) => encodeFirestoreValue(item)) } };
  return {
    mapValue: {
      fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeFirestoreValue(item, key)]))
    }
  };
}

function firestoreBody(document) {
  return { fields: Object.fromEntries(Object.entries(document).map(([key, value]) => [key, encodeFirestoreValue(value, key)])) };
}

function decodeFirestoreValue(value) {
  if (!value || Object.prototype.hasOwnProperty.call(value, "nullValue")) return null;
  if (Object.prototype.hasOwnProperty.call(value, "stringValue")) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, "timestampValue")) return value.timestampValue;
  if (Object.prototype.hasOwnProperty.call(value, "booleanValue")) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, "integerValue")) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, "doubleValue")) return Number(value.doubleValue);
  if (value.arrayValue) return (value.arrayValue.values || []).map(decodeFirestoreValue);
  if (value.mapValue) return decodeFirestoreFields(value.mapValue.fields || {});
  return null;
}

function decodeFirestoreFields(fields) {
  return Object.fromEntries(Object.entries(fields || {}).map(([key, value]) => [key, decodeFirestoreValue(value)]));
}

async function writeDocument(collection, city, document, options) {
  return fetchWithTimeout(firestoreUrl(collection, city), {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(firestoreBody(document))
  }, {
    timeoutMs: 8000, critical: true, retry: false,
    requestName: `firestore-${collection}-write`, logger: options.logger, fetchImpl: options.fetchImpl
  });
}

async function storeCapCache(city, result, nowMs = Date.now(), options = {}) {
  const record = writeCapCache(city, result, nowMs);
  if (options.memoryOnly === true) return record;
  if (!firestoreEnabled()) {
    return Object.assign(record, {
      cacheStatus: "unavailable",
      persistenceWarning: "Cache unavailable. Firestore CAP cache is disabled or not configured."
    });
  }
  const successful = result && (result.status === "success" || result.status === "partial");
  const capDocument = buildCapLatestDocument(city, result, record);
  const healthDocument = buildSourceHealthDocument(city, result, record);
  const guard = evaluateFirebaseCostGuard({
    operation: { operationName: "cap-city-cache-compare-and-write", reads: successful ? 1 : 0, writes: successful ? 2 : 1, critical: false }
  });
  if (guard.blocked) return Object.assign(record, { cacheStatus: "cost-safe", persistenceWarning: guard.userMessage });
  const persistedCap = successful ? await readDocument(CAP_COLLECTION, city, options) : null;
  const config = firestoreCacheConfig();
  const capChanged = successful && (!config.writeOnlyOnChange || !persistedCap || persistedCap.dataHash !== capDocument.dataHash);
  const writes = [writeDocument(HEALTH_COLLECTION, city, healthDocument, options)];
  if (capChanged) writes.push(writeDocument(CAP_COLLECTION, city, capDocument, options));
  const results = await Promise.all(writes);
  if (results.some((managed) => !managed.ok)) {
    return Object.assign(record, { cacheStatus: "unavailable", persistenceWarning: "Cache unavailable. Firestore city cache write failed." });
  }
  return Object.assign(record, {
    cacheStatus: "available",
    persistedDocuments: capChanged ? 2 : 1,
    capPayloadUnchanged: successful && !capChanged,
    comparedDataHash: persistedCap && persistedCap.dataHash || null
  });
}

async function readDocument(collection, city, options) {
  const managed = await fetchWithTimeout(firestoreUrl(collection, city), { method: "GET", cache: "no-store" }, {
    timeoutMs: 8000, critical: false, retry: false,
    requestName: `firestore-${collection}-read`, logger: options.logger, fetchImpl: options.fetchImpl
  });
  if (!managed.ok) return null;
  try {
    const body = await managed.response.json();
    return decodeFirestoreFields(body.fields || {});
  } catch (_error) {
    return null;
  }
}

async function readCapCache(city, options = {}) {
  const memory = getCapCache(city);
  if (memory || options.memoryOnly === true) return memory;
  if (!firestoreEnabled()) return null;
  const guard = evaluateFirebaseCostGuard({
    operation: { operationName: "cap-city-cache-read", reads: 2, critical: false }
  });
  if (guard.blocked) return null;
  const [capDocument, healthDocument] = await Promise.all([
    readDocument(CAP_COLLECTION, city, options),
    readDocument(HEALTH_COLLECTION, city, options)
  ]);
  if (!capDocument) return null;
  const record = {
    city,
    alerts: capDocument.alerts || [],
    entities: null,
    sourceHealth: healthDocument && healthDocument.sources || [],
    checkedAt: healthDocument && healthDocument.lastRefreshAttempt || capDocument.fetchedAt || null,
    lastSuccessfulFetch: capDocument.lastSuccessfulFetch || null,
    errorState: healthDocument && healthDocument.errorState || null,
    errors: healthDocument && healthDocument.failures || [],
    parserWarnings: healthDocument && healthDocument.parserWarnings || [],
    fetchStatus: healthDocument && healthDocument.fetchStatus || capDocument.mode || "unavailable",
    highestRiskLevel: capDocument.highestRiskLevel || "unavailable",
    alertCount: Number(capDocument.alertCount || 0),
    fetchedAt: capDocument.fetchedAt || null,
    dataHash: capDocument.dataHash || null,
    sourceFreshness: capDocument.sourceFreshness || "unavailable",
    mode: capDocument.mode || "unavailable"
  };
  cache().set(city, record);
  return clone(record);
}

function clearCapCache(city) {
  if (city) cache().delete(city);
  else cache().clear();
}

module.exports = {
  CAP_COLLECTION,
  HEALTH_COLLECTION,
  buildCapLatestDocument,
  buildSourceHealthDocument,
  clearCapCache,
  dataHash,
  decodeFirestoreFields,
  firestoreBody,
  getCapCache,
  highestRiskLevel,
  isAlertWithinHistory,
  limitAlertHistory,
  readCapCache,
  sourceFreshnessFor,
  storeCapCache,
  writeCapCache
};
