const { createCap4fBundle } = require("../models/cap4f");

function keyFor(input) {
  const bundle = createCap4fBundle(input);
  return bundle.alertInfo.infoId || [
    bundle.alertCore.sourceKey, bundle.alertCore.identifier, bundle.alertInfo.language,
    bundle.alertInfo.event, bundle.alertInfo.effectiveAt, bundle.displayModel.areaDescription
  ].filter(Boolean).join("|");
}

function preferred(left, right) {
  const leftRisk = Number(left.displayModel.riskScore || 0);
  const rightRisk = Number(right.displayModel.riskScore || 0);
  if (leftRisk !== rightRisk) return rightRisk > leftRisk ? right : left;
  const leftSent = Date.parse(left.alertCore.sentAt || "") || 0;
  const rightSent = Date.parse(right.alertCore.sentAt || "") || 0;
  return rightSent > leftSent ? right : left;
}

function dedupeCapAlerts(alerts = []) {
  const groups = new Map();
  (Array.isArray(alerts) ? alerts : []).forEach((input) => {
    const bundle = createCap4fBundle(input);
    const key = keyFor(bundle);
    if (!key) return;
    groups.set(key, groups.has(key) ? preferred(groups.get(key), bundle) : bundle);
  });
  return Array.from(groups.values()).map(createCap4fBundle);
}

module.exports = { dedupeCapAlerts, keyFor };
