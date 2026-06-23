function escapeHtml(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch (_error) {
    return "";
  }
}

function renderCapAlert(alert = {}) {
  const status = alert.freshnessStatus || "unavailable";
  const sourceUrl = safeUrl(alert.sourceUrl);
  const source = sourceUrl
    ? "<a href=\"" + escapeHtml(sourceUrl) + "\" target=\"_blank\" rel=\"noopener noreferrer\">" + escapeHtml(alert.sourceName || "Official source") + "</a>"
    : escapeHtml(alert.sourceName || "Source unavailable");
  const warnings = (alert.validationWarnings || []).concat(alert.validationErrors || []);
  return [
    "<article class=\"cap-alert cap-alert-" + escapeHtml(status) + "\" data-cap-alert-id=\"" + escapeHtml(alert.alertId || alert.id || "") + "\">",
    "<header>",
    "<strong>" + escapeHtml(alert.severityScore + " - " + (alert.severityLabel || "Alert")) + "</strong>",
    "<span>" + escapeHtml(alert.eventType || "advisory") + " | " + escapeHtml(alert.locationName || alert.normalizedLocation || "Unknown location") + "</span>",
    "</header>",
    "<p>" + escapeHtml(alert.message || "CAP alert details unavailable.") + "</p>",
    "<p><strong>Action:</strong> " + escapeHtml(alert.recommendedAction || "Verify official sources before travel.") + "</p>",
    "<dl>",
    "<dt>Freshness</dt><dd>" + escapeHtml(status) + "</dd>",
    "<dt>Source</dt><dd>" + source + "</dd>",
    "<dt>Verified</dt><dd>" + escapeHtml(alert.verifiedAt || "Not verified") + "</dd>",
    "<dt>Expires</dt><dd>" + escapeHtml(alert.expiresAt || "Not available") + "</dd>",
    "<dt>Confidence</dt><dd>" + escapeHtml(alert.confidence || "fallback") + " | " + escapeHtml(alert.sourceConfidence || "low") + "</dd>",
    "</dl>",
    warnings.length ? "<p class=\"cap-alert-warning\">" + escapeHtml(warnings.join(" ")) + "</p>" : "",
    "</article>"
  ].join("");
}

function renderCapAlerts(alerts = []) {
  return (Array.isArray(alerts) ? alerts : []).map(renderCapAlert).join("");
}

module.exports = {
  renderCapAlert,
  renderCapAlerts
};
