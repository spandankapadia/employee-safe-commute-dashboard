(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PortalCapRefresh = api;
}(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";

  const CITIES = Object.freeze(["mumbai", "delhi", "bengaluru"]);
  const CITY_LABELS = Object.freeze({ mumbai: "Mumbai", delhi: "Delhi", bengaluru: "Bengaluru" });

  function verifiedAlertCount(result) {
    return (result && Array.isArray(result.sourceHealth) ? result.sourceHealth : []).reduce((total, source) => {
      const count = Number(source && source.verifiedAlertCount);
      return total + (Number.isFinite(count) && count > 0 ? count : 0);
    }, 0);
  }

  function successFor(result) {
    return Boolean(result && result.ok === true && result.status !== "failed" && result.status !== "unavailable" && result.status !== "invalid-city");
  }

  function summaryFor(results) {
    const rows = Array.isArray(results) ? results : [];
    const totalVerifiedAlerts = rows.reduce((total, row) => total + verifiedAlertCount(row.result), 0);
    const failedCities = rows.filter((row) => !successFor(row.result)).map((row) => row.city);
    const complete = failedCities.length === 0 && rows.length === CITIES.length;
    return {
      ok: complete,
      status: complete ? "success" : "partial",
      totalVerifiedAlerts,
      failedCities,
      results: rows,
      message: complete
        ? `CAP check complete. ${totalVerifiedAlerts} verified alert(s) found across Mumbai, Delhi, and Bengaluru.`
        : "CAP check completed with source issues. Verify official sources before travel."
    };
  }

  function renderPortalLifecycleElement(summary) {
    if (typeof document === "undefined") return null;
    const section = document.createElement("section");
    section.className = "escd-refresh-lifecycle";
    section.setAttribute("aria-label", "Portal CAP refresh lifecycle");
    const title = document.createElement("h2");
    title.textContent = "Portal CAP Check";
    section.appendChild(title);
    const message = document.createElement("p");
    message.textContent = summary.message;
    section.appendChild(message);
    (summary.results || []).forEach((row) => {
      const item = document.createElement("div");
      item.className = "escd-source-row";
      const name = document.createElement("strong");
      name.textContent = CITY_LABELS[row.city] || row.city;
      item.appendChild(name);
      const status = document.createElement("span");
      status.textContent = `Status: ${row.result && row.result.status || "failed"}`;
      item.appendChild(status);
      const count = document.createElement("span");
      count.textContent = `Verified alerts: ${verifiedAlertCount(row.result)}`;
      item.appendChild(count);
      if (!successFor(row.result)) {
        const error = document.createElement("small");
        error.textContent = row.result && (row.result.errorMessage || row.result.cacheMessage) || "CAP source check failed.";
        item.appendChild(error);
      }
      section.appendChild(item);
    });
    return section;
  }

  function updatePortalElements(summary, options = {}) {
    if (typeof document === "undefined") return;
    const resultNode = document.getElementById(options.resultId || "home-refresh-result");
    const lifecycleNode = document.getElementById(options.lifecycleId || "home-refresh-lifecycle");
    if (resultNode) resultNode.textContent = summary.message;
    if (lifecycleNode) {
      const lifecycle = renderPortalLifecycleElement(summary);
      if (lifecycle) lifecycleNode.replaceChildren(lifecycle);
    }
  }

  async function refreshPortalCapSources(options = {}) {
    const manager = options.requestManager || root.RequestManager;
    if (!manager || typeof manager.fetchWithTimeout !== "function") {
      const unavailable = summaryFor(CITIES.map((city) => ({ city, result: { ok: false, status: "failed", errorMessage: "Request manager unavailable." } })));
      if (options.updateElements !== false) updatePortalElements(unavailable, options);
      return unavailable;
    }
    const results = await Promise.all(CITIES.map(async (city) => {
      const managed = await manager.fetchWithTimeout(`/api/cap/fetch?city=${encodeURIComponent(city)}`, {
        method: "POST", cache: "no-store"
      }, {
        timeoutMs: Number(options.timeoutMs || 18000), critical: false, retry: false,
        requestName: `portal-cap-fetch:${city}`
      });
      if (!managed.response) return { city, result: { ok: false, status: managed.status || "failed", errorMessage: managed.errorClassification || "CAP source check failed." } };
      try {
        return { city, result: await managed.response.json() };
      } catch (_error) {
        return { city, result: { ok: false, status: "invalid-json", errorMessage: "CAP endpoint returned invalid JSON." } };
      }
    }));
    const summary = summaryFor(results);
    if (options.updateElements !== false) updatePortalElements(summary, options);
    return summary;
  }

  return {
    CITIES, CITY_LABELS, refreshPortalCapSources, renderPortalLifecycleElement,
    successFor, summaryFor, updatePortalElements, verifiedAlertCount
  };
}));
