function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function escapeHtml(value) {
  return asText(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function formatRisk(routeRisk = {}) {
  const score = Number(routeRisk.severityScore);
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(4, Math.round(score))) : "unavailable";
  return safeScore + " / 4" + (routeRisk.riskLabel ? " (" + routeRisk.riskLabel + ")" : "");
}

function sourceFreshnessFor(result = {}) {
  const routeRisk = result.routeRisk || result.selectedRoute && result.selectedRoute.routeRisk || {};
  const health = routeRisk.sourceHealth || {};
  if (health.expired) return "expired";
  if (health.unavailable) return "unavailable";
  return health.status || result.sourceFreshness || result.routing && result.routing.status || "unavailable";
}

function affectedAlertsFor(result = {}) {
  const route = result.selectedRoute || {};
  const routeRisk = result.routeRisk || route.routeRisk || {};
  const alerts = routeRisk.affectedAlerts || route.affectedAlerts || route.alertOverlay && route.alertOverlay.affectedAlerts || [];
  return Array.isArray(alerts) ? alerts : [];
}

function aiSummaryLabel(summary = {}) {
  if (summary.generatedBy === "optional_ai_summary") return "AI summary of validated route";
  if (summary.aiError) return "AI summary unavailable - showing rule-based validated route summary";
  return "Rule-based summary of validated route (AI disabled)";
}

function createJourneySafetyView(result = {}) {
  const route = result.selectedRoute || {};
  const routeRisk = result.routeRisk || route.routeRisk || {};
  const routing = result.routing || {};
  const summary = result.summary || {};
  const planned = result.status === "planned" && result.stage === "complete" && routing.status === "live";
  return {
    status: planned ? "validated" : "unavailable",
    validationText: planned ? "Validated by routing provider" : "Route validation unavailable",
    providerName: routing.sourceName || route.sourceName || "No routing provider configured",
    lastCheckedTime: routing.verifiedAt || route.verifiedAt || routeRisk.scoredAt || "",
    routeRiskScore: planned ? formatRisk(routeRisk) : "unavailable",
    affectedAlerts: affectedAlertsFor(result).map((alert) => ({
      message: alert.message || "Affected alert",
      severityScore: alert.severityScore,
      confidence: alert.confidence || "fallback",
      sourceName: alert.sourceName || alert.sourceId || "Unknown source",
      freshness: alert.sourceFreshness || alert.verificationStatus || "unknown"
    })),
    sourceFreshness: sourceFreshnessFor(result),
    aiSummaryLabel: aiSummaryLabel(summary),
    summaryText: summary.summaryText || result.message || "Journey planning unavailable. Verify official sources before travel.",
    advisoryText: summary.advisoryText || result.message || "Verify official sources before travel.",
    routeRisk
  };
}

function renderJourneySafetyHtml(result = {}) {
  const view = createJourneySafetyView(result);
  const alerts = view.affectedAlerts.length
    ? view.affectedAlerts.map((alert) => "<li>" + escapeHtml(alert.message) + " | confidence: " + escapeHtml(alert.confidence) + " | source: " + escapeHtml(alert.sourceName) + "</li>").join("")
    : "<li>No affected alerts on the selected route.</li>";
  return [
    '<section class="escd-journey-safety" aria-label="Journey planner safety result">',
    "<h2>" + escapeHtml(view.validationText) + "</h2>",
    "<p><strong>Provider:</strong> " + escapeHtml(view.providerName) + "</p>",
    "<p><strong>Last checked:</strong> " + escapeHtml(view.lastCheckedTime || "Unavailable") + "</p>",
    "<p><strong>Route risk score:</strong> " + escapeHtml(view.routeRiskScore) + "</p>",
    "<p><strong>Source freshness:</strong> " + escapeHtml(view.sourceFreshness) + "</p>",
    "<h3>Affected alerts</h3><ul>" + alerts + "</ul>",
    "<p><strong>" + escapeHtml(view.aiSummaryLabel) + "</strong></p>",
    "<p>" + escapeHtml(view.summaryText) + "</p>",
    "<p>" + escapeHtml(view.advisoryText) + "</p>",
    "</section>"
  ].join("");
}

module.exports = {
  aiSummaryLabel,
  createJourneySafetyView,
  renderJourneySafetyHtml
};
