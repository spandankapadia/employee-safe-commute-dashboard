const SCORE_LABELS = {
  0: "Informational",
  1: "Low",
  2: "Moderate",
  3: "High",
  4: "Critical"
};

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function scoreFromCapSeverity(severity) {
  if (severity === "Extreme") return 4;
  if (severity === "Severe") return 3;
  if (severity === "Moderate") return 2;
  if (severity === "Minor") return 1;
  return 0;
}

function confidenceFromCertainty(certainty) {
  if (certainty === "Observed") return "confirmed";
  if (certainty === "Likely") return "likely";
  if (certainty === "Possible" || certainty === "Unlikely") return "likely";
  return "fallback";
}

function sourceConfidence(alert) {
  if (alert.sourceName && alert.sourceUrl && alert.verifiedAt && alert.freshnessStatus === "live") return "high";
  if ((alert.sourceName || alert.sourceId) && (alert.sourceUrl || alert.verifiedAt)) return "medium";
  return "low";
}

function actionFor(score, freshnessStatus) {
  if (freshnessStatus === "expired" || freshnessStatus === "unavailable") {
    return "Do not use this CAP alert as live guidance. Verify official sources before travel.";
  }
  if (score >= 4) return "Avoid non-essential travel. Follow official alerts and emergency instructions.";
  if (score === 3) return "Use caution, avoid affected areas, and verify official sources before travel.";
  if (score === 2) return "Expect possible disruption. Check weather, traffic, and transport before leaving.";
  if (score === 1) return "Normal commute may be possible with routine source checks.";
  return "Informational alert. No immediate commute action indicated.";
}

function reasonFor(alert, score) {
  const info = alert.info || {};
  if (alert.freshnessStatus === "expired") return "CAP alert is expired and cannot be used as live commute guidance.";
  if (alert.freshnessStatus === "unavailable") return "CAP alert freshness is unavailable.";
  if (score >= 4) return "CAP severity is Extreme or urgency/certainty indicates critical impact.";
  if (score === 3) return "CAP severity indicates high commute disruption risk.";
  if (score === 2) return "CAP alert indicates moderate disruption or partial confidence.";
  if (score === 1) return "CAP alert indicates minor impact.";
  return "CAP alert is informational or lacks severity evidence.";
}

function capRiskScore(alert = {}, options = {}) {
  const info = alert.info || {};
  let score = scoreFromCapSeverity(info.severity);
  if (info.urgency === "Immediate" && score > 0) score = Math.min(4, score + 1);
  if (info.certainty === "Observed" && score >= 3) score = Math.min(4, score + 1);
  if (info.certainty === "Unlikely" && score > 0) score = Math.max(1, score - 1);
  if (alert.msgType === "Cancel" || alert.status !== "Actual") score = 0;
  if (alert.freshnessStatus === "expired" || alert.freshnessStatus === "unavailable") score = Math.max(0, Math.min(score, 2));
  const severityScore = Math.max(0, Math.min(4, Math.round(Number(options.overrideScore ?? score))));
  const confidence = alert.status !== "Actual" || alert.msgType === "Cancel" || alert.freshnessStatus === "expired" || alert.freshnessStatus === "unavailable"
    ? "fallback"
    : confidenceFromCertainty(info.certainty);

  return Object.assign({}, alert, {
    severityScore,
    severityLabel: SCORE_LABELS[severityScore],
    severityReason: reasonFor(alert, severityScore),
    recommendedAction: actionFor(severityScore, alert.freshnessStatus),
    confidence,
    confidenceReason: confidence === "confirmed"
      ? "CAP certainty is Observed and the alert is fresh enough to use."
      : confidence === "likely"
        ? "CAP certainty is not fully observed or source freshness is limited."
        : "CAP alert cannot be treated as confirmed live guidance.",
    sourceConfidence: sourceConfidence(alert),
    computedAt: asText(options.computedAt || new Date().toISOString())
  });
}

function scoreCapAlerts(alerts = [], options = {}) {
  return (Array.isArray(alerts) ? alerts : []).map((alert) => capRiskScore(alert, options));
}

module.exports = {
  SCORE_LABELS,
  capRiskScore,
  scoreCapAlerts
};
