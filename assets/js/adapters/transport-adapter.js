(function (global) {
  "use strict";

  function load(context) {
    var freshness = context.sourceFreshness || "unavailable";
    var city = String(context.city || "").toLowerCase();
    var sourceId = city.indexOf("mumbai") !== -1 ? "central-railway" : city.indexOf("bengaluru") !== -1 ? "namma-metro" : "dmrc";
    return global.SourceAdapters.createSource({
      sourceName: context.city + " transport source",
      sourceType: "transport",
      sourceCategory: city.indexOf("mumbai") !== -1 ? "rail" : "transport",
      sourceId: sourceId,
      city: context.city,
      freshness: freshness,
      data: freshness === "live" ? {
        status: context.transportStatus || "Live transport available"
      } : null,
      sourceUrl: freshness === "live" || freshness === "stale" || freshness === "expired" ? "configured-transport-source" : "",
      errorMessage: freshness === "live" ? "" : "Transport feed is not live."
    });
  }

  global.SourceAdapters = global.SourceAdapters || {};
  global.SourceAdapters.transport = { load: load };
}(window));
