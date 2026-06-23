const { dedupeAlerts } = require("./alertDedupe");
const { normalizeAlert, normalizeLocation } = require("./normalizeAlert");

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function routeLocationTokens(route = {}) {
  const values = [
    route.origin && route.origin.label,
    route.destination && route.destination.label,
    route.summary,
    route.mode,
    ...(Array.isArray(route.areas) ? route.areas : []),
    ...(Array.isArray(route.waypoints) ? route.waypoints.map((point) => point.label || point.name || point.address || "") : []),
    ...(Array.isArray(route.steps) ? route.steps.map((step) => [step.instruction, step.name, step.roadName, step.stationName].filter(Boolean).join(" ")) : [])
  ];
  return values.flatMap((value) => {
    const text = asText(value);
    if (!text) return [];
    return [normalizeLocation(text), text.toLowerCase()];
  }).filter(Boolean);
}

function alertMatchesRoute(alert, tokens) {
  const normalizedLocation = asText(alert.normalizedLocation);
  const locationName = asText(alert.locationName).toLowerCase();
  const message = asText(alert.message).toLowerCase();
  if (!tokens.length) return false;
  return tokens.some((token) => {
    if (!token || token === "unknown") return false;
    return normalizedLocation === token || locationName.includes(token) || message.includes(token);
  });
}

function overlayAlertsOnRoute(route = {}, rawAlerts = [], options = {}) {
  const city = options.city || route.city || "";
  const normalizedAlerts = (Array.isArray(rawAlerts) ? rawAlerts : []).map((alert) => {
    return alert && alert.dedupeKey ? alert : normalizeAlert(alert, {
      city,
      eventType: alert && alert.eventType || "route",
      computedAt: options.computedAt,
      verifiedAt: options.verifiedAt
    });
  });
  const dedupedAlerts = dedupeAlerts(normalizedAlerts, { city, computedAt: options.computedAt });
  const tokens = routeLocationTokens(route);
  const affectedAlerts = dedupedAlerts.filter((alert) => alertMatchesRoute(alert, tokens));
  const unaffectedAlerts = dedupedAlerts.filter((alert) => !affectedAlerts.includes(alert));
  return {
    routeId: route.id || "",
    affectedAlerts,
    unaffectedAlerts,
    affectedAlertCount: affectedAlerts.length,
    checkedAreas: Array.from(new Set(tokens)),
    status: affectedAlerts.length ? "affected" : "clear"
  };
}

function overlayAlertsOnRoutes(routes = [], alerts = [], options = {}) {
  return (Array.isArray(routes) ? routes : []).map((route) => {
    const overlay = overlayAlertsOnRoute(route, alerts, options);
    return Object.assign({}, route, { alertOverlay: overlay });
  });
}

module.exports = {
  alertMatchesRoute,
  overlayAlertsOnRoute,
  overlayAlertsOnRoutes,
  routeLocationTokens
};
