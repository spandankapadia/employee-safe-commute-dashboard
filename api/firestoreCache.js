const CITY_IDS = Object.freeze({
  Mumbai: "mumbai",
  "Delhi NCR": "delhi",
  Delhi: "delhi",
  Bengaluru: "bengaluru",
  Bangalore: "bengaluru"
});

const CACHE_CITIES = Object.freeze(["mumbai", "delhi", "bengaluru"]);

function getConfig() {
  return globalThis.ESC_CONFIG || {};
}

function cityId(city) {
  return CITY_IDS[city] || String(city || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function isEnabled() {
  const config = getConfig();
  return Boolean(config.ENABLE_FIRESTORE_CACHE && config.FIREBASE_PROJECT_ID && config.FIREBASE_API_KEY);
}

function databaseId() {
  return encodeURIComponent(getConfig().FIRESTORE_DATABASE_ID || "(default)");
}

function collectionName() {
  return encodeURIComponent(getConfig().FIRESTORE_COLLECTION || "advisories");
}

function firestoreBaseUrl() {
  const config = getConfig();
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.FIREBASE_PROJECT_ID)}/databases/${databaseId()}/documents/${collectionName()}`;
}

function documentUrl(city) {
  const config = getConfig();
  return `${firestoreBaseUrl()}/${encodeURIComponent(cityId(city))}?key=${encodeURIComponent(config.FIREBASE_API_KEY)}`;
}

function fromFirestoreValue(value) {
  if (!value || typeof value !== "object") return null;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("stringValue" in value) return value.stringValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fromFirestoreValue);
  if ("mapValue" in value) {
    return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, fromFirestoreValue(item)]));
  }
  return null;
}

function fromDocument(document) {
  const fields = document && document.fields || {};
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fromFirestoreValue(value)]));
}

export function firestoreCacheEnabled() {
  return isEnabled();
}

export function getSupportedFirestoreCities() {
  return CACHE_CITIES.slice();
}

export async function getLatestAdvisory(city) {
  const id = cityId(city);
  if (!isEnabled()) {
    return {
      cityId: id,
      status: "unavailable",
      errorMessage: "Firestore cache is disabled or missing Firebase configuration."
    };
  }

  const requestManager = globalThis.RequestManager;
  if (!requestManager || typeof requestManager.fetchWithTimeout !== "function") {
    return {
      cityId: id,
      status: "failed",
      errorMessage: "Request manager is not loaded. Firestore cache reads are blocked."
    };
  }

  try {
    const managed = await requestManager.fetchWithTimeout(documentUrl(city), { cache: "no-store" }, {
      timeoutMs: Number(getConfig().FIRESTORE_TIMEOUT_MS || 8000),
      critical: false,
      requestName: "firestore-cache:" + id
    });
    if (!managed.ok) {
      return {
        cityId: id,
        status: managed.httpStatus === 404 ? "unavailable" : "failed",
        httpStatus: managed.httpStatus,
        errorClassification: managed.errorClassification,
        requestDurationMs: managed.durationMs,
        errorMessage: managed.httpStatus === 404 ? "No cached advisory document found." : "Firestore cache read failed."
      };
    }
    const response = managed.response;
    if (!response.ok) {
      return {
        cityId: id,
        status: response.status === 404 ? "unavailable" : "failed",
        httpStatus: response.status,
        errorMessage: response.status === 404 ? "No cached advisory document found." : "Firestore cache read failed."
      };
    }
    const body = await response.json();
    return Object.assign({ status: "cached" }, fromDocument(body));
  } catch (error) {
    return {
      cityId: id,
      status: "failed",
      errorMessage: error && error.message || "Firestore cache read failed."
    };
  }
}

export async function getLatestAdvisoriesByCity() {
  const entries = await Promise.all(CACHE_CITIES.map(async (city) => [city, await getLatestAdvisory(city)]));
  return Object.fromEntries(entries);
}
