(function () {
  function formatStamp(date) {
    var formatter = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata"
    });
    return formatter.format(date || new Date()) + " IST";
  }

  var yearTargets = document.querySelectorAll("[data-current-year]");
  for (var i = 0; i < yearTargets.length; i += 1) {
    yearTargets[i].textContent = new Date().getFullYear();
  }

  var stampTargets = document.querySelectorAll("[data-last-refresh-attempt]");
  for (var j = 0; j < stampTargets.length; j += 1) {
    stampTargets[j].textContent = "Unavailable";
  }

  if (window.SourceHealth) {
    window.SourceHealth.installDemoToggleHandler();
    if (window.SourceHealth.isDemoEnabled()) {
      document.body.classList.add("escd-demo-enabled");
    }
  }

  if (window.DashboardRenderer) {
    window.DashboardRenderer.initializePage({ stamp: stamp }).catch(function (error) {
      console.warn("Dashboard source pipeline failed", error);
      if (!document.querySelector("[data-global-source-banner]")) {
        var warning = document.createElement("div");
        warning.className = "escd-global-banner escd-global-red";
        warning.setAttribute("role", "alert");
        var text = document.createElement("div");
        window.SafeRender.appendText(text, "strong", "Critical sources unavailable or expired");
        window.SafeRender.appendText(text, "span", "Live advisory unavailable. Please verify official sources before travel.");
        warning.appendChild(text);
        document.body.insertBefore(warning, document.body.firstChild);
      }
    });
  }

  function summarizeCheck(assessment, previousSuccessfulFetch) {
    if (window.RefreshManager) {
      var lifecycles = window.RefreshManager.lifecyclesFromAssessment(assessment);
      if (lifecycles.length) return window.RefreshManager.summarize(lifecycles);
    }
    if (!assessment || assessment.allCriticalFailed || assessment.criticalBlocked) {
      return "CAP source check failed - verified backend CAP advisory unavailable";
    }
    if (assessment.hasUnavailable || assessment.hasExpired) {
      return "Backend CAP data loaded - some sources unavailable";
    }
    if (previousSuccessfulFetch && assessment.lastSuccessfulUpdate === previousSuccessfulFetch) {
      return "CAP sources checked - no newer backend CAP advisory found.";
    }
    if (assessment.allCriticalLive || assessment.hasLive) {
      return "Backend CAP advisory loaded.";
    }
    return "CAP sources checked - no newer backend CAP advisory found.";
  }

  function showRefreshBanner(assessment) {
    if (!window.RefreshManager) return;
    var lifecycles = window.RefreshManager.lifecyclesFromAssessment(assessment);
    var banner = window.RefreshManager.renderBannerElement(assessment, lifecycles);
    var existing = document.querySelector("[data-refresh-result-banner]");
    if (existing) {
      existing.replaceWith(banner);
    } else {
      document.body.insertBefore(banner, document.body.firstChild);
    }
  }

  function cityParamFor(city) {
    var value = String(city || "").trim().toLowerCase();
    if (value.indexOf("mumbai") !== -1) return "mumbai";
    if (value.indexOf("delhi") !== -1) return "delhi";
    if (value.indexOf("bengaluru") !== -1 || value.indexOf("bangalore") !== -1) return "bengaluru";
    return "";
  }

  function isPortalWideCity(city) {
    return String(city || "").trim().toLowerCase().replace(/\s+/g, " ") === "employee safe commute portal";
  }

  function ensureRiskBadgeTargets() {
    document.querySelectorAll("[data-city-risk]").forEach(function (node) {
      if (!node.dataset.riskFor) node.dataset.riskFor = node.dataset.cityRisk;
    });
  }

  function refreshCityRiskBadges() {
    ensureRiskBadgeTargets();
    if (!window.CityRiskLoader || !window.CityRiskBadges) return Promise.resolve(null);
    return window.CityRiskLoader.loadCityRisk().then(function (cityRisks) {
      window.CityRiskBadges.renderCityRiskBadges(cityRisks);
      return cityRisks;
    }).catch(function () {
      var cityRisks = {
        mumbai: { level: "unavailable", label: "Unavailable" },
        delhi: { level: "unavailable", label: "Unavailable" },
        bengaluru: { level: "unavailable", label: "Unavailable" }
      };
      window.CityRiskBadges.renderCityRiskBadges(cityRisks);
      return Promise.resolve(cityRisks);
    });
  }

  function sourceTypeForCap(category) {
    var value = String(category || "").toLowerCase();
    if (value === "weather") return "weather";
    if (value === "traffic") return "traffic";
    if (value === "rail" || value === "metro" || value === "transport") return "transport";
    if (value === "civic_disaster") return "waterlogging";
    if (value === "emergency") return "emergency";
    return "advisory";
  }

  function cleanCapSource(source, city) {
    var status = String(source && source.status || "unavailable").toLowerCase();
    if (status === "fresh") status = "live";
    if (status === "parser-warning") status = "stale";
    if (status !== "live" && status !== "stale" && status !== "expired" && status !== "demo") status = "unavailable";
    return {
      sourceId: source && source.sourceId || "",
      sourceName: source && source.sourceName || "CAP source",
      sourceType: sourceTypeForCap(source && source.category),
      sourceCategory: source && source.category || "",
      city: city || source && source.city || "Unknown",
      status: status,
      verificationStatus: status === "live" || status === "stale" ? "verified" : "unavailable",
      fetchedAt: source && source.lastSuccessfulFetch || "",
      lastSuccessfulFetch: source && source.lastSuccessfulFetch || "",
      lastVerifiedAt: source && source.lastVerifiedAt || "",
      verifiedAt: source && source.lastVerifiedAt || "",
      sourcePublishedAt: source && (source.lastVerifiedAt || source.lastSuccessfulFetch) || "",
      dataReceivedAt: source && source.lastCheckedAt || "",
      sourceUrl: source && source.officialUrl || "",
      officialSource: Boolean(source && source.officialUrl),
      errorMessage: source && (source.errorMessage || source.errorState) || "",
      httpStatus: source && source.httpStatus || ""
    };
  }

  function sourcesFromCapResult(result, city) {
    return (result && Array.isArray(result.sourceHealth) ? result.sourceHealth : []).map(function (source) {
      return cleanCapSource(source, city);
    });
  }

  function renderCapAlertsElement(result) {
    var section = document.createElement("section");
    section.className = "escd-cap-results";
    section.setAttribute("aria-label", "Validated CAP alerts");
    window.SafeRender.appendText(section, "h2", "Validated CAP Alerts");
    window.SafeRender.appendText(section, "p", "Only normalized, validated backend JSON is shown here. Raw CAP XML is not displayed in the browser.");
    var alerts = result && Array.isArray(result.activeAlerts) ? result.activeAlerts : [];
    if (!alerts.length) {
      window.SafeRender.appendText(section, "div", "No active official CAP alerts found for this city.", "escd-data-warning").setAttribute("role", "status");
      return section;
    }
    var list = document.createElement("div");
    list.className = "escd-source-list";
    alerts.forEach(function (alert) {
      var card = document.createElement("article");
      card.className = "escd-source-row";
      window.SafeRender.appendText(card, "span", "Risk score: " + String(alert.riskScore === null ? 0 : alert.riskScore), "escd-source-pill");
      var displayHeadline = alert.headline;
      var displayDescription = alert.description;
      var displayInstruction = alert.instruction;
      window.SafeRender.appendText(card, "strong", displayHeadline || displayDescription || "CAP alert details unavailable.");
      if (displayHeadline && displayDescription) window.SafeRender.appendText(card, "span", displayDescription);
      window.SafeRender.appendText(card, "span", "Event: " + (alert.event || "advisory"));
      window.SafeRender.appendText(card, "span", "Severity / urgency / certainty: " + [alert.severity, alert.urgency, alert.certainty].filter(Boolean).join(" / "));
      window.SafeRender.appendText(card, "span", "Area: " + (alert.areaDescription || "Area unavailable"));
      window.SafeRender.appendText(card, "span", "Official source: " + (alert.sourceName || "Source unavailable"));
      window.SafeRender.appendText(card, "span", "Verification: " + (alert.verificationStatus || "unverified"));
      window.SafeRender.appendText(card, "span", "Sent: " + (alert.sentAt || "Timestamp unavailable"));
      window.SafeRender.appendText(card, "span", "Expires: " + (alert.expiresAt || "Expiry unavailable"));
      window.SafeRender.appendText(card, "span", "Confidence: " + (alert.confidence || "fallback"));
      window.SafeRender.appendText(card, "small", displayInstruction || "Verify official sources before travel.");
      list.appendChild(card);
    });
    section.appendChild(list);
    return section;
  }

  function renderApiSourceHealthElement(health) {
    var section = document.createElement("section");
    section.className = "escd-refresh-lifecycle";
    section.setAttribute("aria-label", "CAP source health");
    window.SafeRender.appendText(section, "h2", "CAP Source Health");
    window.SafeRender.appendText(section, "strong", "Status: " + (health && health.status || "unavailable"));
    window.SafeRender.appendText(section, "span", "Last checked: " + (health && health.lastCheckedAt || "Not checked"));
    window.SafeRender.appendText(section, "span", "Last successful fetch: " + (health && health.lastSuccessfulFetch || "No successful fetch"));
    window.SafeRender.appendText(section, "span", "Cache age: " + (health && health.cacheAgeMinutes !== null && health.cacheAgeMinutes !== undefined ? health.cacheAgeMinutes + " min" : "Unavailable"));
    if (health && health.errorState) window.SafeRender.appendText(section, "div", health.errorState, "escd-data-warning").setAttribute("role", "alert");
    (health && health.sources || []).forEach(function (source) {
      var row = document.createElement("div");
      row.className = "escd-source-row";
      window.SafeRender.appendText(row, "strong", source.sourceName || source.sourceId || "CAP source");
      window.SafeRender.appendText(row, "span", "Status: " + (source.status || "unavailable"), "escd-source-pill");
      window.SafeRender.appendText(row, "span", "Last checked: " + (source.lastCheckedAt || "Not checked"));
      window.SafeRender.appendText(row, "span", "Last successful fetch: " + (source.lastSuccessfulFetch || "No successful fetch"));
      if (source.errorState) window.SafeRender.appendText(row, "small", source.errorState);
      (source.parserWarnings || []).forEach(function (warning) {
        window.SafeRender.appendText(row, "small", "Parser warning: " + warning, "escd-data-warning");
      });
      section.appendChild(row);
    });
    return section;
  }

  function updateCapEmergencyBanner(alerts) {
    if (typeof window.resetEmergencyBanner === "function") window.resetEmergencyBanner();
    var active = (alerts || []).find(function (alert) {
      var expires = Date.parse(alert && alert.expiresAt || "");
      return Number(alert && alert.riskScore) === 4 && alert.verificationStatus === "verified" && Number.isFinite(expires) && expires > Date.now();
    });
    if (!active) return;
    var banner = document.getElementById("em-bar");
    var text = document.getElementById("em-txt");
    if (!banner || !text) return;
    banner.classList.remove("em-sev-amber", "em-sev-green", "em-warning");
    banner.classList.add("show", "em-sev-red");
    banner.setAttribute("aria-hidden", "false");
    text.textContent = active.headline || active.description || active.instruction || "Verified CAP emergency alert.";
  }

  function renderCapErrorsElement(result) {
    var errors = result && Array.isArray(result.errors) ? result.errors : [];
    if (!errors.length && !(result && result.errorMessage)) return null;
    var section = document.createElement("section");
    section.className = "escd-refresh-lifecycle";
    section.setAttribute("aria-label", "CAP source errors");
    window.SafeRender.appendText(section, "h2", "CAP Source Errors");
    if (result && result.errorMessage) {
      window.SafeRender.appendText(section, "div", result.errorMessage, "escd-data-warning").setAttribute("role", "alert");
    }
    errors.forEach(function (error) {
      var row = document.createElement("div");
      row.className = "escd-source-row";
      window.SafeRender.appendText(row, "strong", error.sourceName || error.sourceId || "CAP source");
      window.SafeRender.appendText(row, "span", error.errorMessage || "CAP source unavailable.");
      if (error.request) {
        window.SafeRender.appendText(row, "small", "Status: " + (error.request.status || "failed") + " | HTTP: " + (error.request.httpStatus || "n/a") + " | " + (error.request.errorClassification || "unknown"));
      }
      section.appendChild(row);
    });
    return section;
  }

  function renderCapResult(result, city, resultNode, lifecycleNode, refreshAttempt) {
    var sources = sourcesFromCapResult(result, city);
    if (window.RefreshManager && refreshAttempt) {
      sources = window.RefreshManager.recordSources(sources, refreshAttempt);
    }
    var assessment = window.SourceHealth ? window.SourceHealth.assess(sources) : { sources: sources };
    var healthTargets = document.querySelectorAll('[data-source-health][data-city="' + city + '"]');
    healthTargets.forEach(function (node) {
      node.replaceChildren(window.SourceHealth.renderSourceHealthElement(sources));
    });
    var verificationTargets = document.querySelectorAll('[data-source-verification][data-city="' + city + '"]');
    verificationTargets.forEach(function (node) {
      node.replaceChildren(window.SourceVerification.renderVerificationPanelElement(sources, city));
    });
    if (lifecycleNode) {
      var children = [];
      if (result && result.portalSummary && window.PortalCapRefresh) {
        children.push(window.PortalCapRefresh.renderPortalLifecycleElement(result.portalSummary));
      }
      children.push(renderApiSourceHealthElement(result && result.health));
      if (window.RefreshManager) children.push(window.RefreshManager.renderTableElement(window.RefreshManager.lifecyclesFromAssessment(assessment)));
      children.push(renderCapAlertsElement(result));
      var errors = renderCapErrorsElement(result);
      if (errors) children.push(errors);
      lifecycleNode.replaceChildren.apply(lifecycleNode, children);
    }
    updateCapEmergencyBanner(result && result.activeAlerts || []);
    var cityParam = cityParamFor(city);
    if (cityParam && window.RiskBadgeRenderer) window.RiskBadgeRenderer.renderCityRiskBadges(cityParam, result && result.cityRisk);
    refreshCityRiskBadges();
    if (resultNode) {
      resultNode.textContent = result && result.portalSummary
        ? result.portalSummary.message
        : result && result.ok
        ? "CAP sources checked - validated clean JSON received from backend."
        : "CAP source check unavailable - verify official sources before travel.";
    }
    showRefreshBanner(assessment);
    return assessment;
  }

  function managedJson(url, timeoutMs, requestName) {
    return window.RequestManager.fetchWithTimeout(url, { method: "GET", cache: "no-store" }, {
      timeoutMs: timeoutMs,
      critical: false,
      retry: false,
      requestName: requestName
    }).then(function (managed) {
      if (!managed.response) return { ok: false, status: managed.status, errorMessage: managed.errorClassification || "Request failed." };
      return managed.response.json().catch(function () {
        return { ok: false, status: "invalid-json", errorMessage: "Backend returned invalid JSON." };
      });
    });
  }

  function fetchCapUpdates(city, options) {
    var param = cityParamFor(city);
    if (!param && isPortalWideCity(city)) {
      if (!window.PortalCapRefresh) {
        return Promise.resolve({ ok: false, status: "failed", errorMessage: "Portal CAP refresh module unavailable." });
      }
      return window.PortalCapRefresh.refreshPortalCapSources({ updateElements: true }).then(function (summary) {
        return Promise.all(summary.results.map(function (row) {
          return loadCapCityState(row.city, row.result);
        })).then(function (results) {
          return {
            ok: summary.ok,
            status: summary.status,
            activeAlerts: results.flatMap(function (result) { return result.activeAlerts || []; }),
            sourceHealth: results.flatMap(function (result) { return result.sourceHealth || []; }),
            errors: results.flatMap(function (result) { return result.errors || []; }),
            health: { sources: results.flatMap(function (result) { return result.sourceHealth || []; }) },
            portalSummary: summary
          };
        });
      });
    }
    if (!param) {
      return Promise.resolve({
        ok: false,
        status: "invalid-city",
        errorMessage: "Select Mumbai, Delhi, or Bengaluru before checking CAP sources."
      });
    }
    if (!window.RequestManager || typeof window.RequestManager.fetchWithTimeout !== "function") {
      return Promise.resolve({
        ok: false,
        status: "failed",
        errorMessage: "Request manager is unavailable."
      });
    }
    var encodedCity = encodeURIComponent(param);
    return managedJson("/api/cap/fetch?city=" + encodedCity, 18000, "cap-fetch:" + param).then(function (updateResult) {
      return loadCapCityState(param, updateResult);
    });
  }

  function loadCapCityState(param, updateResult) {
    var encodedCity = encodeURIComponent(param);
    return managedJson("/api/cap/alerts?city=" + encodedCity, 8000, "cap-alerts:" + param).then(function (alertsResult) {
      return managedJson("/api/source-health?city=" + encodedCity, 8000, "cap-source-health:" + param).then(function (healthResult) {
        return managedJson("/api/cap/city-risk?city=" + encodedCity, 8000, "cap-city-risk:" + param).then(function (cityRiskResult) {
          return Object.assign({}, alertsResult || {}, {
            ok: Boolean(alertsResult && alertsResult.ok === true),
            health: healthResult || {},
            sourceHealth: healthResult && healthResult.sources || [],
            cityRisk: cityRiskResult || {},
            errors: (updateResult && updateResult.errors || []).concat(alertsResult && alertsResult.errors || []),
            errorMessage: alertsResult && alertsResult.errorMessage || updateResult && updateResult.errorMessage || healthResult && (healthResult.errorState || healthResult.lastError) || null
          });
        });
      });
    });
  }

  document.addEventListener("click", function (event) {
    var button = event.target && event.target.closest && event.target.closest("[data-check-updates]");
    if (!button || !window.DashboardRenderer) return;
    var resultId = button.getAttribute("data-refresh-result");
    var resultNode = resultId ? document.getElementById(resultId) : document.querySelector("[data-refresh-result]");
    var lifecycleId = button.getAttribute("data-refresh-lifecycle");
    var lifecycleNode = lifecycleId ? document.getElementById(lifecycleId) : document.querySelector("[data-refresh-lifecycle]");
    var previousCity = button.getAttribute("data-city") || "";
    var attemptStamp = formatStamp(new Date());
    document.querySelectorAll("[data-last-refresh-attempt]").forEach(function (node) {
      node.textContent = attemptStamp;
    });
    if (resultNode) resultNode.textContent = "Checking backend CAP sources. External CAP feeds are fetched by the backend only.";
    button.disabled = true;
    var refreshAttempt = window.RefreshManager ? window.RefreshManager.begin(previousCity) : null;
    fetchCapUpdates(previousCity).then(function (result) {
      if (result.status === "invalid-city") {
        if (resultNode) resultNode.textContent = result.errorMessage;
        if (lifecycleNode) {
          lifecycleNode.replaceChildren(renderCapErrorsElement(result) || document.createTextNode(""));
        }
        showRefreshBanner({ sources: [], hasDemo: false });
        return null;
      }
      var rendered = renderCapResult(result, previousCity, resultNode, lifecycleNode, refreshAttempt);
      document.dispatchEvent(new CustomEvent("cap:updated", { detail: { city: previousCity } }));
      return rendered;
    }).catch(function (error) {
      console.warn("CAP source check failed", error);
      showRefreshBanner({ sources: [], hasDemo: false });
      if (resultNode) resultNode.textContent = "CAP source check failed - verified backend CAP advisory unavailable";
    }).finally(function () {
      button.disabled = false;
    });
  });

  document.addEventListener("DOMContentLoaded", function () {
    refreshCityRiskBadges();
  });
}());
