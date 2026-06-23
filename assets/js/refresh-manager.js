(function (global) {
  "use strict";

  var previousByKey = Object.create(null);

  function nowIso() {
    return new Date().toISOString();
  }

  function categoryFor(source) {
    if (global.SourceVerification && global.SourceVerification.categoryFor) {
      var category = global.SourceVerification.categoryFor(source);
      if (category === "waterlogging" || category === "civic_disaster") return "civic";
      if (category === "metro_monorail") return "metro";
      return category;
    }
    return source.sourceCategory || source.sourceType || "advisory";
  }

  function parseTime(value) {
    var time = Date.parse(value || "");
    return Number.isFinite(time) ? time : null;
  }

  function minutesOld(value) {
    var time = parseTime(value);
    if (time === null) return Infinity;
    return Math.max(0, Math.round((Date.now() - time) / 60000));
  }

  function hashValue(value) {
    var text = "";
    try {
      text = JSON.stringify(value || null);
    } catch (error) {
      text = String(value || "");
    }
    var hash = 0;
    for (var i = 0; i < text.length; i += 1) {
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return String(hash >>> 0);
  }

  function sourceKey(source) {
    return [
      source.city || "",
      source.sourceId || "",
      source.sourceType || "",
      source.sourceName || ""
    ].join("|");
  }

  function begin(city) {
    var attemptedAt = nowIso();
    return {
      refreshAttemptId: "refresh-" + attemptedAt.replace(/[^0-9a-z]/gi, ""),
      city: city || "Unknown",
      refreshAttemptedAt: attemptedAt,
      fetchStartedAt: attemptedAt
    };
  }

  function lifecycleStatus(source, previous, ageMinutes) {
    var status = String(source.status || "").toLowerCase();
    var verification = String(source.verificationStatus || "").toLowerCase();
    if (source.errorMessage && !source.lastSuccessfulFetch && status === "unavailable") return "failed";
    if (status === "unavailable" || verification === "unavailable" || verification === "unverified") return "unavailable";
    if (status === "expired" || verification === "expired") return "expired";
    if (status === "stale" || verification === "stale") return "stale";
    if (previous && previous.sourcePublishedAt === source.sourcePublishedAt) return "unchanged";
    if (previous && previous.responseHash === source.responseHash) return "unchanged";
    if (Number.isFinite(ageMinutes) && ageMinutes > 0 && status === "live") return "fresh";
    if (status === "live" || verification === "verified") return "fresh";
    return "unavailable";
  }

  function recordSource(source, attempt) {
    var item = Object.assign({}, source || {});
    var completedAt = nowIso();
    var key = sourceKey(item);
    var previous = previousByKey[key];
    var explicitPublishedAt = item.sourcePublishedAt || "";
    var sourcePublishedAt = explicitPublishedAt || item.lastVerifiedAt || item.verifiedAt || item.lastSuccessfulFetch || item.fetchedAt || "";
    var lastVerifiedAt = item.lastVerifiedAt || item.verifiedAt || "";
    var age = Number.isFinite(item.ageMinutes) ? item.ageMinutes : minutesOld(sourcePublishedAt);
    var responseHash = item.responseHash || item.checksum || hashValue({
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      status: item.status,
      verificationStatus: item.verificationStatus,
      sourcePublishedAt: explicitPublishedAt,
      data: item.data
    });
    var lifecycle = {
      sourceId: item.sourceId || "",
      sourceName: item.sourceName || "Unnamed source",
      city: item.city || attempt.city || "Unknown",
      category: categoryFor(item),
      refreshAttemptedAt: attempt.refreshAttemptedAt,
      fetchStartedAt: attempt.fetchStartedAt || attempt.refreshAttemptedAt,
      fetchCompletedAt: completedAt,
      lastSuccessfulFetchAt: item.lastSuccessfulFetch || "",
      lastVerifiedAt: lastVerifiedAt,
      sourcePublishedAt: sourcePublishedAt,
      dataReceivedAt: item.dataReceivedAt || completedAt,
      dataAgeMinutes: Number.isFinite(age) ? age : null,
      status: lifecycleStatus(Object.assign({}, item, { sourcePublishedAt: sourcePublishedAt, responseHash: responseHash }), previous, age),
      errorMessage: item.errorMessage || "",
      httpStatus: item.httpStatus || "",
      responseHash: responseHash
    };
    previousByKey[key] = lifecycle;
    item.refreshLifecycle = lifecycle;
    item.refreshAttemptedAt = lifecycle.refreshAttemptedAt;
    item.fetchStartedAt = lifecycle.fetchStartedAt;
    item.fetchCompletedAt = lifecycle.fetchCompletedAt;
    item.lastVerifiedAt = lifecycle.lastVerifiedAt;
    item.sourcePublishedAt = lifecycle.sourcePublishedAt;
    item.dataReceivedAt = lifecycle.dataReceivedAt;
    item.responseHash = lifecycle.responseHash;
    return item;
  }

  function recordSources(sources, attempt) {
    var activeAttempt = attempt || begin("Unknown");
    return (sources || []).map(function (source) {
      return recordSource(source, activeAttempt);
    });
  }

  function statusLabel(status) {
    if (status === "fresh") return "Fresh";
    if (status === "unchanged") return "Checked, no new update";
    if (status === "stale") return "Stale";
    if (status === "expired") return "Expired";
    if (status === "failed") return "Verification failed";
    return "Unavailable";
  }

  function bannerState(assessment, lifecycles) {
    var list = lifecycles || [];
    if (assessment && assessment.hasDemo) {
      return { className: "escd-refresh-banner-gray", message: "Demo mode — no live source verification" };
    }
    if (!list.length || list.some(function (item) {
      return item.status === "failed" || item.status === "unavailable" || item.status === "expired";
    })) {
      return { className: "escd-refresh-banner-red", message: "CAP advisory unavailable or critical sources unavailable" };
    }
    if (list.some(function (item) { return item.status === "stale" || item.status === "unchanged"; })) {
      return { className: "escd-refresh-banner-amber", message: "Backend CAP data loaded, but some sources are stale or unchanged" };
    }
    return { className: "escd-refresh-banner-green", message: "Fresh verified backend advisory loaded" };
  }

  function renderBannerElement(assessment, lifecycles) {
    var state = bannerState(assessment, lifecycles);
    var banner = document.createElement("div");
    banner.className = "escd-refresh-banner " + state.className;
    banner.setAttribute("data-refresh-result-banner", "true");
    banner.setAttribute("role", state.className === "escd-refresh-banner-green" ? "status" : "alert");
    global.SafeRender.appendText(banner, "strong", state.message);
    global.SafeRender.appendText(banner, "span", "Refresh asks the backend CAP endpoint to check configured CAP sources; it does not fetch external feeds from the browser.");
    if (state.className !== "escd-refresh-banner-green") {
      global.SafeRender.appendText(banner, "em", "This information may be outdated. Verify official sources before travel.");
    }
    return banner;
  }

  function renderTableElement(lifecycles) {
    var section = document.createElement("section");
    section.className = "escd-refresh-lifecycle";
    section.setAttribute("aria-label", "Refresh lifecycle");
    global.SafeRender.appendText(section, "h2", "Refresh Lifecycle");
    global.SafeRender.appendText(section, "p", "A CAP check records whether the browser received validated backend JSON. External CAP feeds are fetched only by the backend.");

    var table = document.createElement("table");
    table.className = "escd-refresh-table";
    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    ["Source", "Category", "Status", "Last checked", "Last successful update", "Official source timestamp", "Data age"].forEach(function (label) {
      global.SafeRender.appendText(headRow, "th", label);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    (lifecycles || []).forEach(function (life) {
      var row = document.createElement("tr");
      row.className = "escd-refresh-" + life.status;
      global.SafeRender.appendText(row, "td", life.sourceName);
      global.SafeRender.appendText(row, "td", life.category);
      var statusCell = document.createElement("td");
      var chip = document.createElement("span");
      chip.className = "escd-refresh-chip escd-refresh-chip-" + life.status;
      chip.textContent = statusLabel(life.status);
      statusCell.appendChild(chip);
      row.appendChild(statusCell);
      global.SafeRender.appendText(row, "td", life.fetchCompletedAt || life.refreshAttemptedAt || "Not checked");
      global.SafeRender.appendText(row, "td", life.lastSuccessfulFetchAt || "No successful update");
      global.SafeRender.appendText(row, "td", life.sourcePublishedAt || "No official timestamp");
      global.SafeRender.appendText(row, "td", life.dataAgeMinutes === null ? "No verified data age" : life.dataAgeMinutes + " min");
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    section.appendChild(table);
    if ((lifecycles || []).some(function (life) { return life.status !== "fresh"; })) {
      global.SafeRender.appendText(section, "div", "This information may be outdated. Verify official sources before travel.", "escd-data-warning").setAttribute("role", "alert");
    }
    return section;
  }

  function lifecyclesFromAssessment(assessment) {
    return (assessment && assessment.sources || []).map(function (source) {
      return source.refreshLifecycle;
    }).filter(Boolean);
  }

  function summarize(lifecycles) {
    var list = lifecycles || [];
    if (!list.length || list.every(function (item) { return item.status === "failed" || item.status === "unavailable"; })) {
      return "CAP source check failed - verified backend CAP advisory unavailable";
    }
    if (list.some(function (item) { return item.status === "failed" || item.status === "unavailable"; })) {
      return "Backend CAP data loaded - some sources unavailable";
    }
    if (list.some(function (item) { return item.status === "fresh"; })) {
      return "Backend CAP advisory loaded.";
    }
    return "CAP sources checked - no newer backend CAP advisory found.";
  }

  global.RefreshManager = {
    begin: begin,
    lifecyclesFromAssessment: lifecyclesFromAssessment,
    recordSource: recordSource,
    recordSources: recordSources,
    renderBannerElement: renderBannerElement,
    renderTableElement: renderTableElement,
    summarize: summarize
  };
}(window));
