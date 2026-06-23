(function (global) {
  "use strict";

  // Rule-based safety advisory engine.
  // This module is deterministic, runs locally in the browser, and never calls
  // external model services. Keep any future model-assisted features optional
  // and separate from this safety-critical path.

  var RISK = {
    green: {
      label: "Green",
      headline: "Normal commute conditions",
      summary: "Normal commute is possible. Verify official sources before leaving.",
      action: "Use normal commute planning, keep a small time buffer, and check official city sources before departure."
    },
    amber: {
      label: "Amber",
      headline: "Delays possible",
      summary: "Delays are possible. Check weather, traffic, and transport status before travel and allow extra time.",
      action: "Allow extra time, keep a backup route, and prefer reliable public transport where it is operating normally."
    },
    red: {
      label: "Red",
      headline: "Avoid non-essential travel",
      summary: "Avoid non-essential travel. Follow official advisories and use work-from-home or delay commute where applicable.",
      action: "Delay travel where possible, follow official emergency advisories, and avoid flood-prone or disrupted routes."
    }
  };

  function normalizeRisk(value) {
    var risk = String(value || "green").toLowerCase();
    if (risk === "high") return "red";
    if (risk === "medium" || risk === "med" || risk === "yellow") return "amber";
    if (risk === "low") return "green";
    return RISK[risk] ? risk : "green";
  }

  function isStale(value) {
    return String(value || "fresh").toLowerCase() === "stale";
  }

  function compact(value, defaultText) {
    var text = String(value || "").trim();
    return text || defaultText;
  }

  function generateAdvisory(input) {
    var data = input || {};
    var riskLevel = normalizeRisk(data.riskLevel);
    var rule = RISK[riskLevel];
    var sourceStale = isStale(data.sourceFreshness);
    var emergency = Boolean(data.emergencyFlag);
    var parts = [
      rule.summary,
      "Weather: " + compact(data.weatherStatus, "check latest official update") + ".",
      "Rain: " + compact(data.rainIntensity, "not specified") + ".",
      "Traffic: " + compact(data.trafficStatus, "check traffic source") + ".",
      "Transport: " + compact(data.transportStatus, "check transport source") + "."
    ];

    if (sourceStale) {
      parts.push("Source warning: one or more sources may be stale; verify official sources before travel.");
    }

    if (emergency) {
      parts.push("Emergency guidance: follow official emergency instructions, avoid affected areas, and contact local emergency services or office security if needed.");
    }

    return {
      city: compact(data.city, "Selected city"),
      riskLevel: riskLevel,
      riskLabel: rule.label,
      headline: emergency ? "Emergency verification required" : rule.headline,
      summary: parts.join(" "),
      action: emergency ? "Prioritize safety, follow official advisories, and delay travel unless essential." : rule.action,
      sourceWarning: sourceStale,
      emergencyWarning: emergency,
      confidenceLevel: compact(data.confidenceLevel, "unknown"),
      lastUpdated: compact(data.lastUpdated, new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST")
    };
  }

  function generateRouteAdvisory(input) {
    var data = input || {};
    var advisory = generateAdvisory(data);
    var from = compact(data.from, "your origin");
    var to = compact(data.to, data.city || "your destination");
    var mode = compact(data.mode, advisory.riskLevel === "red" ? "delay travel or work from home" : "most reliable available mode");
    var avoid = compact(data.avoid, "known flood-prone roads, underpasses, and disrupted stations");
    var eta = advisory.riskLevel === "green" ? "Normal commute time plus 15-20 minutes buffer." : advisory.riskLevel === "amber" ? "Add 30-45 minutes and keep a backup route." : "Travel only if essential; delay until official sources confirm safe movement.";

    return [
      ["SAFE TO TRAVEL:", advisory.riskLevel === "red" ? "Avoid non-essential travel" : advisory.riskLevel === "amber" ? "Use caution" : "Yes, with normal caution"],
      ["RECOMMENDED MODE:", mode],
      ["BEST ROUTE:", "From " + from + " to " + to + ": choose the route with confirmed fresh weather, traffic, and transport updates."],
      ["CURRENT CONDITIONS:", advisory.summary],
      ["AVOID:", avoid],
      ["ETA:", eta],
      ["SOURCE CHECK:", advisory.sourceWarning ? "Sources may be stale. Verify official sources before departure." : "Sources marked fresh in the dashboard, but verify before leaving."],
      ["SAFETY NOTE:", advisory.action]
    ];
  }

  function appendText(parent, tagName, text, classValue) {
    return global.SafeRender.appendText(parent, tagName, text, classValue);
  }

  function appendStrongParagraph(parent, label, text) {
    return global.SafeRender.appendStrongParagraph(parent, label, text);
  }

  function escapeHtml(value) {
    return global.SafeRender.escapeText(value);
  }

  function renderAdvisoryElement(input) {
    var advisory = generateAdvisory(input);
    var wrapper = document.createElement("div");
    wrapper.className = "escd-rule-advisory escd-rule-" + advisory.riskLevel;
    global.SafeRender.renderAdvisoryText(wrapper, advisory);
    return wrapper;
  }

  function renderAdvisoryHtml(input) {
    var advisory = generateAdvisory(input);
    var warnings = "";
    if (advisory.sourceWarning) warnings += "<p><strong>Source warning:</strong> Official source freshness is stale or uncertain. Verify before travel.</p>";
    if (advisory.emergencyWarning) warnings += "<p><strong>Emergency:</strong> Follow official emergency instructions and avoid affected areas.</p>";
    return "<div class=\"escd-rule-advisory escd-rule-" + advisory.riskLevel + "\">" +
      "<h2>" + escapeHtml(advisory.headline) + "</h2>" +
      "<p>" + escapeHtml(advisory.summary) + "</p>" +
      "<p><strong>Recommended action:</strong> " + escapeHtml(advisory.action) + "</p>" +
      "<p><strong>Data confidence:</strong> " + escapeHtml(advisory.confidenceLevel) + "</p>" +
      warnings +
      "<p class=\"escd-rule-updated\">Rule-based advisory updated: " + escapeHtml(advisory.lastUpdated) + "</p>" +
      "</div>";
  }

  global.CommuteAdvisoryEngine = {
    generateAdvisory: generateAdvisory,
    generateRouteAdvisory: generateRouteAdvisory,
    renderAdvisoryElement: renderAdvisoryElement,
    renderAdvisoryHtml: renderAdvisoryHtml,
    normalizeRisk: normalizeRisk
  };
}(window));
