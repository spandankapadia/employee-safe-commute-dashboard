const assert = require("node:assert/strict");
const { planJourney } = require("../api/checkJourney");
const { scoreRoute } = require("../utils/routeRisk");
const { createJourneySafetyView, renderJourneySafetyHtml } = require("../utils/journeySafetyUi");

const now = "2026-06-19T09:00:00.000Z";

async function run() {
  const unavailable = await planJourney({
    city: "Mumbai",
    from: "Home",
    to: "Office"
  });
  assert.equal(unavailable.status, "unavailable", "journey fails closed without providers");
  assert.equal(unavailable.stage, "geocode", "missing providers fail at geocode stage");
  assert.equal(unavailable.safetyUi.validationText, "Route validation unavailable", "no provider UI is safe");

  const providers = {
    geocoder: {
      async geocode({ query }) {
        return {
          label: query,
          lat: query === "Home" ? 19.07 : 19.00,
          lng: query === "Home" ? 72.87 : 72.83,
          sourceName: "Test geocoder",
          sourceUrl: "https://example.com/geocode",
          verifiedAt: now
        };
      }
    },
    routing: {
      async calculateRoutes({ origin, destination }) {
        return {
          sourceName: "Test routing provider",
          verifiedAt: now,
          routes: [{
            id: "route-1",
            name: "Home to Office via Hindmata",
            origin,
            destination,
            mode: "road",
            durationMinutes: 45,
            delayMinutes: 20,
            areas: ["Hindmata", "Lower Parel"],
            steps: [{ instruction: "Pass Hindmata junction" }]
          }]
        };
      }
    }
  };

  const planned = await planJourney({
    city: "Mumbai",
    from: "Home",
    to: "Office",
    mode: "road",
    checkedAt: now,
    verifiedAt: now,
    sourceStatus: "live",
    alerts: [{
      eventType: "waterlogging",
      severity: "red",
      locationName: "Hindmata",
      message: "Flooding reported near Hindmata.",
      sourceId: "bmc-disaster",
      sourceName: "BMC Disaster Management",
      sourceUrl: "https://dm.mcgm.gov.in",
      sourceType: "official_website",
      isOfficialSource: true,
      verifiedAt: now,
      lastSeenAt: now
    }]
  }, providers);

  assert.equal(planned.status, "planned", "journey completes with configured providers");
  assert.equal(planned.stage, "complete", "journey reaches complete stage");
  assert.equal(planned.routes.length, 1, "route returned");
  assert.equal(planned.selectedRoute.alertOverlay.affectedAlertCount, 1, "alert overlay finds affected area");
  assert.equal(planned.routeRisk.riskLevel, "red", "route risk reflects flooding alert");
  assert.equal(planned.routeRisk.confidence, "confirmed", "confirmed alert gives confirmed route confidence");
  assert.equal(planned.routeRisk.blockedSegments.length, 1, "confirmed flooding creates blocked segment");
  assert.equal(planned.routeRisk.floodRisk.status, "confirmed_live_flooding", "flood risk is confirmed live flooding");
  assert.equal(planned.safetyUi.validationText, "Validated by routing provider", "valid route UI shows validation");
  assert.equal(planned.safetyUi.providerName, "Test routing provider", "valid route UI shows provider");
  assert.equal(planned.safetyUi.lastCheckedTime, now, "valid route UI shows last checked time");
  assert.match(planned.safetyUi.routeRiskScore, /3 \/ 4|4 \/ 4/, "valid route UI shows route risk score");
  assert.equal(planned.safetyUi.affectedAlerts.length, 1, "valid route UI shows affected alerts");
  assert.equal(planned.safetyUi.sourceFreshness, "live", "valid route UI shows source freshness");
  assert.equal(planned.safetyUi.aiSummaryLabel, "Rule-based summary of validated route (AI disabled)", "AI disabled remains safe");
  assert.equal(planned.selectedRoute.severityScore, planned.routeRisk.severityScore, "route option exposes severity score");
  assert.equal(planned.selectedRoute.confidence, planned.routeRisk.confidence, "route option exposes confidence");
  assert.ok(Array.isArray(planned.selectedRoute.affectedAlerts), "route option exposes affected alerts");
  assert.match(planned.summary.summaryText, /Risk: Red/i, "summary includes verified risk");
  assert.match(renderJourneySafetyHtml(planned), /Validated by routing provider/, "HTML UI shows validation text");

  const routingFailure = await planJourney({
    city: "Mumbai",
    from: "Home",
    to: "Office",
    mode: "road"
  }, {
    geocoder: providers.geocoder,
    routing: {
      async calculateRoutes() {
        throw new Error("routing down");
      }
    }
  });
  assert.equal(routingFailure.status, "unavailable", "routing API failure fails safely");
  assert.equal(routingFailure.stage, "routing", "routing API failure reports routing stage");
  assert.equal(routingFailure.safetyUi.validationText, "Route validation unavailable", "routing failure UI is safe");

  const aiFailure = await planJourney({
    city: "Mumbai",
    from: "Home",
    to: "Office",
    mode: "road",
    checkedAt: now,
    verifiedAt: now,
    sourceStatus: "live",
    alerts: []
  }, Object.assign({}, providers, {
    aiSummary: {
      async summarizeJourney() {
        throw new Error("ai down");
      }
    }
  }));
  assert.equal(aiFailure.status, "planned", "AI failure does not break validated route");
  assert.equal(aiFailure.summary.generatedBy, "rule_based_journey_summary", "AI failure falls back to rule summary");
  assert.equal(aiFailure.safetyUi.aiSummaryLabel, "AI summary unavailable - showing rule-based validated route summary", "AI failure UI is explicit");

  const aiSuccess = await planJourney({
    city: "Mumbai",
    from: "Home",
    to: "Office",
    mode: "road",
    checkedAt: now,
    verifiedAt: now,
    sourceStatus: "live",
    alerts: []
  }, Object.assign({}, providers, {
    aiSummary: {
      async summarizeJourney() {
        return {
          headline: "AI summary",
          summaryText: "AI summarized the validated route.",
          advisoryText: "Use the validated route with routine checks."
        };
      }
    }
  }));
  assert.equal(aiSuccess.safetyUi.aiSummaryLabel, "AI summary of validated route", "AI summary label shown only for AI summary");

  const staleAlertPlan = await planJourney({
    city: "Mumbai",
    from: "Home",
    to: "Office",
    mode: "road",
    checkedAt: now,
    verifiedAt: now,
    sourceStatus: "live",
    alerts: [{
      eventType: "traffic",
      severity: "amber",
      locationName: "Hindmata",
      message: "Stale traffic delay near Hindmata.",
      sourceFreshness: "stale",
      verificationStatus: "stale",
      lastSeenAt: now
    }]
  }, providers);
  assert.equal(staleAlertPlan.safetyUi.sourceFreshness, "stale", "stale alert data appears in source freshness UI");

  const historicalRouteRisk = scoreRoute({
    id: "historical-route",
    mode: "road",
    durationMinutes: 20,
    distanceKm: 5,
    sourceStatus: "live",
    alertOverlay: {
      affectedAlerts: [{
        eventType: "waterlogging",
        severityScore: 3,
        confidence: "historical",
        floodClassification: "historical flood-prone location",
        message: "Known flood hotspot only.",
        locationName: "Milan Subway"
      }]
    }
  });
  assert.equal(historicalRouteRisk.riskLevel, "amber", "historical alerts warn but do not block route");
  assert.equal(historicalRouteRisk.floodRisk.status, "historical_hotspot", "historical flood risk classified");

  const fallbackRouteRisk = scoreRoute({
    id: "fallback-route",
    mode: "road",
    durationMinutes: 20,
    distanceKm: 5,
    sourceStatus: "live",
    alertOverlay: {
      affectedAlerts: [{
        eventType: "traffic",
        severityScore: 1,
        confidence: "fallback",
        message: "Demo traffic looks clear."
      }]
    }
  });
  assert.notEqual(fallbackRouteRisk.riskLevel, "green", "fallback data cannot validate route as safe");
  assert.equal(fallbackRouteRisk.confidence, "fallback", "fallback alert keeps fallback route confidence");

  const expiredRouteRisk = scoreRoute({
    id: "expired-route",
    mode: "metro",
    durationMinutes: 25,
    distanceKm: 8,
    sourceStatus: "expired",
    alertOverlay: { affectedAlerts: [] }
  });
  assert.notEqual(expiredRouteRisk.riskLevel, "green", "expired data cannot mark a route safe");
  assert.equal(expiredRouteRisk.sourceHealth.expired, true, "expired source health is exposed");

  const view = createJourneySafetyView(planned);
  assert.equal(view.validationText, "Validated by routing provider", "view model exposes validation text");
  assert.equal(view.affectedAlerts.length, 1, "view model exposes affected alerts");
}

run()
  .then(() => console.log("Journey planning tests passed"))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
