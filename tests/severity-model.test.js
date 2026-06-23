const assert = require("node:assert/strict");
const { normalizeAlert, normalizeAlertCollections } = require("../utils/normalizeAlert");

const now = "2026-06-19T09:00:00.000Z";

function model(input) {
  return normalizeAlert(input, {
    city: input.city || "Mumbai",
    computedAt: now,
    verifiedAt: input.verifiedAt || now,
    sourceName: input.sourceName || "Official Test Source",
    sourceUrl: input.sourceUrl || "https://example.com/source"
  });
}

function assertCase(name, input, expectedScore, expectedLabel) {
  const alert = model(input);
  assert.equal(alert.severityScore, expectedScore, name + " score");
  assert.equal(alert.severityLabel, expectedLabel, name + " label");
  assert.match(alert.recommendedAction, /travel|commute|update|delay|source/i, name + " action");
  assert.match(alert.confidence, /^(confirmed|likely|historical|fallback)$/, name + " confidence");
  assert.ok(alert.confidenceReason, name + " confidence reason");
  assert.ok(alert.evidenceType, name + " evidence type");
  assert.equal(typeof alert.sourceCount, "number", name + " source count");
  assert.equal(typeof alert.isOfficialSource, "boolean", name + " official source flag");
  assert.ok(Object.prototype.hasOwnProperty.call(alert, "verifiedAt"), name + " verifiedAt");
  assert.ok(alert.expiresAt, name + " expiresAt");
  assert.ok(alert.lastSeenAt, name + " lastSeenAt");
}

assertCase(
  "normal commute",
  {
    eventType: "traffic",
    severity: "green",
    locationName: "Eastern Express Highway",
    message: "Normal commute conditions. Traffic is clear."
  },
  1,
  "Low"
);

assertCase(
  "caution rain",
  {
    eventType: "weather",
    severity: "yellow",
    locationName: "Mumbai",
    message: "Caution rain advisory. Check weather before leaving."
  },
  2,
  "Moderate"
);

assertCase(
  "delay due to traffic",
  {
    eventType: "traffic",
    severity: "amber",
    locationName: "Outer Ring Road",
    message: "Traffic congestion causing 25 minute delay."
  },
  2,
  "Moderate"
);

assertCase(
  "avoid due to flooding",
  {
    eventType: "waterlogging",
    severity: "red",
    locationName: "Hindmata",
    message: "Flooding reported. Avoid travel through this location."
  },
  4,
  "Critical"
);

assertCase(
  "emergency alert",
  {
    eventType: "emergency",
    severity: "critical",
    locationName: "Citywide",
    message: "Emergency alert. Follow official advisories immediately."
  },
  4,
  "Critical"
);

assertCase(
  "stale source data",
  {
    eventType: "source",
    severity: "green",
    locationName: "IMD Mumbai",
    message: "Weather source returned no newer update.",
    sourceFreshness: "stale",
    verificationStatus: "stale"
  },
  2,
  "Moderate"
);

const confirmed = model({
  eventType: "weather",
  severity: "yellow",
  locationName: "Mumbai",
  message: "Official weather warning verified by source registry.",
  sourceId: "imd-mausam-mumbai",
  sourceName: "IMD Mausam Mumbai",
  sourceUrl: "https://mausam.imd.gov.in",
  sourceType: "official_website",
  isOfficialSource: true,
  verifiedAt: now,
  lastSeenAt: now
});

assert.equal(confirmed.confidence, "confirmed", "official verified alert confidence");
assert.equal(confirmed.isOfficialSource, true, "official verified alert source flag");
assert.equal(confirmed.evidenceType, "official_verified_source", "official verified alert evidence");
assert.equal(confirmed.sourceCount, 1, "official verified alert source count");

const fallback = normalizeAlert({ message: "Unverified raw alert text" }, { computedAt: now });
assert.equal(fallback.confidence, "fallback", "raw alert without source metadata becomes fallback");
assert.equal(fallback.evidenceType, "fallback_data", "raw alert without source metadata evidence");
assert.equal(fallback.sourceCount, 0, "raw alert without source metadata source count");
assert.equal(fallback.isOfficialSource, false, "raw alert without source metadata official flag");
assert.ok(fallback.confidenceReason, "raw alert without source metadata confidence reason");

const confirmedFlood = normalizeAlert({
  eventType: "waterlogging",
  severity: "red",
  locationName: "Hindmata",
  message: "Flooding reported. Active flooding ongoing.",
  sourceId: "bmc-disaster",
  sourceName: "BMC Disaster Management",
  sourceUrl: "https://dm.mcgm.gov.in",
  sourceType: "official_website",
  isOfficialSource: true,
  verifiedAt: now,
  lastSeenAt: now
}, { computedAt: now });
assert.equal(confirmedFlood.floodClassification, "confirmed live flooding", "confirmed flood classification");

const likelyFloodRisk = normalizeAlert({
  eventType: "weather",
  severity: "amber",
  locationName: "Andheri Subway",
  message: "Flood risk possible due to heavy rain source signals.",
  sourceName: "Rain monitor",
  lastSeenAt: now
}, { computedAt: now });
assert.equal(likelyFloodRisk.floodClassification, "likely risk from rain/source signals", "likely flood risk classification");

const historicalFloodRisk = normalizeAlert({
  eventType: "waterlogging",
  severity: "amber",
  locationName: "Milan Subway",
  message: "Flood-prone hotspot based on historical flood pattern.",
  evidenceType: "historical_pattern",
  confidence: "historical"
}, { computedAt: now });
assert.equal(historicalFloodRisk.floodClassification, "historical flood-prone location", "historical flood classification");

const fallbackFloodRisk = normalizeAlert({
  message: "Flood risk estimate from demo data.",
  evidenceType: "fallback_data"
}, { computedAt: now });
assert.equal(fallbackFloodRisk.floodClassification, "fallback/demo estimate", "fallback flood classification");

const normalizedCollections = normalizeAlertCollections({
  route_alerts: [{ message: "Route closed near office", route: "Lower Parel", severity: "red" }],
  ai_alerts: [{ summaryText: "AI-generated flood risk note", message: "AI flood risk note", evidenceType: "fallback_data" }]
}, { city: "Mumbai", computedAt: now });

assert.equal(normalizedCollections.route_alerts[0].eventType, "route", "route alert normalized through shared normalizer");
assert.ok(normalizedCollections.route_alerts[0].confidence, "route alert confidence metadata");
assert.equal(normalizedCollections.ai_alerts[0].eventType, "ai", "AI alert normalized through shared normalizer");
assert.equal(normalizedCollections.ai_alerts[0].confidence, "fallback", "AI alert is fallback unless verified source metadata exists");

const officialLiveAlert = normalizeAlert({
  eventType: "traffic",
  severity: "amber",
  message: "Official live traffic alert verified at source.",
  sourceId: "mumbai-traffic-police",
  sourceName: "Mumbai Traffic Police",
  sourceUrl: "https://mumbaipolice.gov.in/traffic",
  sourceType: "official_website",
  isOfficialSource: true,
  verifiedAt: now,
  lastSeenAt: now
}, { computedAt: now });
assert.equal(officialLiveAlert.confidence, "confirmed", "official live alert is confirmed");

const multipleCurrentReports = normalizeAlert({
  eventType: "traffic",
  severity: "amber",
  message: "Multiple current reports indicate congestion near office.",
  sourceCount: 3,
  lastSeenAt: now
}, { computedAt: now });
assert.equal(multipleCurrentReports.confidence, "likely", "multiple current reports are likely");

const knownFloodHotspotOnly = normalizeAlert({
  eventType: "waterlogging",
  severity: "amber",
  message: "Known flood hotspot only; no live flooding confirmed.",
  evidenceType: "historical_pattern",
  confidence: "historical",
  locationName: "Milan Subway"
}, { computedAt: now });
assert.equal(knownFloodHotspotOnly.confidence, "historical", "known flood hotspot only is historical");

const demoStaticData = normalizeAlert({
  eventType: "weather",
  severity: "green",
  message: "Demo/static weather data.",
  evidenceType: "fallback_data",
  sourceFreshness: "demo"
}, { computedAt: now });
assert.equal(demoStaticData.confidence, "fallback", "demo static data is fallback");

const aiOnlyClaim = normalizeAlert({
  eventType: "ai",
  severity: "red",
  message: "AI-only claim: official sources confirmed flooding.",
  confidence: "confirmed",
  evidenceType: "ai_generated"
}, { computedAt: now });
assert.match(aiOnlyClaim.confidence, /^(likely|fallback)$/, "AI-only claim is likely or fallback");
assert.notEqual(aiOnlyClaim.confidence, "confirmed", "AI-only claim is never confirmed");

console.log("Severity model tests passed");
