const assert = require("node:assert/strict");
const { ENTITY_FIELDS, createCap4fBundle } = require("../models/cap4f");
const { parseSachetFeed } = require("../utils/parseSachetFeed");
const { normalizeCapAlert, normalizeCapAlerts } = require("../utils/normalizeCapAlert");
const { scoreCapAlert } = require("../utils/scoreCapAlert");

const empty = createCap4fBundle();
assert.deepEqual(Object.keys(empty), Object.keys(ENTITY_FIELDS), "4NF CAP relation contract");
assert.ok(Object.values(empty.alertCore).every((value) => value === null), "missing CAP core values remain null");

const directXml = [
  "<alert>",
  "<identifier>cap-001</identifier><sender>sachet</sender><sent>2026-06-22T10:00:00Z</sent>",
  "<status>Actual</status><msgType>Alert</msgType><scope>Public</scope>",
  "<info><category>Safety</category><event>Flood emergency</event><urgency>Immediate</urgency><severity>Extreme</severity><certainty>Observed</certainty>",
  "<headline><![CDATA[<strong>Flood warning</strong><script>alert(1)</script>]]></headline>",
  "<description>Severe flooding reported.</description><instruction>Avoid travel.</instruction>",
  "<effective>2026-06-22T10:00:00Z</effective><expires>2026-06-22T11:00:00Z</expires>",
  "<area><areaDesc>Mumbai</areaDesc><circle>19.0760,72.8777 10</circle></area></info>",
  "</alert>"
].join("");

const direct = parseSachetFeed(directXml);
assert.equal(direct.format, "cap", "direct CAP detection");
const normalized = normalizeCapAlerts(direct, {
  city: "mumbai",
  normalizedAt: "2026-06-22T10:01:00.000Z",
  source: { id: "sachet-india", name: "SACHET National Disaster Alert Portal", url: "https://sachet.ndma.gov.in/CapFeed", official: true }
});
assert.equal(normalized.length, 1, "direct CAP normalized");
assert.equal(normalized[0].alertCore.identifier, "cap-001", "CAP identifier normalized");
assert.equal(normalized[0].alertInfo.headline, "Flood warning", "unsafe headline HTML stripped");
assert.doesNotMatch(normalized[0].alertInfo.headline, /script|strong|</i, "raw HTML absent");
assert.equal(normalized[0].alertCore.rawXmlHash.length, 64, "raw XML represented only by SHA-256 hash");
assert.equal(normalized[0].sourceMetadata.rawSourceId, "sachet-india", "raw source ID preserved");
assert.equal(normalized[0].sourceMetadata.official, true, "official registry metadata preserved");
assert.equal(normalized[0].alertCore.normalizedAt, "2026-06-22T10:01:00.000Z", "normalization timestamp preserved");
assert.equal(normalized[0].displayModel.headline, "Flood warning", "display-safe headline provided");
assert.equal(normalized[0].displayModel.description, "Severe flooding reported.", "display-safe description provided");
assert.equal(normalized[0].alertAreas.length, 1, "area is stored independently");
assert.equal(normalized[0].alertGeometry[0].geometryType, "circle", "circle geometry is stored independently");
assert.doesNotMatch(JSON.stringify({
  headline: normalized[0].displayModel.headline,
  description: normalized[0].displayModel.description,
  instruction: normalized[0].displayModel.instruction
}), /<script|<strong|onerror=/i, "display fields contain no unsafe markup");

const multiInfoRaw = {
  identifier: "cap-multi-001",
  sender: "sachet",
  sent: "2026-06-22T10:00:00Z",
  status: "Actual",
  msgType: "Alert",
  scope: "Public",
  info: [
    {
      category: "Met",
      event: "Heavy rain",
      urgency: "Expected",
      severity: "Moderate",
      certainty: "Likely",
      headline: "Rain warning",
      parameter: [{ valueName: "rainfall", value: "heavy" }],
      resource: [{ resourceDesc: "Bulletin", mimeType: "text/plain", uri: "https://sachet.ndma.gov.in/bulletin/1" }],
      area: { areaDesc: "Mumbai", geocode: [{ valueName: "district", value: "mumbai" }] }
    },
    {
      category: "Safety",
      event: "Flooding",
      urgency: "Immediate",
      severity: "Severe",
      certainty: "Observed",
      headline: "Flood warning",
      area: { areaDesc: "Hindmata" }
    }
  ]
};
const directSourceConfig = {
  id: "sachet-india",
  name: "SACHET National Disaster Alert Portal",
  url: "https://sachet.ndma.gov.in/CapFeed",
  official: true,
  city: "mumbai",
  normalizedAt: "2026-06-22T10:02:00.000Z"
};
const multiple = normalizeCapAlerts(multiInfoRaw, directSourceConfig);
assert.ok(Array.isArray(multiple), "normalizeCapAlerts always returns an array");
assert.equal(multiple.length, 2, "one normalized alert is created per info block");
assert.deepEqual(multiple.map((alert) => alert.alertInfo.event), ["Heavy rain", "Flooding"], "info events remain independent");
assert.deepEqual(multiple.map((alert) => alert.alertAreas[0].areaDescription), ["Mumbai", "Hindmata"], "info areas remain independent");
assert.ok(multiple.every((alert) => alert.alertCore.identifier === "cap-multi-001" && alert.sourceMetadata.rawSourceId === "sachet-india"), "core and source metadata are shared");
assert.equal(multiple[0].alertGeocodes.length, 1, "geocodes are independent rows");
assert.equal(multiple[0].alertParameters.length, 1, "parameters are independent rows");
assert.equal(multiple[0].alertResources.length, 1, "resources are independent rows");
assert.equal(normalizeCapAlert(multiInfoRaw, directSourceConfig).alertInfo.event, "Heavy rain", "singular normalizer returns the first normalized info alert");
assert.deepEqual(normalizeCapAlerts(null, directSourceConfig), [], "plural normalizer returns an empty array for missing input");

const emergency = scoreCapAlert(normalized[0], { nowMs: Date.parse("2026-06-22T10:05:00Z") });
assert.equal(emergency.displayModel.riskScore, 4, "extreme immediate emergency score");
assert.equal(emergency.displayModel.riskLevel, "red", "risk level derives from CAP weights");
assert.equal(emergency.displayModel.severityWeight, 4, "extreme severity weight");
assert.equal(emergency.displayModel.urgencyWeight, 1, "immediate urgency weight");
assert.equal(emergency.displayModel.certaintyWeight, 0, "observed certainty weight");
assert.match(emergency.displayModel.riskReason, /severity Extreme.*urgency Immediate.*certainty Observed/i, "risk reason exposes CAP inputs");
assert.equal(emergency.displayModel.scoredAt, "2026-06-22T10:05:00.000Z", "scoring timestamp is exposed");
assert.equal(emergency.displayModel.confidence, "confirmed", "observed certainty confidence");
assert.equal(emergency.verificationMetadata.verificationStatus, "verified", "official current city-matched alert verifies");
const missingSeverity = scoreCapAlert(Object.assign({}, normalized[0], {
  alertInfo: Object.assign({}, normalized[0].alertInfo, { severity: null })
}), { nowMs: Date.parse("2026-06-22T10:05:00Z") });
assert.equal(missingSeverity.displayModel.riskScore, null, "missing severity does not create a score");
assert.equal(missingSeverity.displayModel.riskLevel, "unavailable", "missing CAP values fail closed");
assert.equal(missingSeverity.displayModel.severityWeight, null, "missing severity weight remains null");

const rss = parseSachetFeed("<rss version=\"2.0\"><channel><title>SACHET</title><item><title>Rain warning</title><link>https://sachet.ndma.gov.in/alert/1</link><description><![CDATA[<b>Heavy rain</b><script>bad()</script>]]></description><pubDate>Sun, 22 Jun 2026 10:00:00 GMT</pubDate></item></channel></rss>");
assert.equal(rss.format, "rss", "RSS detection");
assert.equal(rss.items[0].description, "Heavy rain", "RSS HTML stripped");
assert.equal(rss.items[0].link, "https://sachet.ndma.gov.in/alert/1", "RSS link extracted");

const atom = parseSachetFeed("<feed xmlns=\"http://www.w3.org/2005/Atom\"><title>SACHET</title><entry><title>Storm</title><link rel=\"alternate\" href=\"https://sachet.ndma.gov.in/alert/2\"/><summary>Storm update</summary><updated>2026-06-22T10:00:00Z</updated></entry></feed>");
assert.equal(atom.format, "atom", "Atom detection");
assert.equal(atom.items[0].link, "https://sachet.ndma.gov.in/alert/2", "Atom link extracted");

const unknown = parseSachetFeed("<notAFeed><message>Unknown</message></notAFeed>");
assert.equal(unknown.format, "unknown", "unknown feed detection");
assert.throws(() => parseSachetFeed("<!DOCTYPE x [<!ENTITY e SYSTEM 'file:///etc/passwd'>]><alert>&e;</alert>"), /not allowed/, "DTD/entity XML rejected");

console.log("CAP alert pipeline tests passed");
