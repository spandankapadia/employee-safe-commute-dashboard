(function (global) {
  "use strict";

  function text(value) {
    return String(value === null || value === undefined ? "" : value).trim();
  }

  function affectedAlertsFor(result) {
    var route = result && result.selectedRoute || {};
    var routeRisk = result && result.routeRisk || route.routeRisk || {};
    var alerts = routeRisk.affectedAlerts || route.affectedAlerts || route.alertOverlay && route.alertOverlay.affectedAlerts || [];
    return Array.isArray(alerts) ? alerts : [];
  }

  function sourceFreshnessFor(result) {
    var route = result && result.selectedRoute || {};
    var routeRisk = result && result.routeRisk || route.routeRisk || {};
    var health = routeRisk.sourceHealth || {};
    if (health.expired) return "expired";
    if (health.unavailable) return "unavailable";
    return health.status || result && result.sourceFreshness || result && result.routing && result.routing.status || "unavailable";
  }

  function formatRisk(routeRisk) {
    var score = Number(routeRisk && routeRisk.severityScore);
    var safeScore = Number.isFinite(score) ? Math.max(0, Math.min(4, Math.round(score))) : "unavailable";
    return safeScore + " / 4" + (routeRisk && routeRisk.riskLabel ? " (" + routeRisk.riskLabel + ")" : "");
  }

  function aiSummaryLabel(summary) {
    if (summary && summary.generatedBy === "optional_ai_summary") return "AI summary of validated route";
    if (summary && summary.aiError) return "AI summary unavailable - showing rule-based validated route summary";
    return "Rule-based summary of validated route (AI disabled)";
  }

  function createJourneySafetyView(result) {
    var data = result || {};
    var route = data.selectedRoute || {};
    var routeRisk = data.routeRisk || route.routeRisk || {};
    var routing = data.routing || {};
    var summary = data.summary || {};
    var planned = data.status === "planned" && data.stage === "complete" && routing.status === "live";
    return {
      status: planned ? "validated" : "unavailable",
      validationText: planned ? "Validated by routing provider" : "Route validation unavailable",
      providerName: routing.sourceName || route.sourceName || "No routing provider configured",
      lastCheckedTime: routing.verifiedAt || route.verifiedAt || routeRisk.scoredAt || "",
      routeRiskScore: planned ? formatRisk(routeRisk) : "unavailable",
      affectedAlerts: affectedAlertsFor(data),
      sourceFreshness: sourceFreshnessFor(data),
      aiSummaryLabel: aiSummaryLabel(summary),
      summaryText: summary.summaryText || data.message || "Journey planning unavailable. Verify official sources before travel.",
      advisoryText: summary.advisoryText || data.message || "Verify official sources before travel.",
      routeRisk: routeRisk
    };
  }

  function appendField(parent, label, value) {
    var p = document.createElement("p");
    var strong = document.createElement("strong");
    global.SafeRender.renderText(strong, label + ":");
    p.appendChild(strong);
    p.appendChild(document.createTextNode(" "));
    p.appendChild(document.createTextNode(global.SafeRender.safeText(value || "Unavailable")));
    parent.appendChild(p);
  }

  function renderJourneySafetyElement(result) {
    var view = createJourneySafetyView(result);
    var section = document.createElement("section");
    section.className = "escd-journey-safety escd-journey-" + view.status;
    section.setAttribute("aria-label", "Journey planner safety result");
    global.SafeRender.appendText(section, "h2", view.validationText);
    appendField(section, "Provider", view.providerName);
    appendField(section, "Last checked", view.lastCheckedTime || "Unavailable");
    appendField(section, "Route risk score", view.routeRiskScore);
    appendField(section, "Source freshness", view.sourceFreshness);
    global.SafeRender.appendText(section, "h3", "Affected alerts");
    var list = document.createElement("ul");
    if (view.affectedAlerts.length) {
      view.affectedAlerts.forEach(function (alert) {
        var item = document.createElement("li");
        global.SafeRender.renderText(item, [
          alert.message || "Affected alert",
          "confidence: " + (alert.confidence || "fallback"),
          "source: " + (alert.sourceName || alert.sourceId || "Unknown source")
        ].join(" | "));
        list.appendChild(item);
      });
    } else {
      global.SafeRender.appendText(list, "li", "No affected alerts on the selected route.");
    }
    section.appendChild(list);
    global.SafeRender.appendText(section, "p", view.aiSummaryLabel, "escd-ai-summary-label");
    global.SafeRender.appendText(section, "p", view.summaryText);
    global.SafeRender.appendText(section, "p", view.advisoryText);
    return section;
  }

  function renderJourneySafety(container, result) {
    if (!container) return null;
    container.replaceChildren(renderJourneySafetyElement(result));
    return container;
  }

  global.JourneyPlannerUI = {
    aiSummaryLabel: aiSummaryLabel,
    createJourneySafetyView: createJourneySafetyView,
    renderJourneySafety: renderJourneySafety,
    renderJourneySafetyElement: renderJourneySafetyElement
  };
}(window));
