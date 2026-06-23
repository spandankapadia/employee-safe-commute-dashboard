import { getLatestAdvisoriesByCity, getLatestAdvisory } from "./api/firestoreCache.js";
import { validateEmergency } from "./utils/emergencyState.js";
import { bootstrapDashboardScripts } from "./utils/render.js";
import { createRefreshState } from "./utils/refreshState.js";
import { getSourceFreshness } from "./utils/sourceFreshness.js";

async function updateCityRisks() {
  if (!window.CityRiskLoader || !window.CityRiskBadges) return;
  const cityRisks = await window.CityRiskLoader.loadCityRisk();
  window.EmployeeSafeCommuteState.cityRisks = cityRisks;
  window.CityRiskBadges.renderCityRiskBadges(cityRisks);
}

function ensureCityRiskTargets() {
  document.querySelectorAll("[data-city-risk]").forEach((node) => {
    if (!node.dataset.riskFor) node.dataset.riskFor = node.dataset.cityRisk;
  });
}

function healthText(value, formatter) {
  if (value === null || value === undefined || value === "") return "Unavailable";
  return formatter ? formatter(value) : String(value);
}

const HEALTH_STATE_CLASSES = ["escd-health-fresh", "escd-health-stale", "escd-health-unavailable", "escd-health-demo"];

function applyHealthState(node, state) {
  HEALTH_STATE_CLASSES.forEach((className) => node.classList.remove(className));
  node.classList.add(state.className);
}

function appendText(parent, tag, value, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = value;
  parent.appendChild(node);
  return node;
}

function renderHealthPanel(target, health, state) {
  const fragment = document.createDocumentFragment();
  appendText(fragment, "strong", state.label, `escd-health-status ${state.className}`);
  appendText(fragment, "p", state.message);
  appendText(fragment, "span", `Checked sources: ${health.checkedSources.length}`);
  if (health.checkedSources.length) {
    const checkedList = document.createElement("div");
    checkedList.className = "escd-source-list";
    health.checkedSources.forEach((source) => {
      const row = document.createElement("div");
      row.className = "escd-source-row";
      appendText(row, "strong", source.sourceName || source.sourceId || "Official source");
      appendText(row, "span", `${source.city || "City"}: ${source.status || "unavailable"}`);
      checkedList.appendChild(row);
    });
    fragment.appendChild(checkedList);
  }
  if (health.failedSources.length) {
    appendText(fragment, "strong", `Failed sources (${health.failedSources.length})`, "escd-health-failure-title");
    const failures = document.createElement("ul");
    failures.className = "escd-health-failures";
    health.failedSources.forEach((source) => {
      appendText(failures, "li", `${source.city || "City"} - ${source.sourceName || source.sourceId || "Source"}: ${source.error || source.status || "unavailable"}`);
    });
    fragment.appendChild(failures);
  }
  target.replaceChildren(fragment);
  target.dataset.healthStatus = state.status;
}

function renderVerificationPanel(target, health, state) {
  const fragment = document.createDocumentFragment();
  appendText(fragment, "strong", health.lastVerification ? "Official source verification" : "Verification unavailable", `escd-health-status ${state.className}`);
  appendText(fragment, "span", health.lastVerification
    ? `Last verification: ${new Date(health.lastVerification).toLocaleString()}`
    : "No valid source verification timestamp. Green/Safe status blocked.");
  appendText(fragment, "span", `Verified/checked sources: ${health.checkedSources.length}`);
  if (health.failedSources.length) appendText(fragment, "span", `${health.failedSources.length} source checks failed.`, "escd-health-failure-title");
  target.replaceChildren(fragment);
  target.dataset.verificationStatus = health.lastVerification ? state.status : "unavailable";
}

function renderPortalSourceHealth(health) {
  const portal = "Employee Safe Commute Portal";
  const state = window.SourceHealthClient
    ? window.SourceHealthClient.uiStateFor(health)
    : { status: "unavailable", className: "escd-health-unavailable", label: "Source health unavailable", message: "Source health client unavailable." };
  document.querySelectorAll("[data-last-refresh-attempt]").forEach((node) => {
    node.textContent = healthText(health.lastRefreshAttempt, (value) => new Date(value).toLocaleString());
    applyHealthState(node, state);
  });
  document.querySelectorAll(`[data-last-success-for="${portal}"]`).forEach((node) => {
    node.textContent = healthText(health.lastSuccessfulFetch, (value) => new Date(value).toLocaleString());
    applyHealthState(node, state);
  });
  document.querySelectorAll(`[data-last-verification-for="${portal}"]`).forEach((node) => {
    node.textContent = healthText(health.lastVerification, (value) => new Date(value).toLocaleString());
    applyHealthState(node, health.lastVerification ? state : { className: "escd-health-unavailable" });
  });
  document.querySelectorAll(`[data-data-age-for="${portal}"]`).forEach((node) => {
    node.textContent = healthText(health.dataAgeMinutes, (value) => `${value} min`);
    applyHealthState(node, state);
  });
  document.querySelectorAll(`[data-source-freshness-for="${portal}"]`).forEach((node) => {
    node.textContent = state.label;
    applyHealthState(node, state);
  });
  document.querySelectorAll(`[data-source-health][data-city="${portal}"]`).forEach((node) => renderHealthPanel(node, health, state));
  document.querySelectorAll(`[data-source-verification][data-city="${portal}"]`).forEach((node) => renderVerificationPanel(node, health, state));
  const warning = document.querySelector(".escd-status-panel .escd-data-warning");
  if (warning) {
    warning.className = `escd-data-warning escd-health-banner ${state.className}`;
    warning.textContent = state.message;
  }
}

async function updatePortalSourceHealth(refreshFromCities = false) {
  const client = window.SourceHealthClient;
  const health = client ? await (refreshFromCities
    ? client.fetchPortalCitySourceHealth()
    : client.fetchPortalSourceHealth()) : {
    lastRefreshAttempt: null, lastSuccessfulFetch: null, lastVerification: null,
    dataAgeMinutes: null, sourceFreshness: "unavailable", mode: "unavailable",
    checkedSources: [], failedSources: [], lastError: "Source health client unavailable."
  };
  window.EmployeeSafeCommuteState.portalSourceHealth = health;
  renderPortalSourceHealth(health);
}

async function main() {
  const refreshState = createRefreshState();
  const api = {
    getLatestAdvisoriesByCity,
    getLatestAdvisory
  };

  window.EmployeeSafeCommuteApi = api;
  window.EmployeeSafeCommuteState = {
    emergency: { validate: validateEmergency },
    refresh: refreshState,
    sourceFreshness: { get: getSourceFreshness }
  };

  await bootstrapDashboardScripts();

  ensureCityRiskTargets();
  await updateCityRisks();
  await updatePortalSourceHealth();
  document.addEventListener("cap:updated", async (event) => {
    const portalWide = event.detail && event.detail.city === "Employee Safe Commute Portal";
    await updatePortalSourceHealth(portalWide);
    await updateCityRisks();
  });

  refreshState.recordResult({
    firestoreCache: await api.getLatestAdvisoriesByCity()
  });
}

main().catch((error) => {
  console.warn("Employee Safe Commute module bootstrap failed", error);
});
