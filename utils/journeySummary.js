function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function routeName(route = {}) {
  return route.name || route.summary || route.id || "Selected route";
}

function summarizeJourney(input = {}) {
  const route = input.route || input.selectedRoute || {};
  const risk = input.routeRisk || route.routeRisk || {};
  const overlay = input.alertOverlay || route.alertOverlay || {};
  const origin = input.origin || route.origin || {};
  const destination = input.destination || route.destination || {};
  const affected = overlay.affectedAlerts || [];
  const riskLevel = risk.riskLevel || "unavailable";
  const headline = riskLevel === "red"
    ? "Avoid or delay this journey"
    : riskLevel === "amber" ? "Use caution on this journey" : "Journey looks usable with routine checks";
  const alertText = affected.length
    ? affected.slice(0, 3).map((alert) => alert.message).join(" | ")
    : "No matching route alerts found.";
  return {
    headline,
    summaryText: [
      routeName(route) + " from " + asText(origin.label || origin.query || "origin") + " to " + asText(destination.label || destination.query || "destination") + ".",
      "Risk: " + (risk.riskLabel || riskLevel) + ".",
      "Confidence: " + asText(risk.confidence || "low") + ".",
      "Affected alerts: " + alertText
    ].join(" "),
    advisoryText: risk.recommendedAction || "Verify official sources before travel.",
    sourceNote: "Journey guidance is based on geocoded locations, routing data, normalized alerts, and local severity/confidence scoring.",
    confidenceNote: "AI may summarize this result only after the route and source data have already been verified and scored locally.",
    generatedBy: "rule_based_journey_summary"
  };
}

async function optionalAISummary(input = {}, aiClient) {
  if (!aiClient || typeof aiClient.summarizeJourney !== "function") {
    return summarizeJourney(input);
  }
  const safeInput = summarizeJourney(input);
  try {
    const result = await aiClient.summarizeJourney({
      summaryText: safeInput.summaryText.slice(0, 1000),
      advisoryText: safeInput.advisoryText.slice(0, 600),
      sourceNote: safeInput.sourceNote.slice(0, 400),
      confidenceNote: safeInput.confidenceNote.slice(0, 400)
    });
    return {
      headline: asText(result.headline || safeInput.headline).slice(0, 160),
      summaryText: asText(result.summaryText || safeInput.summaryText).slice(0, 1200),
      advisoryText: asText(result.advisoryText || safeInput.advisoryText).slice(0, 800),
      sourceNote: safeInput.sourceNote,
      confidenceNote: safeInput.confidenceNote,
      generatedBy: "optional_ai_summary"
    };
  } catch (error) {
    return Object.assign(safeInput, {
      generatedBy: "rule_based_journey_summary",
      aiError: "Optional AI journey summary unavailable."
    });
  }
}

module.exports = {
  optionalAISummary,
  summarizeJourney
};
