(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RiskBadgeRenderer = api;
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const RISK_CLASSES = Object.freeze([
    "escd-risk-unavailable", "escd-risk-green", "escd-risk-amber", "escd-risk-red"
  ]);

  function presentationFor(model) {
    const level = model && ["green", "amber", "red"].includes(model.riskLevel) ? model.riskLevel : "unavailable";
    const verified = Boolean(model && model.verifiedOfficialData === true && model.lastVerification);
    if (!verified || level === "unavailable") {
      return {
        level: "unavailable",
        label: "Unavailable",
        warning: model && model.sourceWarning || "Verified official CAP/source data is unavailable. Verify official sources before travel."
      };
    }
    return { level, label: model.riskLabel || level[0].toUpperCase() + level.slice(1), warning: "" };
  }

  function warningContainer(badge) {
    return badge.closest(".escd-city-card") || badge.closest(".escd-risk-row") || badge.parentElement;
  }

  function renderSourceWarning(badge, city, warning) {
    const container = warningContainer(badge);
    if (!container) return;
    let node = container.querySelector(`[data-risk-source-warning="${city}"]`);
    if (!warning) {
      if (node) node.remove();
      return;
    }
    if (!node) {
      node = document.createElement("small");
      node.className = "escd-risk-source-warning";
      node.dataset.riskSourceWarning = city;
      node.setAttribute("role", "status");
      container.appendChild(node);
    }
    node.textContent = warning;
  }

  function renderRiskBadge(badge, model, options) {
    if (!badge || !badge.classList) return null;
    const city = options && options.city || badge.dataset.cityRisk || model && model.city || "city";
    const view = presentationFor(model);
    RISK_CLASSES.forEach((className) => badge.classList.remove(className));
    badge.classList.add(`escd-risk-${view.level}`);
    badge.textContent = view.label;
    badge.setAttribute("aria-label", `${city} commute risk: ${view.label}; source status: ${model && model.sourceFreshness || "unavailable"}`);
    renderSourceWarning(badge, city, view.warning);
    return view;
  }

  function renderCityRiskBadges(city, model, rootNode) {
    const scope = rootNode || document;
    scope.querySelectorAll(`[data-city-risk="${city}"]`).forEach((badge) => renderRiskBadge(badge, model, { city }));
  }

  function initializeUnavailableBadges(rootNode) {
    const scope = rootNode || document;
    scope.querySelectorAll("[data-city-risk]").forEach((badge) => {
      renderRiskBadge(badge, null, { city: badge.dataset.cityRisk || "city" });
    });
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { initializeUnavailableBadges(document); });
    } else {
      initializeUnavailableBadges(document);
    }
  }

  return { RISK_CLASSES, presentationFor, renderRiskBadge, renderCityRiskBadges, initializeUnavailableBadges };
}));
