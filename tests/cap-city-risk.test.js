const assert = require("node:assert/strict");
const { clearCapCache, writeCapCache } = require("../utils/capCache");
const { getCityRisk } = require("../api/cap/city-risk");

async function run() {
  const nowMs = Date.parse("2026-06-22T10:00:00Z");
  clearCapCache();
  let risk = await getCityRisk("mumbai", { nowMs, memoryOnly: true });
  assert.equal(risk.riskLevel, "unavailable", "missing cache cannot produce a reassuring risk");

  writeCapCache("mumbai", {
    status: "success", checkedAt: "2026-06-22T09:59:00Z", alerts: [], errors: [],
    sourceHealth: [{ sourceId: "sachet-india", status: "live", lastSuccessfulFetch: "2026-06-22T09:59:00Z", lastVerifiedAt: "2026-06-22T09:59:00Z" }]
  }, nowMs);
  risk = await getCityRisk("mumbai", { nowMs, memoryOnly: true });
  assert.equal(risk.riskLabel, "No active CAP alert", "fresh verified empty feed is described narrowly");

  risk = await getCityRisk("mumbai", { nowMs: Date.parse("2026-06-22T10:15:00Z"), memoryOnly: true });
  assert.equal(risk.riskLevel, "amber", "stale cache cannot show green");

  risk = await getCityRisk("mumbai", { nowMs: Date.parse("2026-06-22T10:40:00Z"), memoryOnly: true });
  assert.equal(risk.riskLevel, "unavailable", "expired cache blocks city risk");

  writeCapCache("delhi", {
    status: "success", checkedAt: "2026-06-22T09:59:00Z", alerts: [], errors: [],
    sourceHealth: [{ sourceId: "sachet-india", status: "live", lastSuccessfulFetch: "2026-06-22T09:59:00Z" }]
  }, nowMs);
  risk = await getCityRisk("delhi", { nowMs, memoryOnly: true });
  assert.equal(risk.riskLevel, "unavailable", "fresh but unverified source data cannot produce a color risk");
  assert.equal(risk.verifiedOfficialData, false, "official verification gate is explicit");
}

run().then(() => console.log("CAP city risk tests passed")).catch((error) => {
  console.error(error);
  process.exit(1);
});
