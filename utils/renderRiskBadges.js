(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CityRiskBadges = api;
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const ALLOWED_LEVELS = Object.freeze(["unavailable", "green", "amber", "red"]);
  const RISK_CLASSES = Object.freeze(ALLOWED_LEVELS.map((level) => `escd-risk-${level}`));

  function normalizeLevel(level) {
    return ALLOWED_LEVELS.includes(level) ? level : "unavailable";
  }

  function labelFor(level, risk) {
    if (risk && typeof risk.label === "string" && risk.label.trim()) return risk.label.trim();
    if (risk && typeof risk.riskLabel === "string" && risk.riskLabel.trim()) return risk.riskLabel.trim();
    return level[0].toUpperCase() + level.slice(1);
  }

  function riskForCity(cityRisks, city) {
    if (!cityRisks || !city) return null;
    if (Array.isArray(cityRisks)) {
      return cityRisks.find((risk) => risk && String(risk.city || "").toLowerCase() === city.toLowerCase()) || null;
    }
    return cityRisks[city] || cityRisks[city.toLowerCase()] || null;
  }

  function renderBadge(element, risk) {
    const level = normalizeLevel(risk && (risk.level || risk.riskLevel));
    const label = labelFor(level, risk);
    element.className = Array.from(element.classList)
      .filter((className) => className === "escd-risk" || !RISK_CLASSES.includes(className))
      .join(" ");
    element.classList.add("escd-risk", `escd-risk-${level}`);
    element.textContent = label;
    element.setAttribute("aria-label", `${element.dataset.riskFor || "City"} commute risk: ${label}`);
    return { level, label };
  }

  function renderCityRiskBadges(cityRisks) {
    if (typeof document === "undefined") return [];
    return Array.from(document.querySelectorAll("[data-risk-for]")).map((element) => {
      const risk = riskForCity(cityRisks, element.dataset.riskFor);
      return renderBadge(element, risk);
    });
  }

  return { ALLOWED_LEVELS, RISK_CLASSES, normalizeLevel, renderCityRiskBadges };
}));
