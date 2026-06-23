(function (global) {
  "use strict";

  var ADAPTER_NAMES = ["weather", "traffic", "transport", "waterlogging", "emergency"];
  var CACHE_ONLY_MESSAGE = "Frontend reads cached backend advisory data only. No browser source checks are run.";
  var TYPE_BY_CATEGORY = {
    weather: "weather",
    traffic: "traffic",
    transport: "transport",
    rail: "transport",
    metro: "transport",
    metro_monorail: "transport",
    civic: "waterlogging",
    civic_disaster: "waterlogging",
    emergency: "emergency",
    police: "emergency",
    navi_mumbai: "emergency",
    advisory: "advisory"
  };

  function contextFromElement(element) {
    return {
      city: element && element.getAttribute("data-city") || "City",
      riskLevel: element && element.getAttribute("data-risk-level") || "unavailable",
      weatherStatus: element && element.getAttribute("data-weather-status") || "",
      rainIntensity: element && element.getAttribute("data-rain-intensity") || "",
      trafficStatus: element && element.getAttribute("data-traffic-status") || "",
      transportStatus: element && element.getAttribute("data-transport-status") || "",
      sourceFreshness: element && element.getAttribute("data-source-freshness") || "unavailable",
      emergencyFlag: element && element.getAttribute("data-emergency-flag") === "true"
    };
  }

  function offsetIso(minutesAgo) {
    return new Date(Date.now() - minutesAgo * 60000).toISOString();
  }

  function createSource(input) {
    var freshness = input.freshness || "unavailable";
    var demoAllowed = global.SourceHealth && global.SourceHealth.isDemoEnabled && global.SourceHealth.isDemoEnabled();
    var fetchedAt = "";
    if (freshness === "live") fetchedAt = new Date().toISOString();
    if (freshness === "stale") fetchedAt = offsetIso(20);
    if (freshness === "expired") fetchedAt = offsetIso(45);
    if (freshness === "demo" && !demoAllowed) {
      freshness = "unavailable";
    }
    var source = {
      sourceName: input.sourceName,
      sourceType: input.sourceType,
      sourceCategory: input.sourceCategory || "",
      sourceId: input.sourceId || "",
      city: input.city,
      data: input.data || null,
      fetchedAt: fetchedAt,
      lastSuccessfulFetch: fetchedAt,
      sourcePublishedAt: input.sourcePublishedAt || fetchedAt,
      dataReceivedAt: input.dataReceivedAt || fetchedAt,
      expiresAt: "",
      status: freshness === "demo" ? "demo" : freshness,
      sourceUrl: input.sourceUrl || "",
      errorMessage: freshness === "unavailable" && input.freshness === "demo" ? "Demo data is disabled by production configuration." : input.errorMessage || ""
    };
    if (global.SourceRegistry && global.SourceRegistry.enhanceSource) {
      source = global.SourceRegistry.enhanceSource(source);
    }
    return source;
  }

  function validateSource(source) {
    if (!source || typeof source !== "object") {
      return createSource({
        sourceName: "Invalid source",
        sourceType: "advisory",
        city: "Unknown",
        freshness: "unavailable",
        errorMessage: "Malformed source adapter response."
      });
    }
    var required = ["sourceName", "sourceType", "city", "status"];
    var missing = required.filter(function (key) { return !source[key]; });
    if (missing.length) {
      return Object.assign({}, source, {
        status: "unavailable",
        errorMessage: "Source validation failed. Missing: " + missing.join(", ")
      });
    }
    if ((source.status === "live" || source.status === "stale" || source.status === "expired") && !source.sourceUrl) {
      return Object.assign({}, source, {
        status: "unavailable",
        errorMessage: "Source validation failed. Missing source URL."
      });
    }
    return source;
  }

  function cacheClient() {
    return global.FirestoreCacheClient || null;
  }

  function cacheTimestamp(cache) {
    return cache && (cache.checkedAt || cache.updatedAt || cache.lastSuccessfulFetch || "");
  }

  function sourceTypeFor(category) {
    return TYPE_BY_CATEGORY[String(category || "").toLowerCase()] || "advisory";
  }

  function sourceFromCacheItem(item, context, cache) {
    var category = item.category || item.sourceCategory || item.sourceType || "advisory";
    var verifiedAt = item.verifiedAt || item.lastVerifiedAt || cacheTimestamp(cache);
    var status = item.status === "live" && item.verificationStatus === "verified" ? "live" : item.status || "unavailable";
    return validateSource({
      sourceName: item.sourceName || category + " source",
      sourceType: sourceTypeFor(category),
      sourceCategory: category,
      sourceId: item.sourceId || "",
      city: context.city,
      data: item.data || null,
      fetchedAt: item.fetchedAt || verifiedAt,
      lastSuccessfulFetch: item.lastSuccessfulFetch || verifiedAt,
      lastVerifiedAt: item.lastVerifiedAt || verifiedAt,
      verifiedAt: verifiedAt,
      sourcePublishedAt: item.sourcePublishedAt || verifiedAt,
      dataReceivedAt: item.dataReceivedAt || cacheTimestamp(cache),
      expiresAt: item.expiresAt || "",
      status: status,
      sourceUrl: item.sourceUrl || item.officialUrl || "",
      errorMessage: item.errorMessage || "",
      verificationStatus: item.verificationStatus || (status === "live" ? "verified" : "unavailable"),
      officialSource: item.isOfficialSource === true || item.officialSource === true
    });
  }

  function unavailableCacheSources(context, message) {
    return ADAPTER_NAMES.map(function (name) {
      return createSource({
        sourceName: context.city + " cached " + name + " source",
        sourceType: name,
        city: context.city,
        freshness: "unavailable",
        errorMessage: message || "Cached backend advisory is unavailable."
      });
    });
  }

  async function loadSourcesFromCache(context) {
    var client = cacheClient();
    if (!client || typeof client.getLatestAdvisory !== "function") {
      return unavailableCacheSources(context, "Firestore cache client is not available.");
    }

    var cache = await client.getLatestAdvisory(context.city);
    if (!cache || cache.status !== "cached") {
      return unavailableCacheSources(context, cache && cache.errorMessage || "No cached backend advisory is available.");
    }

    var sourceHealth = cache.sourceHealth || cache.sources || cache.data && cache.data.sourceHealth || [];
    if (!Array.isArray(sourceHealth) || !sourceHealth.length) {
      return unavailableCacheSources(context, "Cached backend advisory has no source health records.");
    }

    context.cachedAdvisory = cache;
    context.riskLevel = cache.riskLevel || cache.data && cache.data.riskLevel || context.riskLevel;
    context.sourceFreshness = cache.advisoryStatus === "live" ? "live" : cache.advisoryStatus === "partial" ? "stale" : "unavailable";
    context.emergencyFlag = sourceHealth.some(function (source) {
      return source.category === "emergency" && source.status === "live" && source.verificationStatus === "verified";
    });
    return sourceHealth.map(function (source) {
      return sourceFromCacheItem(source, context, cache);
    });
  }

  async function loadSources(context) {
    return loadSourcesFromCache(context);
  }

  function recordRefreshLifecycle(sources, refreshAttempt) {
    if (!global.RefreshManager || !refreshAttempt) return sources;
    var verified = global.SourceVerification ? global.SourceVerification.verifySources(sources) : sources;
    return global.RefreshManager.recordSources(verified, refreshAttempt);
  }

  function warningElement(message) {
    var wrapper = global.SafeRender.appendText(null, "div", message, "escd-data-warning");
    wrapper.setAttribute("role", "alert");
    return wrapper;
  }

  function latestVerificationLabel(sources) {
    var latest = (sources || [])
      .map(function (source) { return Date.parse(source.verifiedAt || ""); })
      .filter(function (time) { return Number.isFinite(time); })
      .sort(function (a, b) { return b - a; })[0];
    return latest ? new Date(latest).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST" : "No source verification";
  }

  function oldestCriticalAgeLabel(assessment) {
    var critical = assessment && assessment.criticalSources || [];
    if (!critical.length) return "No critical source data";
    var sorted = critical.slice().sort(function (a, b) {
      return (b.ageMinutes || 0) - (a.ageMinutes || 0);
    });
    return sorted[0].dataAge || "Data age unavailable";
  }

  function updateStatusLabels(city, assessment) {
    Array.prototype.slice.call(document.querySelectorAll('[data-last-success-for="' + city + '"]')).forEach(function (node) {
      node.textContent = assessment.lastSuccessfulUpdate;
    });
    Array.prototype.slice.call(document.querySelectorAll('[data-last-verification-for="' + city + '"]')).forEach(function (node) {
      node.textContent = latestVerificationLabel(assessment.sources);
    });
    Array.prototype.slice.call(document.querySelectorAll('[data-data-age-for="' + city + '"]')).forEach(function (node) {
      node.textContent = oldestCriticalAgeLabel(assessment);
    });
    Array.prototype.slice.call(document.querySelectorAll('[data-source-freshness-for="' + city + '"]')).forEach(function (node) {
      node.textContent = assessment.advisoryStatus;
    });
  }

  function renderRiskText(target, risk, assessment, context, stamp) {
    if (!global.CommuteAdvisoryEngine || risk.riskLevel === "unavailable") {
      target.replaceChildren(warningElement("Live advisory unavailable. Please verify official sources before travel."));
      return;
    }
    if (assessment.criticalStale && !(global.ESC_CONFIG && global.ESC_CONFIG.ALLOW_STALE_FALLBACK === true)) {
      target.replaceChildren(warningElement("STALE DATA - normal advisory guidance is hidden. Verify official sources before travel."));
      return;
    }
    target.replaceChildren(global.CommuteAdvisoryEngine.renderAdvisoryElement({
      city: context.city,
      riskLevel: risk.riskLevel,
      weatherStatus: context.weatherStatus,
      rainIntensity: context.rainIntensity,
      trafficStatus: context.trafficStatus,
      transportStatus: context.transportStatus,
      sourceFreshness: assessment.advisoryStatus,
      emergencyFlag: context.emergencyFlag,
      lastUpdated: stamp,
      confidenceLevel: assessment.confidenceLevel
    }));
  }

  async function renderOptionalSummaries(target, context, sources, risk, assessment) {
    if (!global.OptionalAISummary || !global.OptionalAISummary.isEnabled()) return;
    var summaries = await global.OptionalAISummary.summarizeSections(context, sources, risk, assessment);
    var element = global.OptionalAISummary.renderSummariesElement(summaries);
    if (element) target.appendChild(element);
  }

  async function initializePage(options) {
    if (global.SourceRegistry && global.SourceRegistry.load) {
      await global.SourceRegistry.load();
    }
    var stamp = options && options.stamp || new Date().toISOString();
    var advisoryTargets = Array.prototype.slice.call(document.querySelectorAll("[data-rule-advisory]"));
    var healthTargets = Array.prototype.slice.call(document.querySelectorAll("[data-source-health]"));
    var verificationTargets = Array.prototype.slice.call(document.querySelectorAll("[data-source-verification]"));
    var pageAssessment = null;

    for (var i = 0; i < advisoryTargets.length; i += 1) {
      var target = advisoryTargets[i];
      var context = contextFromElement(target);
      var refreshAttempt = options && options.refreshAttempt || null;
      var sources = await loadSources(context);
      sources = recordRefreshLifecycle(sources, refreshAttempt);
      var assessment = global.SourceHealth.assess(sources);
      var risk = global.RiskEngine.calculate(assessment, context);
      target.setAttribute("data-pipeline-risk", risk.riskLevel);
      renderRiskText(target, risk, assessment, context, stamp);
      await renderOptionalSummaries(target, context, sources, risk, assessment);
      pageAssessment = pageAssessment || assessment;

      healthTargets.forEach(function (healthTarget) {
        if (healthTarget.getAttribute("data-city") === context.city) {
          healthTarget.replaceChildren(global.SourceHealth.renderSourceHealthElement(sources));
        }
      });
      verificationTargets.forEach(function (verificationTarget) {
        if (verificationTarget.getAttribute("data-city") === context.city) {
          verificationTarget.replaceChildren(global.SourceVerification.renderVerificationPanelElement(sources, context.city));
        }
      });

      Array.prototype.slice.call(document.querySelectorAll('[data-confidence-for="' + context.city + '"]')).forEach(function (node) {
        node.textContent = "Advisory status: " + assessment.advisoryStatus + " | Risk: " + risk.label + " | Data confidence: " + assessment.confidenceLevel;
      });
      updateStatusLabels(context.city, assessment);
    }

    for (var h = 0; h < healthTargets.length; h += 1) {
      var healthTarget = healthTargets[h];
      if (healthTarget.innerHTML.trim()) continue;
      var context = contextFromElement(healthTarget);
      var sources = await loadSources(context);
      sources = recordRefreshLifecycle(sources, options && options.refreshAttempt);
      var assessment = global.SourceHealth.assess(sources);
      healthTarget.replaceChildren(global.SourceHealth.renderSourceHealthElement(sources));
      verificationTargets.forEach(function (verificationTarget) {
        if (verificationTarget.getAttribute("data-city") === context.city) {
          verificationTarget.replaceChildren(global.SourceVerification.renderVerificationPanelElement(sources, context.city));
        }
      });
      pageAssessment = pageAssessment || assessment;
    }

    if (!pageAssessment) {
      pageAssessment = global.SourceHealth.assess([createSource({
        sourceName: "Portal source",
        sourceType: "advisory",
        city: "Portal",
        freshness: "unavailable",
        errorMessage: "No configured data feeds."
      })]);
    }

    var existingBanner = document.querySelector("[data-global-source-banner]");
    var banner = global.SourceHealth.renderGlobalBannerElement(pageAssessment);
    banner.setAttribute("data-global-source-banner", "true");
    if (existingBanner) {
      existingBanner.replaceWith(banner);
    } else {
      document.body.insertBefore(banner, document.body.firstChild);
    }
    return pageAssessment;
  }

  global.SourceAdapters = global.SourceAdapters || {};
  global.SourceAdapters.createSource = createSource;
  global.DashboardRenderer = {
    contextFromElement: contextFromElement,
    createSource: createSource,
    validateSource: validateSource,
    loadSources: loadSources,
    recordRefreshLifecycle: recordRefreshLifecycle,
    renderOptionalSummaries: renderOptionalSummaries,
    updateStatusLabels: updateStatusLabels,
    initializePage: initializePage
  };
}(window));
