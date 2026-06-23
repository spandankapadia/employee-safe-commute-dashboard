(function (global) {
  "use strict";

  function load(context) {
    var freshness = context.sourceFreshness || "unavailable";
    return global.SourceAdapters.createSource({
      sourceName: context.city + " weather source",
      sourceType: "weather",
      sourceCategory: "weather",
      sourceId: "imd-mausam-national",
      city: context.city,
      freshness: freshness,
      data: freshness === "live" ? {
        condition: context.weatherStatus || "Live weather available",
        rainIntensity: context.rainIntensity || "Not reported"
      } : null,
      sourceUrl: freshness === "live" || freshness === "stale" || freshness === "expired" ? "configured-weather-source" : "",
      errorMessage: freshness === "live" ? "" : "Weather feed is not live."
    });
  }

  global.SourceAdapters = global.SourceAdapters || {};
  global.SourceAdapters.weather = { load: load };
}(window));
