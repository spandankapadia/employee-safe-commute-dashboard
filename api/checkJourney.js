const { geocodeJourney } = require("./geocode");
const { calculateRoutes } = require("./routing");
const { overlayAlertsOnRoutes } = require("../utils/alertOverlay");
const { rankRoutes } = require("../utils/routeRisk");
const { optionalAISummary, summarizeJourney } = require("../utils/journeySummary");
const { createJourneySafetyView } = require("../utils/journeySafetyUi");

async function planJourney(input = {}, providers = {}) {
  const city = input.city || "Unknown";
  const geocoded = await geocodeJourney({
    origin: input.origin || input.from,
    destination: input.destination || input.to,
    city
  }, providers.geocoder);

  if (geocoded.status !== "live") {
    return {
      city,
      status: "unavailable",
      stage: "geocode",
      geocoded,
      safetyUi: createJourneySafetyView({ status: "unavailable", stage: "geocode", geocoded }),
      message: "Journey planning unavailable because origin or destination could not be geocoded by a configured provider."
    };
  }

  const routing = await calculateRoutes({
    origin: geocoded.origin,
    destination: geocoded.destination,
    mode: input.mode || "commute",
    city
  }, providers.routing);

  if (routing.status !== "live") {
    return {
      city,
      status: "unavailable",
      stage: "routing",
      geocoded,
      routing,
      safetyUi: createJourneySafetyView({ status: "unavailable", stage: "routing", geocoded, routing }),
      message: "Journey planning unavailable because no configured routing or transit provider returned verified routes."
    };
  }

  const routesWithAlerts = overlayAlertsOnRoutes(routing.routes, input.alerts || [], {
    city,
    computedAt: input.checkedAt,
    verifiedAt: input.verifiedAt
  });
  const rankedRoutes = rankRoutes(routesWithAlerts, {
    sourceStatus: input.sourceStatus || routing.status,
    scoredAt: input.checkedAt
  });
  const selectedRoute = rankedRoutes[0] || null;
  const routeRisk = selectedRoute && selectedRoute.routeRisk || null;
  const summaryInput = {
    origin: geocoded.origin,
    destination: geocoded.destination,
    route: selectedRoute,
    routeRisk,
    alertOverlay: selectedRoute && selectedRoute.alertOverlay
  };
  const summary = providers.aiSummary
    ? await optionalAISummary(summaryInput, providers.aiSummary)
    : summarizeJourney(summaryInput);

  const result = {
    city,
    status: selectedRoute ? "planned" : "unavailable",
    stage: "complete",
    geocoded,
    routing,
    routes: rankedRoutes,
    selectedRoute,
    routeRisk,
    summary,
    message: selectedRoute ? summary.advisoryText : "No route could be scored safely."
  };
  return Object.assign(result, { safetyUi: createJourneySafetyView(result) });
}

function checkJourney(input = {}) {
  return {
    city: input.city || "Unknown",
    from: input.from || input.origin || "",
    to: input.to || input.destination || "",
    mode: input.mode || "",
    status: "unavailable",
    message: "Route advisory requires configured geocoding, routing/transit, and verified alert sources."
  };
}

module.exports = {
  checkJourney,
  planJourney
};
