(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CityRiskLoader = api;
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const CITIES = Object.freeze(["mumbai", "delhi", "bengaluru"]);
  const LEVELS = Object.freeze(["unavailable", "green", "amber", "red"]);
  const FALLBACK = Object.freeze({
    mumbai: Object.freeze({ level: "unavailable", label: "Unavailable" }),
    delhi: Object.freeze({ level: "unavailable", label: "Unavailable" }),
    bengaluru: Object.freeze({ level: "unavailable", label: "Unavailable" })
  });

  function unavailableMap() {
    return {
      mumbai: { level: "unavailable", label: "Unavailable" },
      delhi: { level: "unavailable", label: "Unavailable" },
      bengaluru: { level: "unavailable", label: "Unavailable" }
    };
  }

  function validString(value) {
    return typeof value === "string" && value.trim().length > 0;
  }

  function normalizeCityRisk(city, payload) {
    if (!payload || payload.city !== city) return null;
    const rawLevel = payload.level || payload.riskLevel;
    if (!LEVELS.includes(rawLevel)) return null;
    if (rawLevel !== "unavailable" && payload.verifiedOfficialData !== true) return null;
    if (rawLevel !== "unavailable" && !validString(payload.lastVerification)) return null;
    return {
      level: rawLevel,
      label: validString(payload.label) ? payload.label.trim() :
        (validString(payload.riskLabel) ? payload.riskLabel.trim() : rawLevel[0].toUpperCase() + rawLevel.slice(1)),
      sourceFreshness: payload.sourceFreshness || "unavailable",
      lastVerification: payload.lastVerification || null,
      verifiedOfficialData: payload.verifiedOfficialData === true
    };
  }

  async function fetchCityRisk(city, fetchImpl) {
    const response = await fetchImpl(`/api/cap/city-risk?city=${encodeURIComponent(city)}`, {
      method: "GET",
      headers: { "Accept": "application/json" }
    });
    if (!response || response.ok !== true || typeof response.json !== "function") throw new Error("city risk fetch failed");
    return normalizeCityRisk(city, await response.json());
  }

  async function loadCityRisk(options) {
    const fetchImpl = options && options.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    if (!fetchImpl) return unavailableMap();
    try {
      const entries = await Promise.all(CITIES.map(async (city) => [city, await fetchCityRisk(city, fetchImpl)]));
      const result = unavailableMap();
      entries.forEach(([city, risk]) => {
        result[city] = risk || { level: "unavailable", label: "Unavailable" };
      });
      return result;
    } catch (_error) {
      return unavailableMap();
    }
  }

  return { CITIES, LEVELS, FALLBACK, normalizeCityRisk, loadCityRisk };
}));
