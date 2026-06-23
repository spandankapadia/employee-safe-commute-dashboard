(function (global) {
  "use strict";

  var CITY_IDS = {
    Mumbai: "mumbai",
    "Delhi NCR": "delhi",
    Delhi: "delhi",
    Bengaluru: "bengaluru",
    Bangalore: "bengaluru"
  };
  var CACHE_CITIES = ["mumbai", "delhi", "bengaluru"];

  function config() {
    return global.ESC_CONFIG || {};
  }

  function cityId(city) {
    return CITY_IDS[city] || String(city || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
  }

  function enabled() {
    var cfg = config();
    return Boolean(cfg.ENABLE_FIRESTORE_CACHE && cfg.FIREBASE_PROJECT_ID && cfg.FIREBASE_API_KEY);
  }

  function databaseId() {
    return encodeURIComponent(config().FIRESTORE_DATABASE_ID || "(default)");
  }

  function collectionName() {
    return encodeURIComponent(config().FIRESTORE_COLLECTION || "advisories");
  }

  function documentUrl(city) {
    var cfg = config();
    return "https://firestore.googleapis.com/v1/projects/" +
      encodeURIComponent(cfg.FIREBASE_PROJECT_ID) +
      "/databases/" + databaseId() +
      "/documents/" + collectionName() +
      "/" + encodeURIComponent(cityId(city)) +
      "?key=" + encodeURIComponent(cfg.FIREBASE_API_KEY);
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
      return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(function (entry) {
        return [entry[0], fromFirestoreValue(entry[1])];
      }));
    }
    return null;
  }

  function fromDocument(document) {
    var fields = document && document.fields || {};
    return Object.fromEntries(Object.entries(fields).map(function (entry) {
      return [entry[0], fromFirestoreValue(entry[1])];
    }));
  }

  async function getLatestAdvisory(city) {
    var id = cityId(city);
    if (!enabled()) {
      return {
        cityId: id,
        status: "unavailable",
        errorMessage: "Firestore cache is disabled or missing Firebase configuration."
      };
    }

    if (!global.RequestManager || typeof global.RequestManager.fetchWithTimeout !== "function") {
      return {
        cityId: id,
        status: "failed",
        errorMessage: "Request manager is not loaded. Firestore cache reads are blocked."
      };
    }

    try {
      var managed = await global.RequestManager.fetchWithTimeout(documentUrl(city), { cache: "no-store" }, {
        timeoutMs: Number(config().FIRESTORE_TIMEOUT_MS || 8000),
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
      var response = managed.response;
      if (!response.ok) {
        return {
          cityId: id,
          status: response.status === 404 ? "unavailable" : "failed",
          httpStatus: response.status,
          errorMessage: response.status === 404 ? "No cached advisory document found." : "Firestore cache read failed."
        };
      }
      return Object.assign({ status: "cached" }, fromDocument(await response.json()));
    } catch (error) {
      return {
        cityId: id,
        status: "failed",
        errorMessage: error && error.message || "Firestore cache read failed."
      };
    }
  }

  async function getLatestAdvisoriesByCity() {
    var entries = await Promise.all(CACHE_CITIES.map(async function (city) {
      return [city, await getLatestAdvisory(city)];
    }));
    return Object.fromEntries(entries);
  }

  global.FirestoreCacheClient = {
    cityId: cityId,
    enabled: enabled,
    getLatestAdvisory: getLatestAdvisory,
    getLatestAdvisoriesByCity: getLatestAdvisoriesByCity
  };
}(window));
