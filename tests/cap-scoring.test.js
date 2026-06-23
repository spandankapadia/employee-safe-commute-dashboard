const assert = require("node:assert/strict");
const { createCap4fBundle } = require("../models/cap4f");
const { scoreCapAlert } = require("../utils/scoreCapAlert");

const nowMs = Date.parse("2026-06-22T10:00:00Z");

function alertFor(overrides = {}) {
  const sourceKey = overrides.sourceKey || "sachet-india";
  return createCap4fBundle({
    alertCore: {
      alertId: "alert-1", identifier: "cap-score-1", sender: "sachet", sentAt: "2026-06-22T09:55:00Z",
      status: "Actual", messageType: "Alert", scope: "Public", sourceKey
    },
    alertInfo: {
      infoId: "info-1", alertId: "alert-1", event: "Weather alert",
      severity: overrides.severity || "Moderate", urgency: overrides.urgency || "Expected",
      certainty: overrides.certainty || "Likely", expiresAt: overrides.expiresAt || "2026-06-22T11:00:00Z"
    },
    sourceMetadata: {
      sourceKey, rawSourceId: sourceKey, sourceName: overrides.sourceName || "SACHET National Disaster Alert Portal",
      sourceUrl: overrides.sourceUrl || "https://sachet.ndma.gov.in/CapFeed",
      official: overrides.official !== undefined ? overrides.official : true, city: "mumbai"
    },
    verificationMetadata: {
      verificationId: "verify-1", infoId: "info-1", alertId: "alert-1", cityMatch: true,
      expiresAt: overrides.expiresAt || "2026-06-22T11:00:00Z"
    },
    displayModel: { displayId: "info-1", infoId: "info-1", alertId: "alert-1", city: "mumbai" }
  });
}

function score(overrides) {
  return scoreCapAlert(alertFor(overrides), { nowMs }).displayModel;
}

assert.equal(score({ severity: "Extreme", urgency: "Immediate", certainty: "Observed" }).riskLevel, "red", "Extreme + Immediate + Observed is Red");
assert.equal(score({ severity: "Severe", urgency: "Expected", certainty: "Likely" }).riskLevel, "red", "Severe + Expected + Likely follows score threshold");
assert.equal(score({ severity: "Moderate", urgency: "Expected", certainty: "Likely" }).riskLevel, "amber", "Moderate is Amber");
assert.equal(score({ severity: "Minor", urgency: "Expected", certainty: "Likely" }).riskLevel, "green", "Minor is Green");
assert.equal(score({ expiresAt: "2026-06-22T09:59:00Z" }).riskLevel, "unavailable", "expired alert is Unavailable");
assert.equal(score({ official: false }).riskLevel, "unavailable", "missing official source is Unavailable");

const aiOnly = scoreCapAlert(alertFor({
  sourceKey: "ai-summary", sourceName: "Generated summary", sourceUrl: "https://example.invalid/ai", official: true,
  severity: "Extreme", urgency: "Immediate", certainty: "Observed"
}), { nowMs }).displayModel;
assert.equal(aiOnly.riskScore, null, "AI-only alert cannot set a numeric risk");
assert.equal(aiOnly.riskLevel, "unavailable", "AI-only alert is Unavailable even if it claims official status");

console.log("CAP scoring tests passed");
