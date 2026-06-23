const CAP_SOURCES = Object.freeze([
  Object.freeze({
    id: "sachet-india",
    name: "SACHET National Disaster Alert Portal",
    type: "rss-cap",
    url: "https://sachet.ndma.gov.in/CapFeed",
    country: "India",
    official: true,
    enabled: true
  })
]);

const CITY_SOURCE_MAP = Object.freeze({
  mumbai: Object.freeze(["sachet-india"]),
  delhi: Object.freeze(["sachet-india"]),
  bengaluru: Object.freeze(["sachet-india"])
});

module.exports = {
  CAP_SOURCES,
  CITY_SOURCE_MAP
};
