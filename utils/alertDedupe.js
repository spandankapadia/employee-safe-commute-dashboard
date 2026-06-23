const { SEVERITY_RANK, normalizeAlert, normalizeAlerts } = require("./normalizeAlert");
const { applySeverityModel } = require("./severityModel");

function unique(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function strongestSeverity(alerts) {
  return alerts.reduce((best, alert) => {
    return (SEVERITY_RANK[alert.severity] || 0) > (SEVERITY_RANK[best] || 0) ? alert.severity : best;
  }, "green");
}

function strongestScore(alerts) {
  return alerts.reduce((best, alert) => {
    const score = Number(alert.severityScore);
    return Number.isFinite(score) && score > best ? score : best;
  }, 0);
}

function earliest(values) {
  return values
    .filter(Boolean)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0] || "";
}

function latest(values) {
  return values
    .filter(Boolean)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] || "";
}

function mergeMessages(alerts) {
  return unique(alerts.map((alert) => alert.message)).join(" | ");
}

function mergeSources(alerts) {
  return unique(alerts.map((alert) => alert.sourceName || alert.sourceId)).join(", ");
}

function mergeAlertGroup(alerts) {
  const group = alerts.filter(Boolean);
  const first = group[0];
  if (!first) return null;
  const sourceIds = unique(group.map((alert) => alert.sourceId));
  const sourceNames = unique(group.map((alert) => alert.sourceName));
  const sourceUrls = unique(group.map((alert) => alert.sourceUrl));
  const officialSourcePresent = group.some((alert) => alert.isOfficialSource === true);
  const confidenceRank = { fallback: 0, historical: 1, likely: 2, confirmed: 3 };
  const strongestConfidence = group.reduce((best, alert) => {
    return (confidenceRank[alert.confidence] || 0) > (confidenceRank[best] || 0) ? alert.confidence : best;
  }, "fallback");
  const evidenceTypes = unique(group.map((alert) => alert.evidenceType));
  const floodClassifications = unique(group.map((alert) => alert.floodClassification));
  const sourceFreshnessValues = unique(group.map((alert) => alert.sourceFreshness));
  const verificationStatuses = unique(group.map((alert) => alert.verificationStatus));

  return applySeverityModel({
    id: first.dedupeKey,
    city: first.city,
    locationName: first.locationName || first.normalizedLocation,
    normalizedLocation: first.normalizedLocation,
    eventType: first.eventType,
    severity: strongestSeverity(group),
    sourceId: sourceIds.join(","),
    sourceName: sourceNames.join(",") || mergeSources(group),
    sourceUrl: sourceUrls[0] || "",
    sourceCount: sourceIds.length || sourceNames.length || group.length,
    isOfficialSource: officialSourcePresent,
    confidence: strongestConfidence,
    confidenceReason: "Merged alert confidence is based on the strongest supporting source evidence.",
    evidenceType: evidenceTypes[0] || "",
    floodClassification: floodClassifications[0] || "",
    sourceFreshness: sourceFreshnessValues.includes("expired") ? "expired" : sourceFreshnessValues.includes("stale") ? "stale" : sourceFreshnessValues[0] || "",
    verificationStatus: verificationStatuses.includes("expired") ? "expired" : verificationStatuses.includes("stale") ? "stale" : verificationStatuses[0] || "",
    message: mergeMessages(group),
    publishedAt: earliest(group.map((alert) => alert.publishedAt)),
    verifiedAt: latest(group.map((alert) => alert.verifiedAt)),
    lastSeenAt: latest(group.map((alert) => alert.lastSeenAt || alert.verifiedAt || alert.publishedAt)),
    timeWindow: first.timeWindow,
    dedupeKey: first.dedupeKey,
    mergedCount: group.length,
    mergedSourceIds: sourceIds,
    mergedSourceNames: sourceNames,
    mergedSourceUrls: sourceUrls,
    severityScore: strongestScore(group)
  });
}

function dedupeAlerts(alerts = [], options = {}) {
  const normalized = (Array.isArray(alerts) ? alerts : []).map((alert) => {
    return alert && alert.dedupeKey ? alert : normalizeAlert(alert, options);
  });
  const groups = new Map();
  normalized.forEach((alert) => {
    if (!groups.has(alert.dedupeKey)) groups.set(alert.dedupeKey, []);
    groups.get(alert.dedupeKey).push(alert);
  });
  return Array.from(groups.values()).map(mergeAlertGroup).filter(Boolean);
}

function normalizeAndDedupeAlerts(alerts = [], options = {}) {
  return dedupeAlerts(normalizeAlerts(alerts, options), options);
}

module.exports = {
  dedupeAlerts,
  mergeAlertGroup,
  normalizeAndDedupeAlerts
};
