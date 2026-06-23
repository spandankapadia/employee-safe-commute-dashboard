(function (global) {
  "use strict";

  function load(context) {
    var freshness = context.sourceFreshness || "unavailable";
    var city = String(context.city || "").toLowerCase();
    var sourceId = city.indexOf("mumbai") !== -1 ? "mumbai-bmc-mcgm-disaster" : city.indexOf("bengaluru") !== -1 ? "bbmp" : "ddma";
    return global.SourceAdapters.createSource({
      sourceName: context.city + " waterlogging source",
      sourceType: "waterlogging",
      sourceCategory: city.indexOf("mumbai") !== -1 ? "civic_disaster" : city.indexOf("bengaluru") !== -1 ? "civic_disaster" : "emergency",
      sourceId: sourceId,
      city: context.city,
      freshness: freshness,
      data: freshness === "live" ? {
        status: "Live flooding and waterlogging feed available"
      } : null,
      sourceUrl: freshness === "live" || freshness === "stale" || freshness === "expired" ? "configured-waterlogging-source" : "",
      errorMessage: freshness === "live" ? "" : "Waterlogging feed is not live."
    });
  }

  global.SourceAdapters = global.SourceAdapters || {};
  global.SourceAdapters.waterlogging = { load: load };
}(window));
