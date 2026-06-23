(function (global) {
  "use strict";

  var DOMAIN_TYPES = [
    "weather",
    "traffic",
    "transport",
    "waterlogging",
    "emergency",
    "sourceHealth",
    "commuteRisk",
    "advisory"
  ];

  function domain(name, data, options) {
    var config = options || {};
    var hasData = data !== null && data !== undefined && !(Array.isArray(data) && data.length === 0);
    return {
      domainName: name,
      status: config.status || (hasData ? "available" : "unavailable"),
      data: hasData ? data : config.emptyValue || null,
      errorMessage: config.errorMessage || (hasData ? "" : name + " data unavailable."),
      sourceStatus: config.sourceStatus || "unavailable",
      requiredForRisk: config.requiredForRisk === true
    };
  }

  function commuteRiskDomain(city, riskLevel, sourceStatus) {
    var usable = sourceStatus === "live" || sourceStatus === "stale";
    return domain("commuteRisk", {
      city: city,
      riskLevel: usable ? riskLevel : "unavailable",
      usableForDecision: usable
    }, {
      sourceStatus: sourceStatus,
      requiredForRisk: true,
      status: usable ? "available" : "unavailable",
      errorMessage: usable ? "" : "Commute risk is blocked until critical source freshness is verified."
    });
  }

  function normalizedGroups(data, city) {
    return global.NormalizedAlerts && global.NormalizedAlerts.sectionsFromDashboardData
      ? global.NormalizedAlerts.sectionsFromDashboardData(data || {}, city)
      : { groups: {}, dedupedAlerts: [], sections: { criticalAlerts: [], commuteWarnings: [], sourceUpdates: [] } };
  }

  function fromMumbai(raw) {
    var data = raw || {};
    var normalized = normalizedGroups(data, "Mumbai");
    var alerts = normalized.groups;
    var weather = data.weather || null;
    if (weather) weather = Object.assign({}, weather, { alerts: alerts.weather_alerts || [] });
    var transport = {
      lineStatus: data.line_status || null,
      trainAlerts: alerts.train_alerts || [],
      metroLines: data.metro_lines || [],
      monorail: data.monorail || null,
      naviMumbai: data.navi_mumbai || null
    };
    var weatherRisk = String(data.imd_alert_level || "").toLowerCase().match(/orange|red/) || Number(weather && weather.rain_pct || 0) >= 50;
    var transportRisk = [data.line_status && data.line_status.cr, data.line_status && data.line_status.wr, data.line_status && data.line_status.hr].some(function (item) {
      return item && item.status !== "ok";
    });
    return {
      weather: domain("weather", weather, { requiredForRisk: true }),
      traffic: domain("traffic", alerts.traffic_alerts || [], { emptyValue: [], requiredForRisk: true }),
      transport: domain("transport", transport, { requiredForRisk: true }),
      waterlogging: domain("waterlogging", alerts.waterlogging || [], { emptyValue: [] }),
      emergency: domain("emergency", data.emergency || alerts.safety_tips || [], { emptyValue: [] }),
      sourceHealth: domain("sourceHealth", data.source_note || "", { requiredForRisk: true }),
      dedupedAlerts: domain("dedupedAlerts", normalized.dedupedAlerts || [], { emptyValue: [] }),
      alertSections: domain("alertSections", normalized.sections || {}, { emptyValue: {} }),
      commuteRisk: commuteRiskDomain("Mumbai", weatherRisk ? "red" : transportRisk ? "amber" : "green", "demo"),
      advisory: domain("advisory", data.source_note || "", { sourceStatus: "demo" })
    };
  }

  function fromBengaluru(raw) {
    var data = raw || {};
    var normalized = normalizedGroups(data, "Bengaluru");
    var alerts = normalized.groups;
    var weather = data.weather || null;
    if (weather) weather = Object.assign({}, weather, { alerts: alerts.weather_alerts || [] });
    var transport = {
      metroRailStatus: data.metro_rail_status || null,
      metroAlerts: alerts.metro_alerts || [],
      plannedBlocks: data.planned_blocks || []
    };
    var weatherRisk = String(data.imd_level || "").toLowerCase().match(/orange|red/) || Number(weather && weather.rain_pct || 0) >= 50;
    var transportRisk = [data.metro_rail_status && data.metro_rail_status.purple, data.metro_rail_status && data.metro_rail_status.green, data.metro_rail_status && data.metro_rail_status.yellow, data.metro_rail_status && data.metro_rail_status.swr].some(function (item) {
      return item && item.status !== "ok";
    });
    return {
      weather: domain("weather", weather, { requiredForRisk: true }),
      traffic: domain("traffic", alerts.traffic_alerts || [], { emptyValue: [], requiredForRisk: true }),
      transport: domain("transport", transport, { requiredForRisk: true }),
      waterlogging: domain("waterlogging", alerts.waterlogging || [], { emptyValue: [] }),
      emergency: domain("emergency", alerts.safety_tips || [], { emptyValue: [] }),
      sourceHealth: domain("sourceHealth", data.source_note || "", { requiredForRisk: true }),
      dedupedAlerts: domain("dedupedAlerts", normalized.dedupedAlerts || [], { emptyValue: [] }),
      alertSections: domain("alertSections", normalized.sections || {}, { emptyValue: {} }),
      commuteRisk: commuteRiskDomain("Bengaluru", weatherRisk ? "red" : transportRisk ? "amber" : "green", "demo"),
      advisory: domain("advisory", data.source_note || "", { sourceStatus: "demo" })
    };
  }

  function sectionErrorHtml(label, message) {
    return "<div class=\"escd-section-error\" role=\"alert\"><strong>" + escapeHtml(label) + " unavailable</strong><span>" + escapeHtml(message || "This section could not be rendered. Other sections remain available.") + "</span></div>";
  }

  function escapeHtml(value) {
    return global.SafeRender.escapeText(value);
  }

  function appendText(parent, tagName, text, classValue) {
    return global.SafeRender.appendText(parent, tagName, text, classValue);
  }

  function sectionErrorElement(label, message) {
    var wrapper = document.createElement("div");
    wrapper.className = "escd-section-error";
    wrapper.setAttribute("role", "alert");
    appendText(wrapper, "strong", label + " unavailable");
    appendText(wrapper, "span", message || "This section could not be rendered. Other sections remain available.");
    return wrapper;
  }

  function renderDomainStatusElement(domains) {
    var section = document.createElement("section");
    section.className = "escd-domain-status";
    section.setAttribute("aria-label", "Independent dashboard data domains");
    appendText(section, "h2", "Data Domains");
    appendText(section, "p", "Each dashboard section is classified independently. If one domain fails, other domains can still render with their own source status.");
    DOMAIN_TYPES.forEach(function (name) {
      var item = domains && domains[name] ? domains[name] : domain(name, null);
      var row = document.createElement("div");
      row.className = "escd-domain-row";
      appendText(row, "strong", name);
      appendText(row, "span", item.status);
      appendText(row, "small", item.errorMessage || "Loaded independently");
      section.appendChild(row);
    });
    return section;
  }

  function renderDomainStatus(domains) {
    var list = DOMAIN_TYPES.map(function (name) {
      var item = domains && domains[name] ? domains[name] : domain(name, null);
      return "<div class=\"escd-domain-row\"><strong>" + escapeHtml(name) + "</strong><span>" + escapeHtml(item.status) + "</span><small>" + escapeHtml(item.errorMessage || "Loaded independently") + "</small></div>";
    }).join("");
    return "<section class=\"escd-domain-status\" aria-label=\"Independent dashboard data domains\"><h2>Data Domains</h2><p>Each dashboard section is classified independently. If one domain fails, other domains can still render with their own source status.</p>" + list + "</section>";
  }

  function safeSection(container, label, renderFn) {
    try {
      renderFn();
    } catch (error) {
      console.warn(label + " section failed", error);
      container.appendChild(sectionErrorElement(label, error && error.message));
    }
  }

  global.DashboardDomains = {
    DOMAIN_TYPES: DOMAIN_TYPES,
    domain: domain,
    fromMumbai: fromMumbai,
    fromBengaluru: fromBengaluru,
    renderDomainStatusElement: renderDomainStatusElement,
    renderDomainStatus: renderDomainStatus,
    sectionErrorElement: sectionErrorElement,
    sectionErrorHtml: sectionErrorHtml,
    safeSection: safeSection
  };
}(window));
