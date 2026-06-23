const assert = require("node:assert/strict");
const { CAP_SOURCES, CITY_SOURCE_MAP } = require("../data/capSources");
const {
  assertFetchableCapSource,
  getFetchableCapSources,
  getSourceById,
  getSourcesByCity,
  validateCitySourceMap
} = require("../utils/sourceRegistry");

assert.equal(CAP_SOURCES.length, 1, "only the requested official CAP source is configured");
assert.deepEqual(CAP_SOURCES[0], {
  id: "sachet-india",
  name: "SACHET National Disaster Alert Portal",
  type: "rss-cap",
  url: "https://sachet.ndma.gov.in/CapFeed",
  country: "India",
  official: true,
  enabled: true
}, "SACHET source configuration");

assert.deepEqual(CITY_SOURCE_MAP.mumbai, ["sachet-india"], "Mumbai source map");
assert.deepEqual(CITY_SOURCE_MAP.delhi, ["sachet-india"], "Delhi source map");
assert.deepEqual(CITY_SOURCE_MAP.bengaluru, ["sachet-india"], "Bengaluru source map");
assert.ok(validateCitySourceMap().every((entry) => entry.ok), "all city source IDs are registered");

const source = getSourceById("sachet-india");
assert.equal(source.sourceId, "sachet-india", "runtime source ID alias");
assert.equal(source.capFeedUrl, "https://sachet.ndma.gov.in/CapFeed", "runtime CAP feed URL alias");
assert.equal(assertFetchableCapSource("sachet-india").ok, true, "SACHET is fetchable");
assert.equal(getFetchableCapSources({ city: "mumbai" }).length, 1, "Mumbai resolves SACHET");
assert.equal(getSourcesByCity("delhi").length, 1, "Delhi resolves SACHET");
assert.equal(getSourcesByCity("bengaluru")[0].sourceId, "sachet-india", "Bengaluru resolves SACHET");
assert.equal(assertFetchableCapSource("unknown-source").status, "unavailable", "unknown source is rejected");

assert.throws(() => CITY_SOURCE_MAP.mumbai.push("ai-source"), /not extensible|read only|object is not extensible/i, "city source map is immutable");

console.log("CAP source layer tests passed");
