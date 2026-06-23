const { getCachedAlerts } = require("./alerts");
const { getSourceHealth } = require("../source-health");
const { canonicalCity, isOfficialCapSource } = require("../../utils/sourceRegistry");

function queryCity(request) {
  if (request.query && request.query.city) return request.query.city;
  try { return new URL(request.url || "", "http://localhost").searchParams.get("city") || ""; } catch (_error) { return ""; }
}

function riskFrom(alertsResult, healthResult, verifiedOfficialData) {
  const sourceStatus = healthResult && healthResult.status || "unavailable";
  const active = alertsResult && alertsResult.activeAlerts || [];
  const maxScore = active.reduce((score, alert) => Math.max(score, Number(alert.riskScore || 0)), 0);
  if (!verifiedOfficialData || sourceStatus === "unavailable" || sourceStatus === "expired") {
    return { riskScore: null, riskLevel: "unavailable", riskLabel: "Unavailable", decisionStatus: "blocked" };
  }
  if (sourceStatus === "stale" || sourceStatus === "parser-warning") {
    return { riskScore: Math.max(2, maxScore), riskLevel: "amber", riskLabel: "CAP data stale", decisionStatus: "caution" };
  }
  if (maxScore >= 3) return { riskScore: maxScore, riskLevel: "red", riskLabel: maxScore === 4 ? "Emergency CAP alert" : "Avoid", decisionStatus: "active-alert" };
  if (maxScore === 2) return { riskScore: 2, riskLevel: "amber", riskLabel: "Delay", decisionStatus: "active-alert" };
  if (maxScore === 1) return { riskScore: 1, riskLevel: "amber", riskLabel: "Caution", decisionStatus: "active-alert" };
  return { riskScore: 0, riskLevel: "green", riskLabel: "No active CAP alert", decisionStatus: "verified-no-active-alert" };
}

async function getCityRisk(city, options = {}) {
  const canonical = canonicalCity(city);
  if (!canonical) return { ok: false, status: "invalid-city", errorMessage: "Unknown city. Use mumbai, delhi, or bengaluru." };
  const [alerts, health] = await Promise.all([
    getCachedAlerts(canonical, options),
    getSourceHealth(canonical, options)
  ]);
  const verifiedOfficialData = (health.sources || []).some((source) => {
    return Boolean(source.lastVerifiedAt && isOfficialCapSource(source.sourceId) && source.status !== "expired" && source.status !== "unavailable" && source.status !== "failed");
  });
  const risk = riskFrom(alerts, health, verifiedOfficialData);
  return Object.assign({
    ok: risk.riskLevel !== "unavailable",
    city: canonical,
    sourceFreshness: health.status,
    activeAlertCount: alerts.activeAlerts ? alerts.activeAlerts.length : 0,
    lastRefreshAttempt: health.lastCheckedAt || null,
    lastSuccessfulFetch: health.lastSuccessfulFetch || null,
    lastVerification: health.lastVerifiedAt || null,
    dataAgeMinutes: health.cacheAgeMinutes,
    verifiedOfficialData,
    sourceWarning: verifiedOfficialData ? null : "Verified official CAP/source data is unavailable. Verify official sources before travel."
  }, risk);
}

module.exports = async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "GET") return response.status(405).json({ ok: false, status: "method-not-allowed" });
  const result = await getCityRisk(queryCity(request));
  response.status(result.status === "invalid-city" ? 400 : 200).json(result);
};

module.exports.getCityRisk = getCityRisk;
module.exports.riskFrom = riskFrom;
