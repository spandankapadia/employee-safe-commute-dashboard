const { createCap4fBundle } = require("../models/cap4f");
const { isOfficialCapSource } = require("./sourceRegistry");

const RISK_LABELS = Object.freeze({ 0: "normal", 1: "caution", 2: "delay", 3: "avoid", 4: "emergency" });
const SEVERITY_WEIGHTS = Object.freeze({ extreme: 4, severe: 3, moderate: 2, minor: 1, unknown: 0 });
const URGENCY_WEIGHTS = Object.freeze({ immediate: 1, expected: 0, future: -1, past: -1, unknown: 0 });
const CERTAINTY_WEIGHTS = Object.freeze({ observed: 0, likely: 0, possible: -1, unlikely: -2, unknown: 0 });

function lower(value) {
  return String(value === null || value === undefined ? "" : value).trim().toLowerCase();
}

function weightFor(table, value) {
  const key = lower(value);
  return key && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null;
}

function baseSeverityScore(severity) {
  return weightFor(SEVERITY_WEIGHTS, severity);
}

function validationFor(bundle, nowMs = Date.now()) {
  const core = bundle.alertCore || {};
  const info = bundle.alertInfo || {};
  const source = bundle.sourceMetadata || {};
  const required = {
    identifier: core.identifier, sender: core.sender, sentAt: core.sentAt, status: core.status,
    messageType: core.messageType, scope: core.scope, event: info.event, urgency: info.urgency,
    severity: info.severity, certainty: info.certainty, expiresAt: info.expiresAt
  };
  const missing = Object.keys(required).filter((field) => !required[field]);
  const expiry = Date.parse(info.expiresAt || "");
  const expired = Number.isFinite(expiry) && expiry <= nowMs;
  const cityMismatch = bundle.verificationMetadata && bundle.verificationMetadata.cityMatch !== true;
  const unofficial = source.official !== true || !isOfficialCapSource(source.sourceKey);
  const failures = missing.slice();
  if (expired) failures.push("expired");
  if (cityMismatch) failures.push("city-mismatch-or-unresolved");
  if (unofficial) failures.push("source-not-official");
  return { valid: failures.length === 0, missing, expired, cityMismatch, unofficial, failures };
}

function confidenceFor(certainty, valid) {
  if (!valid) return "low";
  const value = lower(certainty);
  if (value === "observed") return "confirmed";
  if (value === "likely") return "likely";
  return "low";
}

function levelFor(score) {
  if (score === null) return "unavailable";
  if (score >= 3) return "red";
  if (score === 2) return "amber";
  return "green";
}

function unavailableReason(validation, info, weights) {
  if (validation.expired) return "CAP alert is expired and cannot be used for current risk.";
  if (validation.cityMismatch) return "CAP alert area does not explicitly match the requested city.";
  if (validation.unofficial) return "CAP source is not verified as official.";
  if (validation.missing.length) return "CAP scoring unavailable; missing fields: " + validation.missing.join(", ") + ".";
  if (weights.severityWeight === null || weights.urgencyWeight === null || weights.certaintyWeight === null) {
    return "CAP scoring unavailable because a severity, urgency, or certainty value is unsupported.";
  }
  if (lower(info.severity) === "unknown") return "CAP severity is Unknown, so a commute risk level cannot be asserted.";
  return "CAP scoring unavailable because the alert did not pass safety validation.";
}

function scoreReason(info, weights, score) {
  return "CAP severity " + info.severity + " (" + weights.severityWeight + "), urgency " + info.urgency +
    " (" + weights.urgencyWeight + "), and certainty " + info.certainty + " (" +
    weights.certaintyWeight + ") produced risk score " + score + ".";
}

function scoreCapAlert(input = {}, options = {}) {
  const bundle = createCap4fBundle(input);
  const core = bundle.alertCore;
  const info = bundle.alertInfo;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const scoredAt = options.scoredAt || new Date(nowMs).toISOString();
  const validation = validationFor(bundle, nowMs);
  const weights = {
    severityWeight: weightFor(SEVERITY_WEIGHTS, info.severity),
    urgencyWeight: weightFor(URGENCY_WEIGHTS, info.urgency),
    certaintyWeight: weightFor(CERTAINTY_WEIGHTS, info.certainty)
  };
  const hasWeights = Object.values(weights).every((value) => value !== null);
  const usableSeverity = lower(info.severity) !== "unknown";
  const isActualAlert = lower(core.status) === "actual" && lower(core.messageType) !== "cancel";
  const scoreable = validation.valid && hasWeights && usableSeverity && isActualAlert;
  const score = scoreable
    ? Math.max(0, Math.min(4, weights.severityWeight + weights.urgencyWeight + weights.certaintyWeight))
    : null;
  const riskLevel = levelFor(score);
  const riskReason = scoreable
    ? scoreReason(info, weights, score)
    : !isActualAlert
      ? "Only current CAP Actual alerts can receive a commute risk score."
      : unavailableReason(validation, info, weights);
  const confidence = confidenceFor(info.certainty, scoreable);
  const verificationStatus = validation.expired ? "expired" : scoreable ? "verified" : "unverified";
  const verifiedAt = scoreable ? (options.verifiedAt || scoredAt) : null;

  return createCap4fBundle(Object.assign({}, bundle, {
    verificationMetadata: Object.assign({}, bundle.verificationMetadata, {
      verificationStatus, confidence, verifiedAt,
      sourceStatus: scoreable ? "verified-official" : bundle.verificationMetadata.sourceStatus,
      validationFailures: validation.failures.length ? validation.failures : null
    }),
    displayModel: Object.assign({}, bundle.displayModel, weights, {
      riskScore: score,
      riskLevel,
      riskLabel: score === null ? "unavailable" : RISK_LABELS[score],
      riskReason,
      scoredAt,
      verificationStatus,
      confidence
    })
  }));
}

function scoreCapAlerts(alerts = [], options = {}) {
  return (Array.isArray(alerts) ? alerts : []).map((alert) => scoreCapAlert(alert, options));
}

module.exports = {
  CERTAINTY_WEIGHTS,
  RISK_LABELS,
  SEVERITY_WEIGHTS,
  URGENCY_WEIGHTS,
  baseSeverityScore,
  levelFor,
  scoreCapAlert,
  scoreCapAlerts,
  validationFor
};
