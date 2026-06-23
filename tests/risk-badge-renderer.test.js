const assert = require("node:assert/strict");
const { presentationFor, RISK_CLASSES } = require("../utils/renderRiskBadge");

assert.deepEqual(RISK_CLASSES, [
  "escd-risk-unavailable", "escd-risk-green", "escd-risk-amber", "escd-risk-red"
], "renderer exposes only the supported risk classes");

const unverifiedRed = presentationFor({ riskLevel: "red", riskLabel: "Emergency", verifiedOfficialData: false });
assert.equal(unverifiedRed.level, "unavailable", "unverified red data cannot render a red badge");
assert.match(unverifiedRed.warning, /verified official/i, "unavailable badge includes a source warning");

const verifiedRed = presentationFor({
  riskLevel: "red", riskLabel: "Emergency CAP alert", verifiedOfficialData: true,
  lastVerification: "2026-06-22T10:00:00Z"
});
assert.equal(verifiedRed.level, "red", "verified official red data can render red");

const missingVerificationTime = presentationFor({ riskLevel: "green", verifiedOfficialData: true });
assert.equal(missingVerificationTime.level, "unavailable", "missing verification time blocks green");

console.log("Risk badge renderer tests passed");
