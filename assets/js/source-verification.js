(function (global) {
  "use strict";

  var CATEGORY_BY_TYPE = {
    weather: "weather",
    traffic: "traffic",
    transport: "transport",
    waterlogging: "civic_disaster",
    emergency: "emergency",
    advisory: "advisory"
  };
  var DISPLAY_CATEGORY = {
    weather: "Weather",
    traffic: "Traffic",
    rail: "Rail",
    transport: "Metro / Public Transport",
    metro_monorail: "Metro / Public Transport",
    civic: "Civic / Disaster Management",
    civic_disaster: "Civic / Disaster Management",
    emergency: "Emergency / Police",
    police: "Emergency / Police",
    navi_mumbai: "Emergency / Police",
    advisory: "Advisory"
  };
  var THRESHOLDS = {
    weather: { live: 10, expired: 30 },
    traffic: { live: 5, expired: 15 },
    rail: { live: 10, expired: 30 },
    transport: { live: 10, expired: 30 },
    metro_monorail: { live: 10, expired: 30 },
    civic: { live: 10, expired: 30 },
    civic_disaster: { live: 10, expired: 30 },
    emergency: { live: 5, expired: 10 },
    police: { live: 5, expired: 10 },
    navi_mumbai: { live: 5, expired: 10 },
    advisory: { live: 10, expired: 30 }
  };
  var FALLBACK = "Source verification unavailable - check official source before travel.";
  var REGISTRY_URL = (function () {
    var script = document.currentScript && document.currentScript.src || "";
    if (script.indexOf("/assets/js/source-verification.js") !== -1) {
      return script.replace("/assets/js/source-verification.js", "/assets/data/source-registry.json");
    }
    return "assets/data/source-registry.json";
  }());

  function parseTime(value) {
    var time = Date.parse(value || "");
    return Number.isFinite(time) ? time : null;
  }

  function minutesOld(value) {
    var time = parseTime(value);
    if (time === null) return Infinity;
    return Math.max(0, Math.round((Date.now() - time) / 60000));
  }

  function categoryFor(source) {
    return source.sourceCategory || CATEGORY_BY_TYPE[source.sourceType] || source.sourceType || "advisory";
  }

  function thresholdFor(source) {
    return THRESHOLDS[categoryFor(source)] || THRESHOLDS.advisory;
  }

  function expiresAt(value, source) {
    var time = parseTime(value);
    var limit = thresholdFor(source || {}).expired;
    return time === null ? "" : new Date(time + limit * 60000).toISOString();
  }

  function statusFor(source) {
    var fetchedAt = source.sourcePublishedAt || source.lastVerifiedAt || source.verifiedAt || source.lastSuccessfulFetch || source.fetchedAt || "";
    var age = minutesOld(fetchedAt);
    var threshold = thresholdFor(source);
    if (!source.sourceId || !source.sourceName || !source.sourceUrl) return "unverified";
    if (source.officialSource !== true) return "unverified";
    if (source.status === "demo") return "unverified";
    if (source.status === "unavailable" || !source.lastSuccessfulFetch) return "unavailable";
    if (age > threshold.expired || source.status === "expired") return "expired";
    if (age >= threshold.live || source.status === "stale") return "stale";
    return "verified";
  }

  function confidenceFor(status) {
    if (status === "verified") return "high";
    if (status === "stale") return "medium";
    return "low";
  }

  function severityFor(status, source) {
    if (status === "verified") return source.status === "live" ? "green" : "amber";
    if (status === "stale") return "amber";
    return "red";
  }

  function logFailure(source, status) {
    if (status === "verified") return;
    console.warn("Source verification failed", {
      sourceId: source.sourceId || "",
      sourceName: source.sourceName || "",
      city: source.city || "",
      category: categoryFor(source),
      verificationStatus: status
    });
  }

  function verifySource(source) {
    var item = Object.assign({}, source || {});
    if (global.SourceRegistry && global.SourceRegistry.enhanceSource) {
      item = global.SourceRegistry.enhanceSource(item);
    }
    var status = statusFor(item);
    var fetched = item.sourcePublishedAt || item.lastVerifiedAt || item.verifiedAt || item.lastSuccessfulFetch || item.fetchedAt || "";
    item.verifiedAt = status === "verified" || status === "stale" || status === "expired" ? fetched : "";
    item.lastVerifiedAt = item.lastVerifiedAt || item.verifiedAt;
    item.sourcePublishedAt = item.sourcePublishedAt || item.lastVerifiedAt || item.lastSuccessfulFetch || item.fetchedAt || "";
    item.expiresAt = expiresAt(fetched, item);
    item.verificationStatus = status;
    item.isOfficialSource = item.officialSource === true;
    item.confidenceLevel = confidenceFor(status);
    item.evidenceText = item.evidenceText || (status === "verified"
      ? "Registry source matched and current fetch/check is fresh."
      : status === "stale"
        ? "Registry source matched, but the last successful check is stale."
        : status === "expired"
          ? "Registry source matched, but the last successful check is expired."
          : FALLBACK);
    if (status === "unverified" || status === "unavailable") item.status = "unavailable";
    if (status === "stale") item.status = "stale";
    if (status === "expired") item.status = "expired";
    logFailure(item, status);
    return item;
  }

  function verifySources(sources) {
    return (sources || []).map(verifySource);
  }

  function alertFromSource(source, options) {
    var config = options || {};
    var verified = verifySource(source);
    var normalized = global.NormalizedAlerts && global.NormalizedAlerts.normalizeAlert
      ? global.NormalizedAlerts.normalizeAlert({
        id: config.alertId || [verified.city, verified.sourceType, verified.sourceId || "unregistered"].join("-").toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
        city: verified.city || "Unknown",
        eventType: config.category || categoryFor(verified),
        severity: config.severity || severityFor(verified.verificationStatus, verified),
        sourceId: verified.sourceId || "",
        sourceName: verified.sourceName || "Unverified source",
        sourceUrl: verified.sourceUrl || "",
        message: config.message || verified.errorMessage || verified.evidenceText,
        publishedAt: verified.sourcePublishedAt || verified.fetchedAt || "",
        verifiedAt: verified.verifiedAt || "",
        timeWindow: verified.expiresAt ? "Expires " + verified.expiresAt : "",
        locationName: verified.city || ""
      }) : null;
    return Object.assign(normalized || {
      id: config.alertId || [verified.city, verified.sourceType, verified.sourceId || "unregistered"].join("-").toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
      city: verified.city || "Unknown",
      locationName: verified.city || "",
      normalizedLocation: String(verified.city || "unknown").toLowerCase(),
      eventType: config.category || categoryFor(verified),
      severity: config.severity || severityFor(verified.verificationStatus, verified),
      sourceId: verified.sourceId || "",
      sourceName: verified.sourceName || "Unverified source",
      sourceUrl: verified.sourceUrl || "",
      message: config.message || verified.errorMessage || verified.evidenceText,
      publishedAt: verified.sourcePublishedAt || verified.fetchedAt || "",
      verifiedAt: verified.verifiedAt || "",
      timeWindow: verified.expiresAt || "",
      dedupeKey: [verified.city, verified.sourceType, verified.sourceId || "unregistered"].join("|")
    }, {
      alertId: normalized && normalized.id || config.alertId || "",
      category: normalized && normalized.eventType || config.category || categoryFor(verified),
      title: config.title || verified.sourceName || "Source verification",
      sourceId: verified.sourceId || "",
      sourceName: verified.sourceName || "Unverified source",
      sourceUrl: verified.sourceUrl || "",
      sourceType: verified.officialSourceType || verified.sourceType || "",
      fetchedAt: verified.fetchedAt || "",
      verifiedAt: verified.verifiedAt || "",
      expiresAt: verified.expiresAt || "",
      verificationStatus: verified.verificationStatus || "unverified",
      evidenceText: verified.evidenceText || "",
      confidenceLevel: verified.confidenceLevel || "low",
      isOfficialSource: verified.isOfficialSource === true
    });
  }

  function alertsFromSources(sources) {
    return verifySources(sources).map(function (source) {
      return alertFromSource(source);
    });
  }

  function blocksGreen(alerts) {
    return (alerts || []).some(function (alert) {
      return alert.verificationStatus === "unverified" ||
        alert.verificationStatus === "expired" ||
        alert.verificationStatus === "unavailable";
    });
  }

  function appendRow(parent, label, value) {
    global.SafeRender.appendText(parent, "span", label + ": " + (value || "Not available"));
  }

  function registryLinkForCity() {
    return REGISTRY_URL;
  }

  function groupAlerts(alerts) {
    return (alerts || []).reduce(function (groups, alert) {
      var label = DISPLAY_CATEGORY[alert.category] || alert.category || "Other";
      groups[label] = groups[label] || [];
      groups[label].push(alert);
      return groups;
    }, {});
  }

  function renderVerificationPanelElement(sources, city) {
    var alerts = alertsFromSources(sources);
    var section = document.createElement("section");
    section.className = "escd-verification-panel";
    section.setAttribute("aria-label", "Source verification");
    global.SafeRender.appendText(section, "h2", "Source Verification");
    global.SafeRender.appendText(section, "p", city ? city + " source traceability" : "Source traceability");

    var actions = document.createElement("div");
    actions.className = "escd-verification-actions";
    actions.appendChild(global.SafeRender.createSafeLink("Verify Official Sources", registryLinkForCity(city), {
      allowedProtocols: ["http:", "https:"],
      requireAbsolute: false,
      external: false
    }));
    section.appendChild(actions);

    if (!alerts.length) {
      global.SafeRender.appendText(section, "div", FALLBACK, "escd-data-warning").setAttribute("role", "alert");
      return section;
    }

    var groups = groupAlerts(alerts);
    Object.keys(DISPLAY_CATEGORY).map(function (key) { return DISPLAY_CATEGORY[key]; }).filter(function (value, index, list) {
      return list.indexOf(value) === index;
    }).forEach(function (label) {
      if (!groups[label]) return;
      var group = document.createElement("div");
      group.className = "escd-verification-group";
      global.SafeRender.appendText(group, "h3", label);
      groups[label].forEach(function (alert) {
        var row = document.createElement("article");
        row.className = "escd-verification-row escd-verification-" + alert.verificationStatus;
        global.SafeRender.appendText(row, "strong", alert.title || alert.sourceName || alert.eventType);
        appendRow(row, "Status", alert.verificationStatus === "verified" ? "Live / Verified" : alert.verificationStatus);
        appendRow(row, "Last verified", alert.verifiedAt);
        appendRow(row, "Expires", alert.expiresAt);
        appendRow(row, "Confidence", alert.confidenceLevel);
        appendRow(row, "Official source", alert.isOfficialSource ? "yes" : "no");
        appendRow(row, "Normalized event", alert.eventType);
        appendRow(row, "Location", alert.locationName || alert.normalizedLocation);
        if (alert.sourceUrl && alert.isOfficialSource) {
          var linkWrap = document.createElement("span");
          linkWrap.appendChild(global.SafeRender.createSafeLink("Open official source", alert.sourceUrl, { allowedProtocols: ["http:", "https:"] }));
          row.appendChild(linkWrap);
        }
        global.SafeRender.appendText(row, "small", alert.evidenceText || FALLBACK);
        if (alert.verificationStatus !== "verified") {
          global.SafeRender.appendText(row, "em", FALLBACK);
        }
        group.appendChild(row);
      });
      section.appendChild(group);
    });
    return section;
  }

  global.SourceVerification = {
    FALLBACK: FALLBACK,
    alertFromSource: alertFromSource,
    alertsFromSources: alertsFromSources,
    blocksGreen: blocksGreen,
    categoryFor: categoryFor,
    renderVerificationPanelElement: renderVerificationPanelElement,
    thresholdFor: thresholdFor,
    verifySource: verifySource,
    verifySources: verifySources
  };
}(window));
