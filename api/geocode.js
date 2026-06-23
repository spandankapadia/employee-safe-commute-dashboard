const { runWithTimeout } = require("../utils/requestManager");

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function validCoordinate(value) {
  return value && Number.isFinite(Number(value.lat)) && Number.isFinite(Number(value.lng));
}

function normalizeGeocodeResult(input = {}, query = "") {
  if (!validCoordinate(input)) {
    return {
      query,
      status: "unavailable",
      errorMessage: "Geocode result is missing valid coordinates."
    };
  }
  return {
    query,
    label: asText(input.label || input.formattedAddress || query),
    lat: Number(input.lat),
    lng: Number(input.lng),
    confidence: asText(input.confidence || "confirmed"),
    sourceName: asText(input.sourceName || "configured geocoder"),
    sourceUrl: asText(input.sourceUrl || ""),
    verifiedAt: asText(input.verifiedAt || new Date().toISOString()),
    status: "live"
  };
}

async function geocodeLocation(input = {}, provider) {
  const query = asText(input.query || input.address || input.label);
  if (validCoordinate(input)) return normalizeGeocodeResult(input, query);
  if (!query) {
    return { query, status: "unavailable", errorMessage: "Origin or destination is missing." };
  }
  if (!provider || typeof provider.geocode !== "function") {
    return {
      query,
      status: "unavailable",
      errorMessage: "No production geocoding provider is configured."
    };
  }
  const managed = await runWithTimeout(({ signal }) => provider.geocode({ query, city: input.city || "", signal }), {
    timeoutMs: Number(input.timeoutMs || 8000),
    critical: false,
    requestName: "geocode:" + query,
    logger: input.logger === undefined ? null : input.logger
  });
  if (managed.ok) {
    return normalizeGeocodeResult(managed.value, query);
  }
  try {
    throw managed.error || new Error(managed.errorMessage || "Geocoding provider failed.");
  } catch (error) {
    return {
      query,
      status: managed.status === "timeout" ? "timeout" : "failed",
      errorClassification: managed.errorClassification,
      durationMs: managed.durationMs,
      errorMessage: managed.status === "timeout" ? "Geocoding provider timed out." : "Geocoding provider failed."
    };
  }
}

async function geocodeJourney({ origin, destination, city } = {}, provider) {
  const [originResult, destinationResult] = await Promise.all([
    geocodeLocation(Object.assign({ city }, typeof origin === "string" ? { query: origin } : origin), provider),
    geocodeLocation(Object.assign({ city }, typeof destination === "string" ? { query: destination } : destination), provider)
  ]);
  return {
    origin: originResult,
    destination: destinationResult,
    status: originResult.status === "live" && destinationResult.status === "live" ? "live" : "unavailable"
  };
}

module.exports = {
  geocodeJourney,
  geocodeLocation,
  normalizeGeocodeResult
};
