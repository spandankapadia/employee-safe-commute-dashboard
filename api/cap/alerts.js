const { readCapCache } = require("../../utils/capCache");
const { canonicalCity } = require("../../utils/sourceRegistry");
const { cacheAgeMinutes, freshnessStatus } = require("../../utils/sourceHealth");

function queryCity(request) {
  if (request.query && request.query.city) return request.query.city;
  try { return new URL(request.url || "", "http://localhost").searchParams.get("city") || ""; } catch (_error) { return ""; }
}

function isActiveCapAlert(alert, nowMs = Date.now()) {
  const expires = Date.parse(alert && alert.expiresAt || "");
  return Boolean(
    alert &&
    Number(alert.riskScore) >= 0 &&
    alert.verificationStatus === "verified" &&
    String(alert.status || "").toLowerCase() === "actual" &&
    String(alert.messageType || "").toLowerCase() !== "cancel" &&
    Number.isFinite(expires) && expires > nowMs
  );
}

async function getCachedAlerts(city, options = {}) {
  const canonical = canonicalCity(city);
  if (!canonical) return { ok: false, status: "invalid-city", errorMessage: "Unknown city. Use mumbai, delhi, or bengaluru." };
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const record = await readCapCache(canonical, options);
  if (!record) {
    return {
      ok: false,
      status: "unavailable",
      city: canonical,
      alerts: [],
      activeAlerts: [],
      checkedAt: null,
      lastSuccessfulFetch: null,
      cacheAgeMinutes: null,
      cacheStatus: "unavailable",
      errorMessage: "Cache unavailable. No Firestore CAP cache record could be read.",
      message: "Live advisory unavailable. Verify official sources before travel."
    };
  }
  const alerts = Array.isArray(record.alerts) ? record.alerts : [];
  const activeAlerts = alerts.filter((alert) => isActiveCapAlert(alert, nowMs));
  return {
    ok: true,
    status: freshnessStatus(record.lastSuccessfulFetch, nowMs),
    city: canonical,
    alerts,
    activeAlerts,
    displayModel: alerts,
    checkedAt: record.checkedAt || null,
    lastSuccessfulFetch: record.lastSuccessfulFetch || null,
    cacheAgeMinutes: cacheAgeMinutes(record.lastSuccessfulFetch, nowMs),
    errors: record.errors || [],
    message: activeAlerts.length ? null : "No active official CAP alerts found for this city."
  };
}

module.exports = async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "GET") return response.status(405).json({ ok: false, status: "method-not-allowed", errorMessage: "Method not allowed." });
  const result = await getCachedAlerts(queryCity(request));
  response.status(result.status === "invalid-city" ? 400 : result.ok ? 200 : 404).json(result);
};

module.exports.getCachedAlerts = getCachedAlerts;
module.exports.isActiveCapAlert = isActiveCapAlert;
