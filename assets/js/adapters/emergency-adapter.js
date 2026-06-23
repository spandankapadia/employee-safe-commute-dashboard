(function (global) {
  "use strict";

  function load(context) {
    var freshness = context.sourceFreshness || "unavailable";
    var city = String(context.city || "").toLowerCase();
    var sourceId = city.indexOf("mumbai") !== -1 ? "mumbai-bmc-mcgm-disaster" : city.indexOf("bengaluru") !== -1 ? "bbmp" : "ddma";
    return global.SourceAdapters.createSource({
      sourceName: context.city + " emergency source",
      sourceType: "emergency",
      sourceCategory: city.indexOf("mumbai") !== -1 || city.indexOf("bengaluru") !== -1 ? "civic_disaster" : "emergency",
      sourceId: sourceId,
      city: context.city,
      freshness: freshness,
      data: freshness === "live" ? {
        emergencyFlag: context.emergencyFlag === true
      } : null,
      sourceUrl: freshness === "live" || freshness === "stale" || freshness === "expired" ? "configured-emergency-source" : "",
      errorMessage: freshness === "live" ? "" : "Emergency feed is not live."
    });
  }

  global.SourceAdapters = global.SourceAdapters || {};
  global.SourceAdapters.emergency = { load: load };
}(window));
