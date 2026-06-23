(function (global) {
  "use strict";

  var registry = null;
  var loadPromise = null;
  var CATEGORY_BY_SOURCE_TYPE = {
    weather: "weather",
    traffic: "traffic",
    transport: "transport",
    waterlogging: "civic_disaster",
    emergency: "emergency",
    advisory: "advisory"
  };

  function registryUrl() {
    var script = document.currentScript && document.currentScript.src || "";
    if (script.indexOf("/assets/js/source-registry.js") !== -1) {
      return script.replace("/assets/js/source-registry.js", "/assets/data/source-registry.json");
    }
    return "assets/data/source-registry.json";
  }

  function normalize(value) {
    return String(value || "").trim().toLowerCase();
  }

  function sources() {
    return registry && Array.isArray(registry.sources) ? registry.sources : [];
  }

  async function load() {
    if (registry) return registry;
    if (!loadPromise) {
      if (!global.RequestManager || typeof global.RequestManager.fetchWithTimeout !== "function") {
        console.warn("Official source registry could not be loaded. Request manager is not loaded.");
        registry = { version: "unavailable", sources: [] };
        loadPromise = Promise.resolve(registry);
        return loadPromise;
      }
      loadPromise = global.RequestManager.fetchWithTimeout(registryUrl(), { cache: "no-store" }, {
        timeoutMs: 6000,
        critical: false,
        requestName: "source-registry"
      })
        .then(function (managed) {
          if (!managed.ok) {
            throw new Error("Source registry unavailable: " + (managed.errorClassification || managed.status));
          }
          return managed.response;
        })
        .then(function (response) {
          if (!response.ok) throw new Error("Source registry unavailable.");
          return response.json();
        })
        .then(function (data) {
          registry = data;
          return registry;
        })
        .catch(function (error) {
          console.warn("Official source registry could not be loaded.", error);
          registry = { version: "unavailable", sources: [] };
          return registry;
        });
    }
    return loadPromise;
  }

  function findById(sourceId) {
    var id = normalize(sourceId);
    return sources().find(function (source) {
      return normalize(source.sourceId) === id;
    }) || null;
  }

  function findPrimary(city, category) {
    var wantedCity = normalize(city);
    var wantedCategory = normalize(category);
    return sources().find(function (source) {
      var sourceCity = normalize(source.city);
      var cityMatches = sourceCity === wantedCity || sourceCity === "all" || wantedCity.indexOf(sourceCity) !== -1 || sourceCity.indexOf(wantedCity) !== -1;
      return cityMatches && normalize(source.category) === wantedCategory;
    }) || null;
  }

  function isOfficial(source) {
    if (!source) return false;
    if (source.sourceId && findById(source.sourceId)) return true;
    var url = normalize(source.sourceUrl);
    return Boolean(url && sources().some(function (entry) {
      return normalize(entry.officialUrl) === url;
    }));
  }

  function enhanceSource(source) {
    var item = Object.assign({}, source || {});
    if (item.sourceType === "advisory" && item.sourceUrl === "local-risk-engine") {
      item.officialSource = false;
      item.sourceRegistryStatus = "internal_rule_engine";
      item.verificationRequired = false;
      return item;
    }
    var category = item.sourceCategory || CATEGORY_BY_SOURCE_TYPE[item.sourceType] || item.sourceType;
    var official = null;
    if (item.sourceId) {
      official = findById(item.sourceId);
    } else if (item.sourceUrl) {
      var sourceUrl = normalize(item.sourceUrl);
      official = sources().find(function (entry) {
        return normalize(entry.officialUrl) === sourceUrl;
      }) || null;
    }
    if (!official) {
      item.officialSource = false;
      if (String(item.sourceUrl || "").indexOf("configured-") === 0) item.sourceUrl = "";
      item.sourceRegistryStatus = "not_registered";
      item.errorMessage = item.errorMessage || "No registered official source is configured for this source.";
      return item;
    }
    item.sourceId = official.sourceId;
    item.sourceName = official.sourceName;
    item.sourceCategory = official.category;
    item.sourceUrl = official.officialUrl;
    item.socialHandle = official.socialHandle || "";
    item.sourceRegistryStatus = "registered";
    item.officialSource = true;
    item.verificationRequired = official.verificationRequired === true;
    item.officialSourceType = official.sourceType;
    item.sourcePriority = official.priority;
    return item;
  }

  global.SourceRegistry = {
    load: load,
    findById: findById,
    findPrimary: findPrimary,
    isOfficial: isOfficial,
    enhanceSource: enhanceSource
  };
}(window));
