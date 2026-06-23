const SCORE_LABELS = {
  0: "Informational",
  1: "Low",
  2: "Moderate",
  3: "High",
  4: "Critical"
};

const DEFAULT_EXPIRY_MINUTES = {
  advisory: 60,
  closure: 30,
  "metro-delay": 30,
  "rail-delay": 30,
  safety: 240,
  social: 60,
  source: 60,
  storm: 60,
  ticker: 30,
  traffic: 30,
  transport: 30,
  waterlogging: 30,
  weather: 60
};

const CONFIDENCE_VALUES = new Set(["confirmed", "likely", "historical", "fallback"]);

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function clean(value) {
  return asText(value).toLowerCase();
}

function clampScore(value) {
  const score = Number(value);
  if (!Number.isFinite(score)) return 2;
  return Math.max(0, Math.min(4, Math.round(score)));
}

function scoreFromSeverity(value) {
  const text = clean(value);
  if (/critical|extreme|life|evacuat|emergency/.test(text)) return 4;
  if (/red|severe|high|closed|closure|halt|suspend/.test(text)) return 3;
  if (/amber|orange|yellow|moderate|medium|delay|caution|watch/.test(text)) return 2;
  if (/green|low|minor|normal|clear|ok/.test(text)) return 1;
  if (/info|notice|update/.test(text)) return 0;
  return 2;
}

function scoreFromContent(alert) {
  const text = clean([
    alert.eventType,
    alert.severity,
    alert.message,
    alert.locationName,
    alert.status,
    alert.sourceStatus,
    alert.sourceFreshness,
    alert.verificationStatus,
    alert.floodClassification
  ].join(" "));
  let score = scoreFromSeverity(alert.severity);
  if (/emergency|evacuat|life threatening|avoid travel|do not travel/.test(text)) score = Math.max(score, 4);
  if (/closure|closed|flood|waterlogging|storm|thunder|suspend|halt/.test(text)) score = Math.max(score, 3);
  if (/expired|unavailable|failed/.test(text)) score = Math.max(score, 3);
  if (/stale|unchanged|unverified|demo/.test(text)) score = Math.max(score, 2);
  if (/delay|divert|congestion|jam|slow|rail-delay|metro-delay/.test(text)) score = Math.max(score, 2);
  if (/normal|clear|minor/.test(text) && score < 2) score = Math.max(score, 1);
  return clampScore(score);
}

function sourceConfidence(alert) {
  const hasSource = Boolean(alert.sourceId || alert.sourceName);
  const hasVerification = Boolean(alert.verifiedAt);
  const hasUrl = Boolean(alert.sourceUrl);
  if (hasSource && hasVerification && hasUrl) return "high";
  if (hasSource && (hasVerification || hasUrl)) return "medium";
  return "low";
}

function isOfficialSource(alert) {
  if (alert.isOfficialSource === true) return true;
  const sourceType = clean(alert.sourceType);
  return /official|government|transport_operator/.test(sourceType);
}

function evidenceType(alert, official) {
  const text = clean([
    alert.evidenceType,
    alert.sourceFreshness,
    alert.verificationStatus,
    alert.status,
    alert.sourceStatus,
    alert.eventType,
    alert.sourceName
  ].join(" "));
  if (/fallback|demo|mock|sample/.test(text)) return "fallback_data";
  if (/historical|hotspot|pattern/.test(text)) return "historical_pattern";
  if (official && alert.verifiedAt) return "official_verified_source";
  if (alert.sourceId || alert.sourceName || alert.sourceUrl) return "source_metadata";
  return "fallback_data";
}

function confidenceFor(alert) {
  const explicit = clean(alert.confidence);
  const aiOnly = /(^|[^a-z])ai([^a-z]|$)|generated|llm/.test(clean([alert.eventType, alert.sourceType, alert.evidenceType].join(" ")));
  const explicitFallback = /fallback|demo|mock|sample/.test(clean([alert.evidenceType, alert.sourceFreshness, alert.verificationStatus, alert.status, alert.sourceStatus].join(" ")));
  if (CONFIDENCE_VALUES.has(explicit)) {
    if (aiOnly && explicit === "confirmed") return alert.sourceId || alert.sourceName || alert.sourceUrl || alert.sourceCount ? "likely" : "fallback";
    return explicit;
  }
  const official = isOfficialSource(alert);
  const evidence = evidenceType(alert, official);
  if (aiOnly) return alert.sourceId || alert.sourceName || alert.sourceUrl || alert.lastSeenAt || Number(alert.sourceCount) > 0 ? "likely" : "fallback";
  if (explicitFallback) return "fallback";
  if (evidence === "historical_pattern") return "historical";
  if (official && alert.verifiedAt && alert.sourceUrl) return "confirmed";
  if (Number(alert.sourceCount) > 1 && (alert.verifiedAt || alert.lastSeenAt)) return "likely";
  if (evidence === "fallback_data") return "fallback";
  if ((alert.sourceId || alert.sourceName || alert.sourceUrl) && (alert.verifiedAt || alert.lastSeenAt)) return "likely";
  return "fallback";
}

function confidenceReason(confidence, alert, official, evidence) {
  if (alert.confidenceReason) return alert.confidenceReason;
  if (confidence === "confirmed") return "Alert is backed by an official source with verification metadata.";
  if (confidence === "likely") return "Alert has source metadata but is not fully confirmed as official and current.";
  if (confidence === "historical") return "Alert is based on known historical patterns or recurring hotspot data.";
  if (evidence === "fallback_data") return "Alert lacks verified live source evidence and is treated as fallback data.";
  return official ? "Official-source metadata is present but verification is incomplete." : "Source evidence is incomplete.";
}

function sourceCount(alert) {
  if (alert.sourceCount !== "" && alert.sourceCount !== null && alert.sourceCount !== undefined && Number.isFinite(Number(alert.sourceCount))) return Math.max(0, Math.round(Number(alert.sourceCount)));
  if (Array.isArray(alert.supportingSources)) return alert.supportingSources.length;
  if (Array.isArray(alert.mergedSourceIds)) return alert.mergedSourceIds.length;
  return alert.sourceId || alert.sourceName || alert.sourceUrl ? 1 : 0;
}

function recommendedAction(score) {
  if (score >= 4) return "Avoid non-essential travel. Follow official advisories and use work-from-home or delay commute where possible.";
  if (score === 3) return "Use caution, allow extra time, avoid affected locations, and verify official sources before travel.";
  if (score === 2) return "Expect delays. Check weather, traffic, and transport sources before leaving.";
  if (score === 1) return "Normal commute possible with routine source checks before travel.";
  return "Informational update. No immediate commute action required.";
}

function severityReason(score, alert) {
  const type = alert.eventType || "advisory";
  if (score >= 4) return "Critical commute impact detected from alert type, severity, or message content.";
  if (score === 3) return "High disruption risk detected for " + type + ".";
  if (score === 2) return "Moderate commute disruption possible for " + type + ".";
  if (score === 1) return "Low commute impact indicated by source data.";
  return "Informational source update with no direct commute disruption.";
}

function expiryFor(alert, computedAt) {
  if (alert.expiresAt) return alert.expiresAt;
  const basis = Date.parse(alert.publishedAt || alert.verifiedAt || computedAt);
  if (!Number.isFinite(basis)) return "";
  const minutes = DEFAULT_EXPIRY_MINUTES[alert.eventType] || DEFAULT_EXPIRY_MINUTES.advisory;
  return new Date(basis + minutes * 60000).toISOString();
}

function applySeverityModel(alert, options = {}) {
  const computedAt = options.computedAt || new Date().toISOString();
  const official = isOfficialSource(alert);
  const evidence = evidenceType(alert, official);
  const confidence = confidenceFor(alert);
  const expiresAt = expiryFor(alert, computedAt);
  const severityScore = clampScore(
    Object.prototype.hasOwnProperty.call(alert, "severityScore")
      ? alert.severityScore
      : scoreFromContent(alert)
  );
  return Object.assign({}, alert, {
    confidence,
    confidenceReason: confidenceReason(confidence, alert, official, evidence),
    evidenceType: alert.evidenceType || evidence,
    sourceCount: sourceCount(alert),
    isOfficialSource: official,
    verifiedAt: alert.verifiedAt || "",
    expiresAt,
    lastSeenAt: alert.lastSeenAt || alert.verifiedAt || alert.publishedAt || computedAt,
    severityScore,
    severityLabel: alert.severityLabel || SCORE_LABELS[severityScore],
    severityReason: alert.severityReason || severityReason(severityScore, alert),
    recommendedAction: alert.recommendedAction || recommendedAction(severityScore),
    sourceConfidence: alert.sourceConfidence || sourceConfidence(alert),
    computedAt: alert.computedAt || computedAt
  });
}

module.exports = {
  CONFIDENCE_VALUES,
  SCORE_LABELS,
  applySeverityModel,
  clampScore,
  confidenceFor,
  confidenceReason,
  evidenceType,
  isOfficialSource,
  recommendedAction,
  scoreFromContent,
  scoreFromSeverity,
  severityReason,
  sourceConfidence,
  sourceCount
};
