const assert = require("node:assert/strict");
const {
  CAP_COLLECTION, HEALTH_COLLECTION, buildCapLatestDocument, buildSourceHealthDocument,
  dataHash, firestoreBody, storeCapCache, writeCapCache, clearCapCache
} = require("../utils/capCache");

assert.equal(CAP_COLLECTION, "cap_latest", "CAP cache uses one fixed collection");
assert.equal(HEALTH_COLLECTION, "source_health", "source health uses one fixed collection");

clearCapCache();
const result = {
  status: "success",
  checkedAt: "2026-06-22T10:00:00Z",
  alerts: [{ alertId: "a1", riskScore: 3, riskLevel: "red", verificationStatus: "verified", scoredAt: "2026-06-22T10:00:00Z" }],
  sourceHealth: [{ sourceId: "sachet-india", status: "live", lastVerifiedAt: "2026-06-22T10:00:00Z" }],
  errors: []
};
const record = writeCapCache("mumbai", result, Date.parse(result.checkedAt));
const cap = buildCapLatestDocument("mumbai", result, record);
assert.deepEqual(Object.keys(cap), [
  "city", "alerts", "highestRiskLevel", "alertCount", "fetchedAt", "lastSuccessfulFetch",
  "dataHash", "sourceFreshness", "mode"
], "cap_latest document has the required city-level fields");
assert.equal(cap.highestRiskLevel, "red", "highest verified alert risk is stored");
assert.equal(cap.alertCount, 1, "city alert count is stored");
assert.equal(cap.sourceFreshness, "fresh", "successful official source result is fresh");
assert.equal(cap.mode, "live", "fresh source data uses live mode");
assert.equal(cap.dataHash.length, 64, "data hash is SHA-256");

const changedOnlyByScoreTime = [{ ...result.alerts[0], scoredAt: "2026-06-22T10:05:00Z" }];
assert.equal(dataHash("mumbai", result.alerts), dataHash("mumbai", changedOnlyByScoreTime), "volatile scoring time does not force a CAP payload write");
const changedOnlyByHeadline = [{ ...result.alerts[0], headline: "Reworded display text" }];
assert.equal(dataHash("mumbai", result.alerts), dataHash("mumbai", changedOnlyByHeadline), "display wording does not force a CAP payload write");
for (const [field, value] of [["alertId", "a2"], ["sentAt", "2026-06-22T10:01:00Z"], ["expiresAt", "2026-06-22T12:00:00Z"], ["riskLevel", "amber"], ["source", "other-source"]]) {
  const changed = [{ ...result.alerts[0], [field]: value }];
  assert.notEqual(dataHash("mumbai", result.alerts), dataHash("mumbai", changed), `${field} changes the CAP data hash`);
}

const health = buildSourceHealthDocument("mumbai", result, record);
assert.equal(health.city, "mumbai", "source_health is city scoped");
assert.equal(health.lastVerification, "2026-06-22T10:00:00Z", "last verification is stored separately");
assert.equal(health.sources.length, 1, "source details remain in source_health");

const firestore = firestoreBody(cap);
assert.equal(firestore.fields.city.stringValue, "mumbai", "Firestore body uses explicit fields");
assert.ok(firestore.fields.alerts.arrayValue, "alerts are stored as a Firestore array, not opaque JSON");

async function testUnchangedWriteSkip() {
  const previousProject = process.env.FIREBASE_PROJECT_ID;
  const previousKey = process.env.FIREBASE_API_KEY;
  process.env.FIREBASE_PROJECT_ID = "test-project";
  process.env.FIREBASE_API_KEY = "test-key";
  const calls = [];
  const currentHash = dataHash("mumbai", result.alerts);
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || "GET" });
    if ((options.method || "GET") === "GET") {
      return { ok: true, status: 200, json: async () => firestoreBody({ dataHash: currentHash }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  try {
    clearCapCache();
    const stored = await storeCapCache("mumbai", Object.assign({}, result, { dataHash: currentHash }), Date.parse(result.checkedAt), { fetchImpl, logger: null });
    assert.equal(stored.capPayloadUnchanged, true, "matching persisted hash skips cap_latest write");
    assert.equal(calls.filter((call) => call.method === "PATCH" && call.url.includes("/cap_latest/")).length, 0, "unchanged cap_latest is not written");
    assert.equal(calls.filter((call) => call.method === "PATCH" && call.url.includes("/source_health/")).length, 1, "source_health is always updated");

    clearCapCache();
    const failed = await storeCapCache("mumbai", Object.assign({}, result, { dataHash: currentHash }), Date.parse(result.checkedAt), {
      fetchImpl: async () => ({ ok: false, status: 503 }), logger: null
    });
    assert.equal(failed.cacheStatus, "unavailable", "Firestore failure returns explicit cache-unavailable status");
    assert.match(failed.persistenceWarning, /cache unavailable/i, "Firestore failure includes a user-safe cache message");
  } finally {
    if (previousProject === undefined) delete process.env.FIREBASE_PROJECT_ID; else process.env.FIREBASE_PROJECT_ID = previousProject;
    if (previousKey === undefined) delete process.env.FIREBASE_API_KEY; else process.env.FIREBASE_API_KEY = previousKey;
  }
}

testUnchangedWriteSkip().then(() => console.log("CAP Firestore design tests passed")).catch((error) => {
  console.error(error);
  process.exit(1);
});
