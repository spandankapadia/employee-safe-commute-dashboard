function confidenceRank(value) {
  return { fallback: 0, historical: 1, likely: 2, confirmed: 3 }[String(value || "fallback")] || 0;
}

function riskLabel(score) {
  if (score >= 3) return { riskLevel: "red", riskLabel: "Red", recommendedAction: "Avoid non-essential travel or delay the journey until verified sources improve." };
  if (score >= 2) return { riskLevel: "amber", riskLabel: "Amber", recommendedAction: "Use caution, allow extra time, and keep a backup route." };
  return { riskLevel: "green", riskLabel: "Green", recommendedAction: "Normal commute is possible with routine source checks before leaving." };
}

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function routeBaseScore(route = {}) {
  if (route.status === "unavailable" || route.status === "failed") return 3;
  if (route.isClosed || route.blocked) return 4;
  const delay = Number(route.delayMinutes || route.delay_min || 0);
  if (delay >= 45) return 3;
  if (delay >= 15) return 2;
  return 1;
}

function alertScore(alert) {
  const score = Number(alert && alert.severityScore);
  if (!Number.isFinite(score)) return 2;
  if (String(alert.confidence) === "confirmed") return Math.min(4, Math.max(score, 3));
  if (String(alert.confidence) === "fallback") return Math.max(2, Math.min(score, 3));
  if (String(alert.confidence) === "historical") return Math.max(2, Math.min(score, 2));
  return score;
}

function routeConfidence(alerts = [], sourceStatus = "unavailable") {
  if (sourceStatus === "unavailable" || sourceStatus === "expired") return "fallback";
  const ranks = alerts.map((alert) => confidenceRank(alert.confidence));
  if (!ranks.length) return sourceStatus === "live" ? "likely" : "fallback";
  if (alerts.some((alert) => alert.confidence === "fallback")) return "fallback";
  const best = Math.max(...ranks);
  if (best >= 3 && sourceStatus === "live") return "confirmed";
  if (best >= 2 || sourceStatus === "stale") return "likely";
  if (best === 1) return "historical";
  return "fallback";
}

function isExpiredSource(sourceHealth) {
  if (!sourceHealth) return false;
  if (Array.isArray(sourceHealth)) {
    return sourceHealth.some((source) => isExpiredSource(source));
  }
  return ["expired", "unavailable", "failed"].includes(String(sourceHealth.status || sourceHealth.verificationStatus || "").toLowerCase());
}

function sourceHealthSummary(route, options, affectedAlerts = []) {
  const sourceHealth = options.sourceHealth || route.sourceHealth || [];
  let status = options.sourceStatus || route.sourceStatus || (Array.isArray(sourceHealth) && sourceHealth.length ? "live" : "unavailable");
  const staleAlert = affectedAlerts.some((alert) => {
    return ["stale", "unchanged"].includes(String(alert.sourceFreshness || alert.verificationStatus || alert.status || "").toLowerCase());
  });
  if (status === "live" && staleAlert) status = "stale";
  return {
    status,
    sources: sourceHealth,
    expired: status === "expired" || isExpiredSource(sourceHealth),
    unavailable: status === "unavailable" || status === "failed",
    stale: status === "stale",
    message: status === "live" ? "Route source data is current." : "Route source data is limited; verify official sources before travel."
  };
}

function blockedSegments(route, alerts) {
  const fromRoute = Array.isArray(route.blockedSegments) ? route.blockedSegments : [];
  const fromAlerts = alerts.filter((alert) => {
    const words = [alert.eventType, alert.severity, alert.message].map(asText).join(" ").toLowerCase();
    return alert.confidence === "confirmed" && /closure|closed|blocked|suspend|halt|flooding reported|active flooding/.test(words);
  }).map((alert) => ({
    locationName: alert.locationName || alert.normalizedLocation || "Affected segment",
    reason: alert.message,
    confidence: alert.confidence,
    severityScore: alert.severityScore
  }));
  return fromRoute.concat(fromAlerts);
}

function floodRisk(alerts) {
  const floodAlerts = alerts.filter((alert) => alert.floodClassification || /flood|waterlog/.test([alert.eventType, alert.message].map(asText).join(" ").toLowerCase()));
  if (!floodAlerts.length) {
    return {
      status: "none_detected",
      severityScore: 0,
      confidence: "fallback",
      classifications: []
    };
  }
  const score = Math.max(...floodAlerts.map(alertScore));
  const classifications = Array.from(new Set(floodAlerts.map((alert) => alert.floodClassification || "unclassified flood risk").filter(Boolean)));
  return {
    status: classifications.includes("confirmed live flooding") ? "confirmed_live_flooding" : classifications.includes("likely risk from rain/source signals") ? "likely_flood_risk" : classifications.includes("historical flood-prone location") ? "historical_hotspot" : "fallback_estimate",
    severityScore: score,
    confidence: routeConfidence(floodAlerts, "live"),
    classifications,
    alerts: floodAlerts
  };
}

function transportDisruption(alerts) {
  const transportAlerts = alerts.filter((alert) => /transport|rail|metro|train|bus|closure/.test([alert.eventType, alert.message].map(asText).join(" ").toLowerCase()));
  if (!transportAlerts.length) {
    return {
      status: "none_detected",
      severityScore: 0,
      confidence: "fallback",
      alerts: []
    };
  }
  const score = Math.max(...transportAlerts.map(alertScore));
  return {
    status: score >= 3 ? "major_disruption" : "delays_possible",
    severityScore: score,
    confidence: routeConfidence(transportAlerts, "live"),
    alerts: transportAlerts
  };
}

function scoreRoute(route = {}, options = {}) {
  const affectedAlerts = route.alertOverlay && Array.isArray(route.alertOverlay.affectedAlerts)
    ? route.alertOverlay.affectedAlerts
    : Array.isArray(options.affectedAlerts) ? options.affectedAlerts : [];
  const health = sourceHealthSummary(route, options, affectedAlerts);
  const sourceStatus = health.status;
  const blocked = blockedSegments(route, affectedAlerts);
  const flood = floodRisk(affectedAlerts);
  const transport = transportDisruption(affectedAlerts);
  const scores = [routeBaseScore(route), flood.severityScore, transport.severityScore].concat(affectedAlerts.map(alertScore));
  let severityScore = Math.max(...scores);
  if (blocked.length) severityScore = Math.max(severityScore, 3);
  if (health.expired) severityScore = Math.max(severityScore, 3);
  if (health.unavailable) severityScore = Math.max(severityScore, 2);
  if (affectedAlerts.some((alert) => alert.confidence === "fallback")) severityScore = Math.max(severityScore, 2);
  const label = riskLabel(severityScore);
  return Object.assign({}, label, {
    routeId: route.id || "",
    duration: Number(route.durationMinutes || route.duration || 0),
    distance: Number(route.distanceKm || route.distance || 0),
    mode: route.mode || options.mode || "",
    affectedAlerts,
    blockedSegments: blocked,
    floodRisk: flood,
    transportDisruption: transport,
    severityScore,
    confidence: routeConfidence(affectedAlerts, sourceStatus),
    sourceHealth: health,
    affectedAlertCount: affectedAlerts.length,
    sourceStatus,
    reason: affectedAlerts.length
      ? "Route intersects alert areas with commute impact."
      : sourceStatus === "live" ? "No matching route alerts found in verified current sources." : "Route source confidence is limited.",
    scoredAt: options.scoredAt || new Date().toISOString()
  });
}

function rankRoutes(routes = [], options = {}) {
  return (Array.isArray(routes) ? routes : []).map((route) => {
    const risk = scoreRoute(route, options);
    return Object.assign({}, route, {
      duration: risk.duration,
      distance: risk.distance,
      mode: risk.mode || route.mode,
      affectedAlerts: risk.affectedAlerts,
      blockedSegments: risk.blockedSegments,
      floodRisk: risk.floodRisk,
      transportDisruption: risk.transportDisruption,
      severityScore: risk.severityScore,
      confidence: risk.confidence,
      sourceHealth: risk.sourceHealth,
      routeRisk: risk
    });
  }).sort((a, b) => {
    return a.routeRisk.severityScore - b.routeRisk.severityScore || Number(a.durationMinutes || 0) - Number(b.durationMinutes || 0);
  });
}

module.exports = {
  rankRoutes,
  routeBaseScore,
  routeConfidence,
  scoreRoute,
  transportDisruption,
  floodRisk
};
