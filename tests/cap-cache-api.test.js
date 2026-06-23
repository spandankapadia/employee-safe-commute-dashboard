const assert = require("node:assert/strict");
const { createCapAlert } = require("../models/capAlert");
const { clearCapCache, writeCapCache } = require("../utils/capCache");
const { getCachedAlerts, isActiveCapAlert } = require("../api/cap/alerts");
const { getSourceHealth } = require("../api/source-health");

async function run() {
  clearCapCache();
  const nowMs = Date.parse("2026-06-22T10:00:00.000Z");
  const emergency = createCapAlert({
    id: "emergency-1",
    source: "sachet-india",
    sourceName: "SACHET National Disaster Alert Portal",
    sender: "sachet",
    sentAt: "2026-06-22T09:58:00.000Z",
    expiresAt: "2026-06-22T11:00:00.000Z",
    status: "Actual",
    messageType: "Alert",
    scope: "Public",
    event: "Emergency",
    urgency: "Immediate",
    severity: "Extreme",
    certainty: "Observed",
    headline: "Emergency alert",
    city: "mumbai",
    riskScore: 4,
    confidence: "confirmed",
    verificationStatus: "verified"
  });

  writeCapCache("mumbai", {
    status: "success",
    checkedAt: "2026-06-22T09:59:00.000Z",
    alerts: [emergency],
    sourceHealth: [{
      sourceId: "sachet-india",
      sourceName: "SACHET National Disaster Alert Portal",
      status: "live",
      lastCheckedAt: "2026-06-22T09:59:00.000Z",
      lastSuccessfulFetch: "2026-06-22T09:59:00.000Z",
      warnings: []
    }],
    errors: [],
    errorMessage: null
  }, nowMs);

  const alerts = await getCachedAlerts("mumbai", { nowMs, memoryOnly: true });
  assert.equal(alerts.activeAlerts.length, 1, "verified unexpired risk-4 alert is active");
  assert.equal(isActiveCapAlert(emergency, nowMs), true, "emergency active gate");
  assert.equal(isActiveCapAlert(createCapAlert(Object.assign({}, emergency, { verificationStatus: "unverified" })), nowMs), false, "unverified emergency hidden");
  assert.equal(isActiveCapAlert(createCapAlert(Object.assign({}, emergency, { expiresAt: "2026-06-22T09:00:00.000Z" })), nowMs), false, "expired emergency hidden");

  const fresh = await getSourceHealth("mumbai", { nowMs, memoryOnly: true });
  assert.equal(fresh.status, "fresh", "cache under ten minutes is fresh");
  assert.equal(fresh.cacheAgeMinutes, 1, "cache age exposed");

  const stale = await getSourceHealth("mumbai", { nowMs: Date.parse("2026-06-22T10:15:00.000Z"), memoryOnly: true });
  assert.equal(stale.status, "stale", "cache between ten and thirty minutes is stale");
  const expired = await getSourceHealth("mumbai", { nowMs: Date.parse("2026-06-22T10:40:00.000Z"), memoryOnly: true });
  assert.equal(expired.status, "expired", "cache older than thirty minutes is expired");

  writeCapCache("delhi", {
    status: "success",
    checkedAt: "2026-06-22T09:59:00.000Z",
    alerts: [],
    sourceHealth: [{ sourceId: "sachet-india", sourceName: "SACHET", status: "live", lastSuccessfulFetch: "2026-06-22T09:59:00.000Z", warnings: ["RSS item missing embedded CAP payload."] }]
  }, nowMs);
  const warning = await getSourceHealth("delhi", { nowMs, memoryOnly: true });
  assert.equal(warning.status, "parser-warning", "parser warnings remain visible");

  writeCapCache("mumbai", {
    status: "failed",
    checkedAt: "2026-06-22T10:01:00.000Z",
    alerts: [],
    sourceHealth: [{ sourceId: "sachet-india", status: "failed", errorMessage: "Timeout" }],
    errorMessage: "SACHET CAP data is unavailable."
  }, nowMs + 60000);
  const preserved = await getCachedAlerts("mumbai", { nowMs: nowMs + 60000, memoryOnly: true });
  assert.equal(preserved.alerts.length, 1, "failed refresh preserves last successful alerts");
  const failedHealth = await getSourceHealth("mumbai", { nowMs: nowMs + 60000, memoryOnly: true });
  assert.equal(failedHealth.status, "stale", "failed refresh downgrades retained cache instead of presenting it as live");

  clearCapCache();
  const empty = await getCachedAlerts("bengaluru", { nowMs, memoryOnly: true });
  assert.equal(empty.message, "Live advisory unavailable. Verify official sources before travel.", "missing cache fails visibly");
  assert.equal(empty.cacheStatus, "unavailable", "missing cache status is explicit");
}

run()
  .then(() => console.log("CAP cache API tests passed"))
  .catch((error) => { console.error(error); process.exit(1); });
