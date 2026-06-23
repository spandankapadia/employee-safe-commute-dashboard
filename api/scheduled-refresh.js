const fs = require("fs");
const path = require("path");
const { evaluateFirebaseCostGuard } = require("../utils/firebaseCostGuard");
const { normalizeAlertCollections } = require("../utils/normalizeAlert");
const { fetchWithTimeout: managedFetchWithTimeout } = require("../utils/requestManager");

const CITIES = ["mumbai", "delhi", "bengaluru"];
const CITY_NAMES = {
  mumbai: "Mumbai",
  delhi: "Delhi NCR",
  bengaluru: "Bengaluru"
};
const CRITICAL_CATEGORIES = new Set(["weather", "traffic", "transport", "rail", "metro_monorail", "civic_disaster", "emergency"]);

function getEnv(name, fallback = "") {
  return process.env[name] || fallback;
}

function firestoreEnabled() {
  return Boolean(getEnv("FIREBASE_PROJECT_ID") && getEnv("FIREBASE_API_KEY"));
}

function scheduledRefreshCostGuard() {
  return evaluateFirebaseCostGuard({
    operation: {
      operationName: "scheduled-advisory-refresh",
      reads: 0,
      writes: CITIES.length,
      refreshes: 1,
      critical: false
    }
  });
}

function costSafeRefreshResponse(costGuard) {
  return {
    ok: false,
    status: "cost-safe-mode",
    checkedAt: new Date().toISOString(),
    advisoryStatus: "stale",
    dataFreshness: "stale",
    scheduledRefreshStopped: true,
    firebaseWritesSkipped: true,
    optionalAlertHistoryWritesSkipped: true,
    manualRefreshWritesDisabled: true,
    continueServingLastCachedAdvisory: true,
    userMessage: "Cost-safe mode active. Verify official sources before travel.",
    errorMessage: "Firebase cost-safe limit is near or reached. Scheduled advisory refresh was stopped before any Firebase write.",
    costGuard
  };
}

function databaseId() {
  return encodeURIComponent(getEnv("FIRESTORE_DATABASE_ID", "(default)"));
}

function collectionName() {
  return encodeURIComponent(getEnv("FIRESTORE_COLLECTION", "advisories"));
}

function firestoreDocumentUrl(cityId) {
  const projectId = encodeURIComponent(getEnv("FIREBASE_PROJECT_ID"));
  const apiKey = encodeURIComponent(getEnv("FIREBASE_API_KEY"));
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId()}/documents/${collectionName()}/${encodeURIComponent(cityId)}?key=${apiKey}`;
}

function toFirestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toFirestoreValue) } };
  return {
    mapValue: {
      fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toFirestoreValue(item)]))
    }
  };
}

function firestoreDocument(data) {
  return {
    fields: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, toFirestoreValue(value)]))
  };
}

function loadRegistry() {
  const registryPath = path.join(process.cwd(), "assets", "data", "source-registry.json");
  return JSON.parse(fs.readFileSync(registryPath, "utf8"));
}

function normalize(value) {
  return String(value || "").toLowerCase();
}

function citySources(registry, cityId) {
  const cityName = CITY_NAMES[cityId];
  return (registry.sources || []).filter((source) => {
    const sourceCity = normalize(source.city);
    return sourceCity === "all" || normalize(cityName).includes(sourceCity) || sourceCity.includes(normalize(cityName.split(" ")[0]));
  });
}

function sourceTimeoutMs() {
  return Number(getEnv("SOURCE_CHECK_TIMEOUT_MS", "6000"));
}

async function fetchWithTimeout(url) {
  const head = await managedFetchWithTimeout(url, {
    method: "HEAD",
    redirect: "follow"
  }, {
    timeoutMs: sourceTimeoutMs(),
    critical: false
  });
  if (head.response && head.response.status !== 405 && head.response.status !== 403) {
    return head;
  }
  return managedFetchWithTimeout(url, {
    method: "GET",
    redirect: "follow",
    headers: { "User-Agent": "EmployeeSafeCommuteDashboard/1.0" }
  }, {
    timeoutMs: sourceTimeoutMs(),
    critical: false
  });
}

async function checkOfficialSource(source, now) {
  if (!source.officialUrl) {
    return {
      sourceId: source.sourceId,
      sourceName: source.sourceName,
      category: source.category,
      status: "unavailable",
      verificationStatus: "unavailable",
      isOfficialSource: true,
      verifiedAt: "",
      expiresAt: "",
      sourceUrl: "",
      httpStatus: "",
      errorMessage: "Official source URL is missing."
    };
  }

  try {
    const result = await fetchWithTimeout(source.officialUrl);
    const response = result.response;
    const status = result.httpStatus || response && response.status || "";
    const ok = result.ok || (status >= 300 && status < 400);
    return {
      sourceId: source.sourceId,
      sourceName: source.sourceName,
      category: source.category,
      status: ok ? "live" : "unavailable",
      verificationStatus: ok ? "verified" : "unavailable",
      isOfficialSource: true,
      verifiedAt: ok ? now : "",
      expiresAt: ok ? new Date(Date.parse(now) + expiryMinutes(source.category) * 60000).toISOString() : "",
      sourceUrl: source.officialUrl,
      httpStatus: status,
      requestDurationMs: result.durationMs,
      requestStatus: result.status,
      errorClassification: result.errorClassification,
      requestAttempts: result.attempts,
      errorMessage: ok ? "" : result.timedOut ? "Official source check timed out." : "Official source check returned a non-success status."
    };
  } catch (error) {
    return {
      sourceId: source.sourceId,
      sourceName: source.sourceName,
      category: source.category,
      status: "unavailable",
      verificationStatus: "unavailable",
      isOfficialSource: true,
      verifiedAt: "",
      expiresAt: "",
      sourceUrl: source.officialUrl,
      httpStatus: "",
      errorMessage: error && error.name === "AbortError" ? "Official source check timed out." : "Official source check failed."
    };
  }
}

function expiryMinutes(category) {
  if (category === "traffic" || category === "emergency") return 10;
  return 30;
}

function calculateRisk(sources) {
  const critical = sources.filter((source) => CRITICAL_CATEGORIES.has(source.category));
  if (!critical.length) {
    return {
      riskLevel: "unavailable",
      reason: "No critical official sources are configured."
    };
  }
  const unavailable = critical.filter((source) => source.status !== "live" || source.verificationStatus !== "verified");
  if (unavailable.length === critical.length) {
    return {
      riskLevel: "unavailable",
      reason: "All critical official sources failed verification."
    };
  }
  if (unavailable.length > 0) {
    return {
      riskLevel: "amber",
      reason: "Some critical official sources are unavailable. Verify official sources before travel."
    };
  }
  return {
    riskLevel: "green",
    reason: "All configured critical official sources responded to the scheduled check. Verify official sources before travel."
  };
}

async function writeCityAdvisory(cityId, advisory) {
  const normalizedAdvisory = normalizeAlertCollections(advisory, {
    city: advisory.cityName,
    computedAt: advisory.updatedAt || new Date().toISOString(),
    verifiedAt: advisory.checkedAt || ""
  });
  const result = await managedFetchWithTimeout(firestoreDocumentUrl(cityId), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(firestoreDocument(normalizedAdvisory))
  }, {
    timeoutMs: Number(getEnv("FIRESTORE_WRITE_TIMEOUT_MS", "8000")),
    critical: true
  });
  if (!result.ok) {
    throw new Error(`Firestore write failed for ${cityId}: ${result.httpStatus || result.errorClassification}`);
  }
  return result.response.json();
}

async function buildCityAdvisory(registry, cityId) {
  const now = new Date().toISOString();
  const sources = await Promise.all(citySources(registry, cityId).map((source) => checkOfficialSource(source, now)));
  const risk = calculateRisk(sources);
  return {
    cityId,
    cityName: CITY_NAMES[cityId],
    updatedAt: now,
    checkedAt: now,
    cacheStatus: "scheduled-refresh",
    advisoryStatus: risk.riskLevel === "green" ? "live" : risk.riskLevel === "amber" ? "partial" : "unavailable",
    riskLevel: risk.riskLevel,
    riskReason: risk.reason,
    sourceHealth: sources,
    sourceSummary: {
      total: sources.length,
      verified: sources.filter((source) => source.verificationStatus === "verified").length,
      unavailable: sources.filter((source) => source.verificationStatus !== "verified").length
    },
    disclaimer: "Scheduled checks confirm source reachability only. Verify official sources before travel."
  };
}

async function runScheduledRefresh() {
  if (!firestoreEnabled()) {
    return {
      ok: false,
      status: "unavailable",
      errorMessage: "Firestore environment variables are not configured."
    };
  }

  const costGuard = scheduledRefreshCostGuard();
  if (costGuard.blocked) {
    return costSafeRefreshResponse(costGuard);
  }

  const registry = loadRegistry();
  const results = {};
  for (const cityId of CITIES) {
    const advisory = await buildCityAdvisory(registry, cityId);
    await writeCityAdvisory(cityId, advisory);
    results[cityId] = {
      riskLevel: advisory.riskLevel,
      sourceSummary: advisory.sourceSummary
    };
  }
  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    results
  };
}

function isAuthorized(request) {
  const secret = getEnv("CRON_SECRET");
  if (!secret) return true;
  const header = request.headers.authorization || "";
  return header === `Bearer ${secret}`;
}

module.exports = async function handler(request, response) {
  if (!isAuthorized(request)) {
    response.status(401).json({ ok: false, errorMessage: "Unauthorized scheduled refresh request." });
    return;
  }

  if (request.method !== "GET" && request.method !== "POST") {
    response.status(405).json({ ok: false, errorMessage: "Method not allowed." });
    return;
  }

  try {
    const result = await runScheduledRefresh();
    const statusCode = result.status === "cost-safe-mode" ? 200 : result.ok ? 200 : 503;
    response.status(statusCode).json(result);
  } catch (error) {
    console.error("Scheduled refresh failed", error);
    response.status(500).json({
      ok: false,
      status: "failed",
      errorMessage: "Scheduled refresh failed."
    });
  }
};

module.exports.runScheduledRefresh = runScheduledRefresh;
