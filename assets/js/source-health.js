(function (global) {
  "use strict";

  var CRITICAL_TYPES = global.DataFreshness ? global.DataFreshness.CRITICAL_TYPES : ["weather", "traffic", "transport", "emergency", "advisory"];

  function getConfig() {
    return global.ESC_CONFIG || { USE_DEMO_DATA: false, ENVIRONMENT: "production" };
  }

  function isDevelopmentHost() {
    var host = global.location && global.location.hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "";
  }

  function isDemoEnabled() {
    var config = getConfig();
    var stored = false;
    try {
      stored = global.localStorage && global.localStorage.getItem("ESC_USE_DEMO_DATA") === "true";
    } catch (error) {
      stored = false;
    }
    return config.USE_DEMO_DATA === true || (isDevelopmentHost() && stored);
  }

  function assess(sources) {
    var verifiedSources = global.SourceVerification ? global.SourceVerification.verifySources(sources || []) : sources || [];
    var health = global.DataFreshness.assess(verifiedSources);
    var failingCritical = health.criticalSources.filter(function (source) {
      return source.status === "stale" || source.status === "expired" || source.status === "unavailable" || source.status === "demo";
    });
    var allCriticalFailed = health.criticalSources.length > 0 && health.criticalSources.every(function (source) {
      return source.status === "expired" || source.status === "unavailable" || source.status === "demo";
    });
    var verificationMissing = health.sources.some(function (source) {
      return (!source.lastVerifiedAt && !source.verifiedAt) || source.verificationStatus === "unverified";
    });
    var warning = "";
    if (health.hasDemo) {
      warning = "DEMO DATA — NOT LIVE — DO NOT USE FOR TRAVEL DECISIONS. Verify official sources before travel.";
    } else if (health.hasExpired || health.hasUnavailable || allCriticalFailed || verificationMissing) {
      warning = "Live advisory unavailable. Please verify official sources before travel.";
    } else if (health.criticalStale) {
      warning = "STALE DATA - recent cached data is shown with timestamp. Verify official sources before travel.";
    }
    return Object.assign({}, health, {
      failingCriticalSources: failingCritical,
      allCriticalFailed: allCriticalFailed,
      verificationMissing: verificationMissing,
      warning: warning
    });
  }

  function getGlobalState(health) {
    if (!health) {
      return {
        status: "unavailable",
        label: "Live advisory unavailable",
        message: "No reliable live source is available. Verify official sources before travel.",
        className: "escd-global-red"
      };
    }
    if (health.hasDemo) {
      return {
        status: "demo",
        label: "Demo Mode — Not Live Data",
        message: "Demo Mode — Not Live Data",
        className: "escd-global-gray"
      };
    }
    if (health.hasExpired || health.hasUnavailable || health.criticalBlocked || health.verificationMissing) {
      return {
        status: "unavailable",
        label: "Critical sources unavailable or expired",
        message: "Live advisory unavailable. Please verify official sources before travel.",
        className: "escd-global-red"
      };
    }
    if (health.criticalStale) {
      return {
        status: "stale",
        label: "Some sources stale",
        message: "STALE DATA - recent cached data is shown with timestamp. Verify official sources before travel.",
        className: "escd-global-amber"
      };
    }
    return {
      status: "live",
      label: "Live data active",
      message: "Critical sources were updated within the last 10 minutes.",
      className: "escd-global-green"
    };
  }

  function className(status) {
    if (status === "live") return "escd-source-fresh";
    if (status === "stale") return "escd-source-stale";
    if (status === "expired") return "escd-source-expired";
    if (status === "demo") return "escd-source-demo";
    return "escd-source-unavailable";
  }

  function escapeHtml(value) {
    return global.SafeRender ? global.SafeRender.escapeText(value) : String(value || "");
  }

  function appendText(parent, tagName, text, classValue) {
    return global.SafeRender.appendText(parent, tagName, text, classValue);
  }

  function safeUrl(value) {
    var text = String(value || "").trim();
    if (!text) return "";
    if (text === "configured-live-source" || text.indexOf("configured-") === 0 || text === "local-risk-engine") return "";
    return global.SafeRender.sanitizeUrl(text, { allowedProtocols: ["http:", "https:"] });
  }

  function renderSourceHealthElement(sources) {
    var health = assess(sources);
    var emergencySources = health.sources.filter(function (source) {
      return source.sourceType === "emergency" || source.sourceCategory === "emergency" || source.sourceCategory === "police";
    });
    var emergencyStatus = emergencySources.length
      ? emergencySources.map(function (source) { return source.status; }).join(", ")
      : "unavailable";
    var fragment = document.createDocumentFragment();
    if (health.warning) {
      var bannerClass = health.hasDemo ? " escd-source-banner-demo" : health.criticalStale ? " escd-source-banner-stale" : "";
      appendText(fragment, "div", health.warning, "escd-source-banner" + bannerClass).setAttribute("role", "alert");
    }

    var summary = document.createElement("div");
    summary.className = "escd-health-summary";
    appendText(summary, "strong", "Source freshness status: " + health.advisoryStatus);
    appendText(summary, "span", "Data confidence: " + health.confidenceLevel);
    appendText(summary, "span", "Last successful fetch: " + health.lastSuccessfulUpdate);
    appendText(summary, "span", "Last source verification: " + latestVerificationLabel(health.sources));
    appendText(summary, "span", "Emergency status: " + emergencyStatus);
    fragment.appendChild(summary);

    var list = document.createElement("div");
    list.className = "escd-source-list";
    health.sources.forEach(function (source) {
      var row = document.createElement("div");
      row.className = "escd-source-row";
      appendText(row, "span", source.sourceType + ": " + source.status, "escd-source-pill " + className(source.status));
      appendText(row, "strong", source.sourceName);
      appendText(row, "span", "Source freshness status: " + source.status);
      appendText(row, "span", "Data age: " + source.dataAge);
      appendText(row, "span", "Confidence: " + source.confidenceLevel);
      appendText(row, "span", "Last successful fetch: " + (source.lastSuccessfulFetch || "No successful fetch"));
      appendText(row, "span", "Last source verification: " + (source.verifiedAt || "No source verification"));
      appendText(row, "span", "Expires at: " + (source.expiresAt || "Not available"));
      var linkWrap = document.createElement("span");
      var href = safeUrl(source.sourceUrl);
      if (href && source.officialSource === true) {
        linkWrap.appendChild(global.SafeRender.createSafeLink("Official source", href, { allowedProtocols: ["http:", "https:"] }));
      } else {
        linkWrap.textContent = source.sourceRegistryStatus === "not_registered" ? "Not in official source registry" : "No live source configured";
      }
      row.appendChild(linkWrap);
      appendText(row, "span", "Registry: " + (source.officialSource === true ? "official registered source" : "not official"));
      if (source.errorMessage) appendText(row, "small", source.errorMessage);
      list.appendChild(row);
    });
    fragment.appendChild(list);
    return fragment;
  }

  function latestVerificationLabel(sources) {
    var latest = (sources || [])
      .map(function (source) { return Date.parse(source.verifiedAt || ""); })
      .filter(function (time) { return Number.isFinite(time); })
      .sort(function (a, b) { return b - a; })[0];
    return latest ? new Date(latest).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST" : "No source verification";
  }

  function renderSourceHealth(sources) {
    var health = assess(sources);
    var emergencySources = health.sources.filter(function (source) {
      return source.sourceType === "emergency" || source.sourceCategory === "emergency" || source.sourceCategory === "police";
    });
    var emergencyStatus = emergencySources.length
      ? emergencySources.map(function (source) { return source.status; }).join(", ")
      : "unavailable";
    var bannerClass = health.hasDemo ? " escd-source-banner-demo" : health.criticalStale ? " escd-source-banner-stale" : "";
    var banner = health.warning ? "<div class=\"escd-source-banner" + bannerClass + "\" role=\"alert\">" + escapeHtml(health.warning) + "</div>" : "";
    var rows = health.sources.map(function (source) {
      var updated = escapeHtml(source.lastSuccessfulFetch || "No live update");
      var href = safeUrl(source.sourceUrl);
      var sourceLink = href ? "<a href=\"" + escapeHtml(href) + "\" target=\"_blank\" rel=\"noreferrer\">Official source</a>" : "No live source configured";
      var error = source.errorMessage ? "<small>" + escapeHtml(source.errorMessage) + "</small>" : "";
      return "<div class=\"escd-source-row\">" +
        "<span class=\"escd-source-pill " + className(source.status) + "\">" + escapeHtml(source.sourceType + ": " + source.status) + "</span>" +
        "<strong>" + escapeHtml(source.sourceName) + "</strong>" +
        "<span>Advisory status: " + escapeHtml(health.advisoryStatus) + "</span>" +
        "<span>Data age: " + escapeHtml(source.dataAge) + "</span>" +
        "<span>Confidence: " + escapeHtml(source.confidenceLevel) + "</span>" +
        "<span>Last successful fetch: " + updated + "</span>" +
        "<span>Expires at: " + escapeHtml(source.expiresAt || "Not available") + "</span>" +
        "<span>" + sourceLink + "</span>" +
        error +
      "</div>";
    }).join("");
    return banner +
      "<div class=\"escd-health-summary\">" +
        "<strong>Advisory status: " + escapeHtml(health.advisoryStatus) + "</strong>" +
        "<span>Data confidence: " + escapeHtml(health.confidenceLevel) + "</span>" +
        "<span>Last successful fetch: " + escapeHtml(health.lastSuccessfulUpdate) + "</span>" +
        "<span>Emergency status: " + escapeHtml(emergencyStatus) + "</span>" +
      "</div>" +
      "<div class=\"escd-source-list\">" + rows + "</div>";
  }

  function renderGlobalBannerElement(health) {
    var state = getGlobalState(health);
    var banner = document.createElement("div");
    banner.className = "escd-global-banner " + state.className;
    banner.setAttribute("role", "status");
    var text = document.createElement("div");
    appendText(text, "strong", state.label);
    appendText(text, "span", state.message);
    banner.appendChild(text);
    if (isDevelopmentHost()) {
      var label = document.createElement("label");
      label.className = "escd-demo-toggle";
      var input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("data-demo-toggle", "");
      input.checked = isDemoEnabled();
      label.appendChild(input);
      label.appendChild(document.createTextNode(" Enable demo data locally"));
      banner.appendChild(label);
    }
    return banner;
  }

  function renderGlobalBanner(health) {
    var state = getGlobalState(health);
    var demoToggle = "";
    if (isDevelopmentHost()) {
      demoToggle = "<label class=\"escd-demo-toggle\"><input type=\"checkbox\" data-demo-toggle " + (isDemoEnabled() ? "checked" : "") + "> Enable demo data locally</label>";
    }
    return "<div class=\"escd-global-banner " + state.className + "\" role=\"status\">" +
      "<div><strong>" + escapeHtml(state.label) + "</strong><span>" + escapeHtml(state.message) + "</span></div>" +
      demoToggle +
    "</div>";
  }

  function offsetIso(minutesAgo) {
    return new Date(Date.now() - minutesAgo * 60000).toISOString();
  }

  function sourcesFromElement(element, timestamp) {
    var city = element && element.getAttribute ? element.getAttribute("data-city") || "City" : "City";
    var freshness = element && element.getAttribute ? element.getAttribute("data-source-freshness") || "unavailable" : "unavailable";
    var now = timestamp || new Date().toISOString();
    var demo = isDemoEnabled();
    return CRITICAL_TYPES.map(function (type) {
      var source = {
        sourceName: city + " " + type + " source",
        sourceType: type,
        city: city,
        data: null,
        fetchedAt: "",
        lastSuccessfulFetch: "",
        expiresAt: "",
        status: "unavailable",
        sourceUrl: "",
        errorMessage: "No reliable live source is available."
      };
      if (global.SourceRegistry && global.SourceRegistry.enhanceSource) {
        source = global.SourceRegistry.enhanceSource(source);
      }
      if (freshness === "live") {
        source.data = { sourceStatus: "live" };
        source.fetchedAt = now;
        source.lastSuccessfulFetch = now;
        source.errorMessage = "";
      } else if (freshness === "stale") {
        source.data = { sourceStatus: "stale-cache" };
        source.fetchedAt = offsetIso(20);
        source.lastSuccessfulFetch = source.fetchedAt;
        source.errorMessage = "Live source is delayed; recent cached data is shown.";
      } else if (freshness === "expired") {
        source.data = { sourceStatus: "expired-cache" };
        source.fetchedAt = offsetIso(45);
        source.lastSuccessfulFetch = source.fetchedAt;
        source.errorMessage = "Cached data is expired and cannot be used for commute decisions.";
      } else if (freshness === "demo") {
        if (demo) {
          source.data = { sourceStatus: "demo" };
          source.status = "demo";
          source.fetchedAt = now;
          source.lastSuccessfulFetch = "";
          source.errorMessage = "DEMO DATA — NOT LIVE — DO NOT USE FOR TRAVEL DECISIONS.";
        } else {
          source.errorMessage = "Static demo data exists but is disabled by configuration.";
        }
      }
      return global.SourceVerification ? global.SourceVerification.verifySource(source) : source;
    });
  }

  function normalizeSource(source) {
    return global.DataFreshness.normalize(source);
  }

  function installDemoToggleHandler() {
    document.addEventListener("change", function (event) {
      var target = event.target;
      if (!target || !target.matches || !target.matches("[data-demo-toggle]")) return;
      try {
        global.localStorage.setItem("ESC_USE_DEMO_DATA", target.checked ? "true" : "false");
      } catch (error) {
        console.warn("Unable to persist demo toggle setting.", error);
      }
      global.location.reload();
    });
  }

  global.SourceHealth = {
    assess: assess,
    renderSourceHealthElement: renderSourceHealthElement,
    renderSourceHealth: renderSourceHealth,
    renderGlobalBannerElement: renderGlobalBannerElement,
    renderGlobalBanner: renderGlobalBanner,
    getGlobalState: getGlobalState,
    sourcesFromElement: sourcesFromElement,
    normalizeSource: normalizeSource,
    isDemoEnabled: isDemoEnabled,
    installDemoToggleHandler: installDemoToggleHandler
  };
}(window));
