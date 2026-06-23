(function (global) {
  "use strict";

  var EVENT_TYPES = {
    weather_alerts: "weather",
    traffic_alerts: "traffic",
    train_alerts: "transport",
    metro_alerts: "transport",
    ticker_alerts: "ticker",
    social_updates: "social",
    safety_tips: "safety",
    route_alerts: "route",
    ai_alerts: "ai",
    ai_summaries: "ai",
    waterlogging: "waterlogging"
  };
  var SEVERITY = {
    r: "red",
    red: "red",
    high: "red",
    a: "amber",
    amber: "amber",
    orange: "amber",
    yellow: "amber",
    med: "amber",
    medium: "amber",
    g: "green",
    green: "green",
    low: "green"
  };
  var EVENT_ALIASES = {
    "water logging": "waterlogging",
    "water-logging": "waterlogging",
    flooding: "waterlogging",
    waterlogged: "waterlogging",
    congestion: "traffic",
    "traffic jam": "traffic",
    "rail delay": "rail-delay",
    "train delay": "rail-delay",
    "metro delay": "metro-delay",
    thunderstorm: "storm",
    "heavy rain": "storm",
    "road closure": "closure",
    closed: "closure"
  };
  var LOCATION_ALIASES = {
    "elphinstone road": "prabhadevi",
    "elphinstone rd": "prabhadevi",
    "minto bridge": "minto road",
    "minto road underpass": "minto road",
    orr: "outer ring road",
    "outer ring rd": "outer ring road",
    cst: "csmt",
    vt: "csmt"
  };
  var SCORE_LABELS = ["Informational", "Low", "Moderate", "High", "Critical"];
  var CONFIDENCE_RANK = { fallback: 0, historical: 1, likely: 2, confirmed: 3 };

  function text(value) {
    return global.SafeRender ? global.SafeRender.safeText(value) : String(value || "");
  }

  function stripMarkup(value) {
    return text(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  }

  function slug(value) {
    return text(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "unknown";
  }

  function cleanWords(value) {
    return text(value).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  function normalizeLocation(value) {
    var clean = cleanWords(value);
    return LOCATION_ALIASES[clean] || clean || "unknown";
  }

  function normalizeEventType(value) {
    var clean = cleanWords(value);
    if (EVENT_ALIASES[clean]) return EVENT_ALIASES[clean];
    if (/water|flood/.test(clean)) return "waterlogging";
    if (/traffic|congestion|jam/.test(clean)) return "traffic";
    if (/rail|train|local/.test(clean) && /delay|late|disrupt/.test(clean)) return "rail-delay";
    if (/metro|subway/.test(clean) && /delay|late|disrupt/.test(clean)) return "metro-delay";
    if (/storm|rain|thunder|wind/.test(clean)) return "storm";
    if (/clos|shut|block/.test(clean)) return "closure";
    return slug(clean || value);
  }

  function roundTimeWindow(value) {
    var time = Date.parse(value || "");
    if (!Number.isFinite(time)) return "unknown-time";
    var windowMs = 15 * 60 * 1000;
    return new Date(Math.floor(time / windowMs) * windowMs).toISOString();
  }

  function severity(value) {
    return SEVERITY[String(value || "").toLowerCase()] || "amber";
  }

  function floodClassificationFor(item) {
    var words = cleanWords([
      item && item.eventType,
      item && item.message,
      item && item.locationName,
      item && item.evidenceType,
      item && item.confidence,
      item && item.sourceFreshness,
      item && item.verificationStatus,
      item && item.status
    ].join(" "));
    if (!/flood|waterlog/.test(words)) return "";
    if (/fallback|demo|mock|sample/.test(words)) return "fallback/demo estimate";
    if (/historical|hotspot|flood prone|floodprone|prone location|known flood/.test(words)) return "historical flood-prone location";
    if (/confirmed|verified|official|live|active|reported|ongoing/.test(words) && !/risk|possible|likely|may|watch/.test(words)) return "confirmed live flooding";
    if (/confirmed|verified|official|live|active|reported|ongoing/.test(words) && /(flooding|waterlogging).*(reported|active|ongoing)|(reported|active|ongoing).*(flooding|waterlogging)|active flooding|live flooding/.test(words)) return "confirmed live flooding";
    if (/rain|risk|possible|likely|may|watch|warning|signal|forecast|source/.test(words)) return "likely risk from rain/source signals";
    return "fallback/demo estimate";
  }

  function sourceUrl(value) {
    if (!global.SafeRender) return "";
    return global.SafeRender.sanitizeUrl(value || "", { allowedProtocols: ["http:", "https:"] });
  }

  function inferLocation(item) {
    return item.locationName || item.location || item.route || item.name || item.area || item.line || item.handle || "";
  }

  function inferMessage(item) {
    if (typeof item === "string") return stripMarkup(item);
    return stripMarkup(item.message || item.text || item.content || item.note || item.advisory || item.title || item.name || "");
  }

  function inferSeverity(item) {
    if (typeof item === "string") return "amber";
    return severity(item.severity || item.sev || item.risk || item.priority || item.level || item.status);
  }

  function clampScore(value) {
    var score = Number(value);
    if (!Number.isFinite(score)) return 2;
    return Math.max(0, Math.min(4, Math.round(score)));
  }

  function severityScoreFor(item, eventType, message, severityValue) {
    if (item && Object.prototype.hasOwnProperty.call(item, "severityScore")) return clampScore(item.severityScore);
    var haystack = cleanWords([eventType, message, severityValue, item && item.floodClassification].join(" "));
    var score = severityValue === "red" ? 3 : severityValue === "amber" ? 2 : severityValue === "green" ? 1 : 2;
    if (/critical|extreme|life|evacuat|emergency|avoid travel|do not travel/.test(haystack)) score = Math.max(score, 4);
    if (/closure|closed|flood|waterlogging|storm|thunder|suspend|halt/.test(haystack)) score = Math.max(score, 3);
    if (/delay|divert|congestion|jam|slow|rail-delay|metro-delay/.test(haystack)) score = Math.max(score, 2);
    if (/info|notice|update/.test(haystack) && score < 2) score = 0;
    return clampScore(score);
  }

  function severityReason(score, eventType) {
    if (score >= 4) return "Critical commute impact detected from alert type, severity, or message content.";
    if (score === 3) return "High disruption risk detected for " + eventType + ".";
    if (score === 2) return "Moderate commute disruption possible for " + eventType + ".";
    if (score === 1) return "Low commute impact indicated by source data.";
    return "Informational source update with no direct commute disruption.";
  }

  function recommendedAction(score) {
    if (score >= 4) return "Avoid non-essential travel. Follow official advisories and use work-from-home or delay commute where possible.";
    if (score === 3) return "Use caution, allow extra time, avoid affected locations, and verify official sources before travel.";
    if (score === 2) return "Expect delays. Check weather, traffic, and transport sources before leaving.";
    if (score === 1) return "Normal commute possible with routine source checks before travel.";
    return "Informational update. No immediate commute action required.";
  }

  function sourceConfidence(sourceId, sourceName, sourceUrlValue, verifiedAt) {
    if ((sourceId || sourceName) && sourceUrlValue && verifiedAt) return "high";
    if ((sourceId || sourceName) && (sourceUrlValue || verifiedAt)) return "medium";
    return "low";
  }

  function isOfficialSource(item) {
    var sourceType = cleanWords(item && item.sourceType || "");
    return Boolean(item && item.isOfficialSource === true) || /official|government|transport operator|transport_operator/.test(sourceType);
  }

  function evidenceType(item, official) {
    var words = cleanWords([
      item && item.evidenceType,
      item && item.sourceFreshness,
      item && item.verificationStatus,
      item && item.status,
      item && item.sourceStatus,
      item && item.eventType,
      item && item.sourceName
    ].join(" "));
    if (/fallback|demo|mock|sample/.test(words)) return "fallback_data";
    if (/historical|hotspot|pattern/.test(words)) return "historical_pattern";
    if (official && item && item.verifiedAt) return "official_verified_source";
    if (item && (item.sourceId || item.sourceName || item.sourceUrl)) return "source_metadata";
    return "fallback_data";
  }

  function confidenceFor(item, official, evidence) {
    var explicit = cleanWords(item && item.confidence || "");
    var aiOnly = /(^|[^a-z])ai([^a-z]|$)|generated|llm/.test(cleanWords([item && item.eventType, item && item.sourceType, item && item.evidenceType].join(" ")));
    var explicitFallback = /fallback|demo|mock|sample/.test(cleanWords([item && item.evidenceType, item && item.sourceFreshness, item && item.verificationStatus, item && item.status, item && item.sourceStatus].join(" ")));
    if (CONFIDENCE_RANK.hasOwnProperty(explicit)) {
      if (aiOnly && explicit === "confirmed") return item && (item.sourceId || item.sourceName || item.sourceUrl || item.sourceCount) ? "likely" : "fallback";
      return explicit;
    }
    if (aiOnly) return item && (item.sourceId || item.sourceName || item.sourceUrl || item.lastSeenAt || Number(item.sourceCount) > 0) ? "likely" : "fallback";
    if (explicitFallback) return "fallback";
    if (evidence === "historical_pattern") return "historical";
    if (official && item && item.verifiedAt && item.sourceUrl) return "confirmed";
    if (item && Number(item.sourceCount) > 1 && (item.verifiedAt || item.lastSeenAt)) return "likely";
    if (evidence === "fallback_data") return "fallback";
    if (item && (item.sourceId || item.sourceName || item.sourceUrl) && (item.verifiedAt || item.lastSeenAt)) return "likely";
    return "fallback";
  }

  function confidenceReason(confidence, item, official, evidence) {
    if (item && item.confidenceReason) return text(item.confidenceReason);
    if (confidence === "confirmed") return "Alert is backed by an official source with verification metadata.";
    if (confidence === "likely") return "Alert has source metadata but is not fully confirmed as official and current.";
    if (confidence === "historical") return "Alert is based on known historical patterns or recurring hotspot data.";
    if (evidence === "fallback_data") return "Alert lacks verified live source evidence and is treated as fallback data.";
    return official ? "Official-source metadata is present but verification is incomplete." : "Source evidence is incomplete.";
  }

  function sourceCount(item) {
    var count = Number(item && item.sourceCount);
    if (item && item.sourceCount !== "" && item.sourceCount !== null && item.sourceCount !== undefined && Number.isFinite(count)) return Math.max(0, Math.round(count));
    if (item && Array.isArray(item.supportingSources)) return item.supportingSources.length;
    if (item && Array.isArray(item.mergedSourceIds)) return item.mergedSourceIds.length;
    return item && (item.sourceId || item.sourceName || item.sourceUrl) ? 1 : 0;
  }

  function expiresAtFor(eventType, publishedAt, verifiedAt, computedAt, explicit) {
    if (explicit) return text(explicit);
    var basis = Date.parse(publishedAt || verifiedAt || computedAt);
    if (!Number.isFinite(basis)) return "";
    var minutes = eventType === "safety" ? 240 : eventType === "weather" || eventType === "storm" ? 60 : 30;
    return new Date(basis + minutes * 60000).toISOString();
  }

  function normalizeAlert(input, context) {
    var item = typeof input === "object" && input !== null ? input : { message: input };
    var cfg = context || {};
    var city = text(item.city || cfg.city || "Unknown");
    var eventType = normalizeEventType(item.eventType || cfg.eventType || inferMessage(item) || "advisory");
    var message = inferMessage(item);
    var locationName = text(inferLocation(item));
    var sourceId = text(item.sourceId || cfg.sourceId || "");
    var sourceName = text(item.sourceName || cfg.sourceName || item.handle || "");
    var publishedAt = text(item.publishedAt || item.time || item.timestamp || cfg.publishedAt || "");
    var verifiedAt = text(item.verifiedAt || cfg.verifiedAt || "");
    var normalizedLocation = normalizeLocation(item.normalizedLocation || locationName || city);
    var timeWindow = text(item.timeWindow || item.window || cfg.timeWindow || roundTimeWindow(publishedAt || verifiedAt));
    var dedupeKey = [normalizedLocation, slug(eventType), timeWindow || "unknown-time"].join("|");
    var severityValue = inferSeverity(item);
    var severityScore = severityScoreFor(item, eventType, message, severityValue);
    var computedAt = text(item.computedAt || cfg.computedAt || new Date().toISOString());
    var sanitizedSourceUrl = sourceUrl(item.sourceUrl || item.officialUrl || cfg.sourceUrl || "");
    var sourceType = text(item.sourceType || cfg.sourceType || "");
    var official = isOfficialSource(Object.assign({}, item, { sourceType: sourceType, sourceUrl: sanitizedSourceUrl }));
    var evidence = evidenceType(Object.assign({}, item, { sourceType: sourceType, sourceUrl: sanitizedSourceUrl, verifiedAt: verifiedAt }), official);
    var confidence = confidenceFor(Object.assign({}, item, { sourceType: sourceType, sourceUrl: sanitizedSourceUrl, verifiedAt: verifiedAt }), official, evidence);

    return {
      id: text(item.id || item.alertId || dedupeKey),
      city: city,
      locationName: locationName,
      normalizedLocation: normalizedLocation,
      eventType: eventType,
      severity: severityValue,
      severityScore: severityScore,
      severityLabel: text(item.severityLabel || SCORE_LABELS[severityScore]),
      severityReason: text(item.severityReason || severityReason(severityScore, eventType)),
      recommendedAction: text(item.recommendedAction || recommendedAction(severityScore)),
      sourceConfidence: text(item.sourceConfidence || sourceConfidence(sourceId, sourceName, sanitizedSourceUrl, verifiedAt)),
      confidence: confidence,
      confidenceReason: confidenceReason(confidence, item, official, evidence),
      evidenceType: text(item.evidenceType || evidence),
      sourceCount: sourceCount(item) || (sourceId || sourceName || sanitizedSourceUrl ? 1 : 0),
      isOfficialSource: official,
      computedAt: computedAt,
      expiresAt: expiresAtFor(eventType, publishedAt, verifiedAt, computedAt, item.expiresAt || cfg.expiresAt),
      sourceId: sourceId,
      sourceName: sourceName,
      sourceUrl: sanitizedSourceUrl,
      sourceType: sourceType,
      message: message,
      publishedAt: publishedAt,
      verifiedAt: verifiedAt,
      lastSeenAt: text(item.lastSeenAt || item.seenAt || cfg.lastSeenAt || verifiedAt || publishedAt || computedAt),
      floodClassification: text(item.floodClassification || cfg.floodClassification || floodClassificationFor({
        eventType: eventType,
        message: message,
        locationName: locationName,
        evidenceType: item.evidenceType || cfg.evidenceType || evidence,
        confidence: item.confidence || cfg.confidence || confidence,
        sourceFreshness: item.sourceFreshness || cfg.sourceFreshness || "",
        verificationStatus: item.verificationStatus || cfg.verificationStatus || "",
        status: item.status || cfg.status || ""
      })),
      timeWindow: timeWindow,
      dedupeKey: text(item.dedupeKey || dedupeKey)
    };
  }

  function normalizeList(items, context) {
    return (Array.isArray(items) ? items : []).map(function (item) {
      return normalizeAlert(item, context);
    });
  }

  function fromDashboardData(data, city) {
    var source = data || {};
    var groups = {};
    Object.keys(EVENT_TYPES).forEach(function (key) {
      groups[key] = normalizeList(source[key], {
        city: city || source.city || "",
        eventType: EVENT_TYPES[key],
        sourceId: source.sourceId || "",
        sourceName: source.sourceName || "",
        verifiedAt: source.verifiedAt || source.checkedAt || ""
      });
    });
    if (source.navi_mumbai && Array.isArray(source.navi_mumbai.alerts)) {
      groups.navi_mumbai_alerts = normalizeList(source.navi_mumbai.alerts, {
        city: city || source.city || "Mumbai",
        eventType: "traffic",
        sourceName: "Navi Mumbai source",
        verifiedAt: source.verifiedAt || source.checkedAt || ""
      });
    }
    return groups;
  }

  function severityRank(value) {
    if (value === "red") return 3;
    if (value === "amber") return 2;
    if (value === "green") return 1;
    return 0;
  }

  function highestScore(alerts) {
    return (alerts || []).reduce(function (best, alert) {
      var score = Number(alert.severityScore);
      return Number.isFinite(score) && score > best ? score : best;
    }, 0);
  }

  function priorityFor(alert) {
    if (Number(alert.severityScore) >= 3 || alert.severity === "red") return "criticalAlerts";
    if (["weather", "traffic", "transport", "waterlogging", "storm", "closure"].indexOf(alert.eventType) !== -1) return "commuteWarnings";
    return "sourceUpdates";
  }

  function mergeGroup(alerts) {
    var group = alerts || [];
    var first = group[0];
    if (!first) return null;
    var strongest = group.slice().sort(function (a, b) {
      return severityRank(b.severity) - severityRank(a.severity);
    })[0] || first;
    var messages = [];
    var supportingSources = [];
    var confidence = "fallback";
    var evidenceTypes = [];
    var official = false;
    group.forEach(function (alert) {
      if (alert.message && messages.indexOf(alert.message) === -1) messages.push(alert.message);
      var sourceLabel = alert.sourceName || alert.sourceId || "";
      if (sourceLabel && supportingSources.indexOf(sourceLabel) === -1) supportingSources.push(sourceLabel);
      if ((CONFIDENCE_RANK[alert.confidence] || 0) > (CONFIDENCE_RANK[confidence] || 0)) confidence = alert.confidence;
      if (alert.evidenceType && evidenceTypes.indexOf(alert.evidenceType) === -1) evidenceTypes.push(alert.evidenceType);
      if (alert.isOfficialSource === true) official = true;
    });
    return Object.assign({}, strongest, {
      id: first.dedupeKey,
      message: messages.join(" | ") || strongest.message,
      sourceName: supportingSources.join(", ") || strongest.sourceName,
      supportingSources: supportingSources,
      mergedCount: group.length,
      sourceCount: supportingSources.length || group.length,
      confidence: confidence,
      confidenceReason: "Merged alert confidence is based on the strongest supporting source evidence.",
      evidenceType: evidenceTypes[0] || strongest.evidenceType || "fallback_data",
      isOfficialSource: official,
      lastSeenAt: group.map(function (alert) { return alert.lastSeenAt || alert.verifiedAt || alert.publishedAt; }).filter(Boolean).sort().pop() || strongest.lastSeenAt,
      floodClassification: strongest.floodClassification || group.map(function (alert) { return alert.floodClassification; }).filter(Boolean)[0] || "",
      severityScore: highestScore(group),
      severityLabel: SCORE_LABELS[highestScore(group)],
      severityReason: severityReason(highestScore(group), strongest.eventType),
      recommendedAction: recommendedAction(highestScore(group))
    });
  }

  function dedupe(alerts) {
    var groups = {};
    (alerts || []).forEach(function (alert) {
      if (!alert) return;
      groups[alert.dedupeKey] = groups[alert.dedupeKey] || [];
      groups[alert.dedupeKey].push(alert);
    });
    return Object.keys(groups).map(function (key) {
      return mergeGroup(groups[key]);
    }).filter(Boolean);
  }

  function flattenGroups(groups) {
    return Object.keys(groups || {}).reduce(function (all, key) {
      return all.concat(Array.isArray(groups[key]) ? groups[key] : []);
    }, []);
  }

  function sectionDedupedAlerts(alerts) {
    return (alerts || []).reduce(function (sections, alert) {
      sections[priorityFor(alert)].push(alert);
      return sections;
    }, {
      criticalAlerts: [],
      commuteWarnings: [],
      sourceUpdates: []
    });
  }

  function sectionsFromDashboardData(data, city) {
    var groups = fromDashboardData(data, city);
    var dedupedAlerts = dedupe(flattenGroups(groups));
    return {
      groups: groups,
      dedupedAlerts: dedupedAlerts,
      sections: sectionDedupedAlerts(dedupedAlerts)
    };
  }

  function alertCardElement(alert) {
    alert = alert && alert.confidence && alert.evidenceType ? alert : normalizeAlert(alert || {}, { eventType: "advisory" });
    var card = document.createElement("article");
    card.className = "escd-alert-card escd-alert-" + alert.severity;
    global.SafeRender.appendText(card, "strong", alert.message || "Alert unavailable.");
    global.SafeRender.appendText(card, "span", [alert.severityScore + " - " + alert.severityLabel, alert.eventType, alert.locationName || alert.normalizedLocation, alert.timeWindow].filter(Boolean).join(" | "));
    global.SafeRender.appendText(card, "span", alert.recommendedAction || "Verify official sources before travel.");
    global.SafeRender.appendText(card, "small", "Reason: " + (alert.severityReason || "Severity computed from alert metadata.") + " Confidence: " + alert.confidence + " (" + alert.confidenceReason + ")");
    global.SafeRender.appendText(card, "small", "Evidence: " + alert.evidenceType + " | Sources: " + alert.sourceCount + " | Official: " + (alert.isOfficialSource ? "yes" : "no") + " | Verified: " + (alert.verifiedAt || "not verified") + " | Last seen: " + (alert.lastSeenAt || "unknown"));
    if (alert.floodClassification) {
      global.SafeRender.appendText(card, "small", "Flood classification: " + alert.floodClassification);
    }
    if (alert.supportingSources && alert.supportingSources.length) {
      global.SafeRender.appendText(card, "small", "Supporting sources: " + alert.supportingSources.join(", "));
    } else if (alert.sourceName) {
      global.SafeRender.appendText(card, "small", "Source: " + alert.sourceName);
    }
    return card;
  }

  function renderAlertSectionsElement(sections) {
    var wrapper = document.createElement("section");
    wrapper.className = "escd-alert-sections";
    [
      ["Critical Alerts", "criticalAlerts"],
      ["Commute Warnings", "commuteWarnings"],
      ["Source Updates", "sourceUpdates"]
    ].forEach(function (entry) {
      var title = entry[0];
      var key = entry[1];
      var section = document.createElement("div");
      section.className = "escd-alert-section";
      global.SafeRender.appendText(section, "h2", title);
      (sections && sections[key] || []).forEach(function (alert) {
        section.appendChild(alertCardElement(alert));
      });
      if (!(sections && sections[key] || []).length) {
        global.SafeRender.appendText(section, "p", "No alerts in this section.");
      }
      wrapper.appendChild(section);
    });
    return wrapper;
  }

  function renderAlertListElement(alerts) {
    var list = document.createElement("ul");
    list.className = "alist";
    dedupe(alerts).forEach(function (alert) {
      var item = document.createElement("li");
      item.className = "ai s" + (alert.severity === "red" ? "r" : alert.severity === "green" ? "g" : "a");
      global.SafeRender.appendText(item, "span", alert.eventType, "ai-ico");
      var body = document.createElement("span");
      body.className = "ai-txt";
      global.SafeRender.renderText(body, alert.message || "Alert unavailable.");
      item.appendChild(body);
      list.appendChild(item);
    });
    return list;
  }

  global.NormalizedAlerts = {
    dedupe: dedupe,
    fromDashboardData: fromDashboardData,
    normalizeAlert: normalizeAlert,
    normalizeAlertCollections: function (data, context) {
      var output = Object.assign({}, data || {});
      Object.keys(EVENT_TYPES).forEach(function (key) {
        if (Array.isArray(output[key])) output[key] = normalizeList(output[key], Object.assign({}, context || {}, { eventType: EVENT_TYPES[key] }));
      });
      if (output.navi_mumbai && Array.isArray(output.navi_mumbai.alerts)) {
        output.navi_mumbai = Object.assign({}, output.navi_mumbai, {
          alerts: normalizeList(output.navi_mumbai.alerts, Object.assign({}, context || {}, { eventType: "traffic" }))
        });
      }
      return output;
    },
    normalizeList: normalizeList,
    renderAlertListElement: renderAlertListElement,
    renderAlertSectionsElement: renderAlertSectionsElement,
    sectionDedupedAlerts: sectionDedupedAlerts,
    sectionsFromDashboardData: sectionsFromDashboardData
  };
}(window));
