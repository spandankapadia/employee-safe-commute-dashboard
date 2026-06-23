const { runWithTimeout } = require("../utils/requestManager");

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function validPoint(point) {
  return point && point.status === "live" && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng));
}

function normalizeRoute(route = {}, context = {}) {
  return {
    id: asText(route.id || route.routeId || "route-" + (context.index || 1)),
    name: asText(route.name || route.summary || "Route option " + (context.index || 1)),
    mode: asText(route.mode || context.mode || "commute"),
    origin: context.origin,
    destination: context.destination,
    durationMinutes: Number(route.durationMinutes || route.duration_min || 0),
    delayMinutes: Number(route.delayMinutes || route.delay_min || 0),
    distanceKm: Number(route.distanceKm || route.distance_km || 0),
    areas: Array.isArray(route.areas) ? route.areas : [],
    waypoints: Array.isArray(route.waypoints) ? route.waypoints : [],
    steps: Array.isArray(route.steps) ? route.steps : [],
    sourceName: asText(route.sourceName || "configured routing provider"),
    sourceUrl: asText(route.sourceUrl || ""),
    verifiedAt: asText(route.verifiedAt || new Date().toISOString()),
    sourceStatus: "live",
    status: "live"
  };
}

async function calculateRoutes({ origin, destination, mode = "commute", city = "" } = {}, provider) {
  if (!validPoint(origin) || !validPoint(destination)) {
    return {
      status: "unavailable",
      routes: [],
      errorMessage: "Routing requires successfully geocoded origin and destination."
    };
  }
  if (!provider || typeof provider.calculateRoutes !== "function") {
    return {
      status: "unavailable",
      routes: [],
      errorMessage: "No production routing or transit provider is configured."
    };
  }
  const managed = await runWithTimeout(({ signal }) => provider.calculateRoutes({ origin, destination, mode, city, signal }), {
    timeoutMs: 8000,
    critical: false,
    requestName: "routing:" + city + ":" + mode,
    logger: null
  });
  if (managed.ok) {
    const result = managed.value;
    const routes = (Array.isArray(result && result.routes) ? result.routes : []).map((route, index) => {
      return normalizeRoute(route, { origin, destination, mode, city, index: index + 1 });
    });
    return {
      status: routes.length ? "live" : "unavailable",
      routes,
      sourceName: asText(result && result.sourceName || "configured routing provider"),
      verifiedAt: asText(result && result.verifiedAt || new Date().toISOString()),
      errorMessage: routes.length ? "" : "Routing provider returned no route options."
    };
  }
  return {
    status: managed.status === "timeout" ? "timeout" : "failed",
    routes: [],
    errorClassification: managed.errorClassification,
    durationMs: managed.durationMs,
    errorMessage: managed.status === "timeout" ? "Routing provider timed out." : "Routing provider failed."
  };
}

module.exports = {
  calculateRoutes,
  normalizeRoute
};
