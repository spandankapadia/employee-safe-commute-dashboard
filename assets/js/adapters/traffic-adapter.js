(function (global) {
  "use strict";

  function load(context) {
    var freshness = context.sourceFreshness || "unavailable";
    var city = String(context.city || "").toLowerCase();
    var sourceId = city.indexOf("mumbai") !== -1 ? "mumbai-traffic-police" : city.indexOf("bengaluru") !== -1 ? "bengaluru-traffic-police" : "delhi-traffic-police";
    return global.SourceAdapters.createSource({
      sourceName: context.city + " traffic source",
      sourceType: "traffic",
      sourceCategory: "traffic",
      sourceId: sourceId,
      city: context.city,
      freshness: freshness,
      data: freshness === "live" ? {
        status: context.trafficStatus || "Live traffic available"
      } : null,
      sourceUrl: freshness === "live" || freshness === "stale" || freshness === "expired" ? "configured-traffic-source" : "",
      errorMessage: freshness === "live" ? "" : "Traffic feed is not live."
    });
  }

  global.SourceAdapters = global.SourceAdapters || {};
  global.SourceAdapters.traffic = { load: load };
}(window));
