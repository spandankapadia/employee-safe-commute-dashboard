const VALID_STATUS = new Set(["Actual", "Exercise", "System", "Test", "Draft"]);
const VALID_MSG_TYPE = new Set(["Alert", "Update", "Cancel", "Ack", "Error"]);
const VALID_SCOPE = new Set(["Public", "Restricted", "Private"]);
const VALID_URGENCY = new Set(["Immediate", "Expected", "Future", "Past", "Unknown"]);
const VALID_SEVERITY = new Set(["Extreme", "Severe", "Moderate", "Minor", "Unknown"]);
const VALID_CERTAINTY = new Set(["Observed", "Likely", "Possible", "Unlikely", "Unknown"]);

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function parseTime(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : null;
}

function minutesSince(value, nowMs) {
  const time = parseTime(value);
  if (time === null) return null;
  return Math.max(0, Math.round((nowMs - time) / 60000));
}

function freshnessFor(alert, options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const liveMinutes = Number(options.liveMinutes || 10);
  const staleMinutes = Number(options.staleMinutes || 30);
  const expiresAt = parseTime(alert.expiresAt || alert.info && alert.info.expires);
  if (expiresAt !== null && expiresAt <= nowMs) return "expired";
  const basis = alert.verifiedAt || alert.publishedAt || alert.sent || alert.info && (alert.info.effective || alert.info.onset);
  const age = minutesSince(basis, nowMs);
  if (age === null) return "unavailable";
  if (age <= liveMinutes) return "live";
  if (age <= staleMinutes) return "stale";
  return "expired";
}

function requireField(errors, value, name) {
  if (!asText(value)) errors.push(name + " is required.");
}

function validateMember(errors, value, allowed, name) {
  const text = asText(value);
  if (text && !allowed.has(text)) errors.push(name + " has invalid value: " + text + ".");
}

function validateCapAlert(alert = {}, options = {}) {
  const errors = [];
  const warnings = [];
  const info = alert.info || {};

  requireField(errors, alert.identifier || alert.id || alert.alertId, "identifier");
  requireField(errors, alert.sender || alert.sourceName || alert.sourceId, "sender");
  requireField(errors, alert.sent || alert.publishedAt, "sent");
  requireField(errors, info.event || alert.eventType, "info.event");
  requireField(errors, info.urgency, "info.urgency");
  requireField(errors, info.severity, "info.severity");
  requireField(errors, info.certainty, "info.certainty");

  validateMember(errors, alert.status, VALID_STATUS, "status");
  validateMember(errors, alert.msgType, VALID_MSG_TYPE, "msgType");
  validateMember(errors, alert.scope, VALID_SCOPE, "scope");
  validateMember(errors, info.urgency, VALID_URGENCY, "info.urgency");
  validateMember(errors, info.severity, VALID_SEVERITY, "info.severity");
  validateMember(errors, info.certainty, VALID_CERTAINTY, "info.certainty");

  if (!alert.sourceName && !alert.sourceId) warnings.push("CAP alert has no named source metadata.");
  if (!alert.sourceUrl) warnings.push("CAP alert has no source URL.");
  if (!alert.verifiedAt) warnings.push("CAP alert has not been separately verified.");
  if (alert.msgType === "Cancel") warnings.push("CAP alert is a cancellation message and should not create active risk.");
  if (alert.status && alert.status !== "Actual") warnings.push("CAP alert is not an Actual production alert.");

  const freshnessStatus = freshnessFor(alert, options);
  if (freshnessStatus === "expired") warnings.push("CAP alert is expired and must not drive live commute status.");
  if (freshnessStatus === "unavailable") warnings.push("CAP alert freshness cannot be determined.");

  return Object.assign({}, alert, {
    isValid: errors.length === 0,
    validationErrors: errors,
    validationWarnings: warnings,
    freshnessStatus,
    dataAgeMinutes: minutesSince(alert.verifiedAt || alert.publishedAt || alert.sent, Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now())
  });
}

function validateCapAlerts(alerts = [], options = {}) {
  return (Array.isArray(alerts) ? alerts : []).map((alert) => validateCapAlert(alert, options));
}

module.exports = {
  freshnessFor,
  validateCapAlert,
  validateCapAlerts
};
