(function (global) {
  "use strict";

  function sources(assessment) {
    return assessment && assessment.criticalSources || [];
  }

  function byType(assessment, type) {
    return sources(assessment).filter(function (source) {
      return source.sourceType === type || source.sourceCategory === type;
    });
  }

  function hasStatus(list, statuses) {
    return list.some(function (source) {
      return statuses.indexOf(source.status) !== -1 || statuses.indexOf(source.verificationStatus) !== -1;
    });
  }

  function unavailable(list) {
    return hasStatus(list, ["unavailable", "unverified", "expired", "demo"]);
  }

  function stale(list) {
    return hasStatus(list, ["stale"]);
  }

  function severeContext(context) {
    var risk = String(context && context.riskLevel || "").toLowerCase();
    var weather = String(context && context.weatherStatus || "").toLowerCase();
    return risk === "red" || context && context.emergencyFlag === true || /red|severe|extreme|storm|flood|heavy/.test(weather);
  }

  function allCriticalFailed(assessment) {
    var critical = sources(assessment);
    return critical.length > 0 && critical.every(function (source) {
      return unavailable([source]);
    });
  }

  function blocked(assessment) {
    return assessment.hasDemo || assessment.hasExpired || assessment.hasUnavailable || assessment.criticalBlocked;
  }

  function missingTrustedTiming(assessment) {
    return sources(assessment).some(function (source) {
      return !source.lastVerifiedAt && !source.verifiedAt && !source.sourcePublishedAt;
    });
  }

  function result(riskLevel, label, advisoryStatus, reason) {
    return { riskLevel: riskLevel, label: label, advisoryStatus: advisoryStatus, reason: reason };
  }

  function calculate(assessment, context) {
    if (!assessment) {
      return result("unavailable", "Unavailable", "unavailable", "Critical source data is unavailable.");
    }

    var weather = byType(assessment, "weather");
    var traffic = byType(assessment, "traffic");
    var transport = byType(assessment, "transport").concat(byType(assessment, "rail"), byType(assessment, "metro_monorail"));
    var emergency = byType(assessment, "emergency").concat(byType(assessment, "police"));

    if (allCriticalFailed(assessment)) {
      return result("unavailable", "Unavailable", "unavailable", "Live advisory unavailable. Verify official sources before travel.");
    }

    if (severeContext(context) && unavailable(emergency)) {
      return result("red", "Red", "unavailable", "Emergency source is unavailable during severe weather or emergency conditions.");
    }

    if (unavailable(weather)) {
      return result("unavailable", "Unavailable", "unavailable", "Critical weather source is unavailable, unverified, or expired.");
    }

    if (stale(traffic) && stale(transport)) {
      var requested = String(context && context.riskLevel || "amber").toLowerCase();
      return requested === "red"
        ? result("red", "Red", "stale", "Traffic and transport sources are stale during high-risk conditions.")
        : result("amber", "Amber", "stale", "Traffic and transport sources are stale. Verify official sources before travel.");
    }

    if (blocked(assessment)) {
      return result("unavailable", "Unavailable", assessment.advisoryStatus, "Critical source data is unavailable, expired, unverified, or demo-only.");
    }

    if (missingTrustedTiming(assessment)) {
      return result("unavailable", "Unavailable", "unavailable", "Critical source timing is missing; refresh attempt time cannot be used for safety decisions.");
    }

    if (assessment.criticalStale) {
      return result("amber", "Amber", "stale", "Some critical source data is stale. Verify official sources before travel.");
    }

    var risk = String(context && context.riskLevel || "green").toLowerCase();
    if (risk !== "red" && risk !== "amber" && risk !== "green") risk = "green";
    return result(risk, risk.charAt(0).toUpperCase() + risk.slice(1), "live", "All critical source data is live and verified.");
  }

  global.RiskEngine = { calculate: calculate };
}(window));
