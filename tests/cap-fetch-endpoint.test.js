const assert = require("node:assert/strict");
const { processParsedFeed, runCapFetch } = require("../api/cap/fetch");
const { parseSachetFeed } = require("../utils/parseSachetFeed");
const { getCachedAlerts } = require("../api/cap/alerts");
const { clearCapCache } = require("../utils/capCache");

const nowMs = Date.parse("2026-06-20T10:00:00.000Z");

function response(body, init = {}) {
  return {
    ok: init.ok !== false,
    status: init.status || 200,
    text: async () => body
  };
}

const sachetFeed = {
  sourceId: "sachet-india",
  sourceName: "SACHET National Disaster Alert Portal",
  city: "All",
  category: "emergency",
  sourceType: "government_cap_portal",
  official: true,
  officialUrl: "https://sachet.ndma.gov.in/CapFeed",
  capFeedUrl: "https://sachet.ndma.gov.in/CapFeed",
  enabled: true,
  capFeedEnabled: true,
  priority: "critical",
  verificationRequired: true
};

const capXml = [
  "<alert>",
  "<identifier>sachet-test-001</identifier>",
  "<sender>sachet</sender>",
  "<sent>2026-06-20T09:58:00.000Z</sent>",
  "<status>Actual</status>",
  "<msgType>Alert</msgType>",
  "<scope>Public</scope>",
  "<web>https://sachet.ndma.gov.in/CapFeed</web>",
  "<info><category>Safety</category><event>Emergency</event><urgency>Immediate</urgency><severity>Extreme</severity><certainty>Observed</certainty><headline>Emergency warning</headline><description>Severe conditions reported.</description><expires>2026-06-20T10:30:00.000Z</expires><area><areaDesc>Mumbai</areaDesc></area></info>",
  "</alert>"
].join("");

async function run() {
  clearCapCache();
  const duplicateFeed = parseSachetFeed("<rss version=\"2.0\"><channel><item><description><![CDATA[" + capXml + "]]></description></item><item><description><![CDATA[" + capXml + "]]></description></item></channel></rss>");
  const processed = processParsedFeed(duplicateFeed, { city: "mumbai", source: sachetFeed, nowMs, normalizedAt: "2026-06-20T10:00:00.000Z" });
  assert.deepEqual(processed.stages, { normalized: 2, validated: 2, scored: 2, deduped: 1 }, "parse output follows normalize, validate, score, dedupe stages");

  const missingSenderXml = capXml.replace("<sender>sachet</sender>", "");
  const invalidProcessed = processParsedFeed(parseSachetFeed(missingSenderXml), { city: "mumbai", source: sachetFeed, nowMs });
  assert.equal(invalidProcessed.alerts[0].verificationMetadata.verificationStatus, "unverified", "missing required CAP field is unverified before storage");
  assert.match(invalidProcessed.warnings[0], /sender/, "missing field warning is exposed to source health");
  const invalidCity = await runCapFetch("pune", { nowMs });
  assert.equal(invalidCity.ok, false, "unknown city is rejected");
  assert.equal(invalidCity.status, "invalid-city", "unknown city status");
  const portalCity = await runCapFetch("Employee Safe Commute Portal", { nowMs });
  assert.equal(portalCity.status, "invalid-city", "CAP fetch endpoint rejects portal label as a city");

  let called = false;
  const noSources = await runCapFetch("mumbai", {
    nowMs,
    sources: [],
    fetchImpl: async () => {
      called = true;
      return response("");
    }
  });
  assert.equal(noSources.status, "unavailable", "missing configured sources are unavailable");
  assert.equal(called, false, "no external fetch occurs when no source is enabled");
  assert.equal(noSources.alerts.length, 0, "no sources returns clean empty alerts");

  const success = await runCapFetch("mumbai", {
    nowMs,
    completedNowMs: nowMs,
    sources: [sachetFeed],
    fetchImpl: async (url) => {
      assert.equal(url, sachetFeed.capFeedUrl, "backend fetches configured CAP URL");
      return response(capXml);
    },
    logger: null
  });
  assert.equal(success.ok, true, "successful CAP fetch ok");
  assert.equal(success.city, "mumbai", "city is normalized");
  assert.equal(success.alerts.length, 1, "CAP XML parsed into alert");
  assert.equal(success.dataHash.length, 64, "normalized city alerts include a comparison hash");
  assert.equal(success.alerts[0].riskScore, 4, "emergency CAP alert scores critical");
  assert.equal(success.entities.sourceMetadata[0].rawSourceId, "sachet-india", "source provenance survives endpoint pipeline");
  assert.equal(success.alerts[0].official, true, "official registry flag survives endpoint pipeline");
  assert.ok(success.entities.alertCore[0].normalizedAt, "normalization timestamp survives endpoint pipeline");
  assert.equal(success.alerts[0].headline, "Emergency warning", "display-safe headline returned");
  assert.equal(success.sourceHealth[0].status, "live", "successful source health is live");
  assert.equal(Object.prototype.hasOwnProperty.call(success.alerts[0], "raw"), false, "raw source body is not returned");
  assert.equal(Object.prototype.hasOwnProperty.call(success.alerts[0], "cap"), false, "raw parsed CAP object is not returned");
  const cachedAfterFetch = await getCachedAlerts("mumbai", { nowMs, memoryOnly: true });
  assert.equal(cachedAfterFetch.alerts.length, 1, "successful fetch is readable from alerts endpoint cache");

  const timeout = await runCapFetch("mumbai", {
    nowMs,
    sources: [sachetFeed],
    fetchImpl: async () => { throw Object.assign(new Error("aborted"), { name: "AbortError" }); },
    logger: null
  });
  assert.equal(timeout.ok, false, "complete CAP source timeout fails closed");
  assert.equal(timeout.status, "failed", "timeout status fails");
  assert.equal(timeout.errors[0].errorClassification, "timeout", "timeout is classified");
  assert.equal(timeout.sourceHealth[0].status, "failed", "timeout source health is failed");

  const crossCity = await runCapFetch("delhi", {
    nowMs,
    sources: [Object.assign({}, sachetFeed, { sourceId: "mtp-cap-placeholder" })],
    fetchImpl: async () => {
      throw new Error("should not fetch cross-city source");
    },
    logger: null
  });
  assert.equal(crossCity.status, "unavailable", "Delhi does not fetch unapproved source");
}

run()
  .then(() => console.log("CAP fetch endpoint tests passed"))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
