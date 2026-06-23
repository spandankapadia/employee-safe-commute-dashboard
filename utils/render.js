export const dashboardScripts = [
  "assets/js/config.js",
  "utils/renderRiskBadge.js",
  "utils/renderRiskBadges.js",
  "utils/loadCityRisk.js",
  "assets/js/safe-render.js",
  "assets/js/request-manager.js",
  "utils/sourceHealthClient.js",
  "utils/portalCapRefresh.js",
  "assets/js/source-registry.js",
  "assets/js/firestore-cache-client.js",
  "assets/js/normalized-alerts.js",
  "assets/js/data-freshness.js",
  "assets/js/source-verification.js",
  "assets/js/dashboard-domains.js",
  "assets/js/source-health.js",
  "assets/js/adapters/weather-adapter.js",
  "assets/js/adapters/traffic-adapter.js",
  "assets/js/adapters/transport-adapter.js",
  "assets/js/adapters/waterlogging-adapter.js",
  "assets/js/adapters/emergency-adapter.js",
  "assets/js/risk-engine.js",
  "assets/js/optional-ai-summary.js",
  "assets/js/dashboard-renderer.js",
  "assets/js/refresh-manager.js",
  "assets/js/journey-planner-ui.js",
  "assets/js/advisory-engine.js",
  "assets/js/app-events.js",
  "assets/js/shared.js"
];

export function loadClassicScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-module-loader="${src}"]`)) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.defer = false;
    script.dataset.moduleLoader = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Unable to load ${src}`));
    document.body.appendChild(script);
  });
}

export async function loadClassicScripts(scripts) {
  for (const src of scripts) {
    await loadClassicScript(src);
  }
}

export function bootstrapDashboardScripts() {
  return loadClassicScripts(dashboardScripts);
}

export function setCurrentYear() {
  document.querySelectorAll("[data-current-year]").forEach((node) => {
    node.textContent = new Date().getFullYear();
  });
}
