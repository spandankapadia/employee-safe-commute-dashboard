const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { CITIES, refreshPortalCapSources, summaryFor } = require("../utils/portalCapRefresh");

async function run() {
  const calls = [];
  const counts = { mumbai: 2, delhi: 1, bengaluru: 0 };
  const success = await refreshPortalCapSources({
    updateElements: false,
    requestManager: {
      fetchWithTimeout: async (url, options) => {
        const city = new URL(url, "http://localhost").searchParams.get("city");
        calls.push({ url, method: options.method });
        return {
          ok: true,
          response: {
            json: async () => ({
              ok: true, status: "success", city,
              alertCount: 99,
              sourceHealth: [{ sourceId: "sachet-india", verifiedAlertCount: counts[city] }]
            })
          }
        };
      }
    }
  });
  assert.deepEqual(calls.map((call) => call.url), CITIES.map((city) => `/api/cap/fetch?city=${city}`), "portal refresh targets three city CAP endpoints");
  assert.ok(calls.every((call) => call.method === "POST"), "portal CAP refresh uses POST");
  assert.equal(success.totalVerifiedAlerts, 3, "portal count uses verified alerts, not generic alertCount");
  assert.deepEqual(success.failedCities, [], "successful portal refresh has no failed cities");
  assert.equal(success.message, "CAP check complete. 3 verified alert(s) found across Mumbai, Delhi, and Bengaluru.", "success text matches product copy");

  const partial = summaryFor([
    { city: "mumbai", result: { ok: true, status: "success", sourceHealth: [{ verifiedAlertCount: 1 }] } },
    { city: "delhi", result: { ok: false, status: "failed", errorMessage: "Timeout" } },
    { city: "bengaluru", result: { ok: true, status: "success", sourceHealth: [{ verifiedAlertCount: 0 }] } }
  ]);
  assert.deepEqual(partial.failedCities, ["delhi"], "partial refresh tracks failed city");
  assert.equal(partial.message, "CAP check completed with source issues. Verify official sources before travel.", "partial text matches product copy");

  const endpoint = fs.readFileSync(path.join(__dirname, "..", "api/cap/fetch.js"), "utf8");
  assert.match(endpoint, /request\.method !== "GET" && request\.method !== "POST"/, "CAP endpoint allows portal POST requests");
}

run().then(() => console.log("Portal CAP refresh tests passed")).catch((error) => {
  console.error(error);
  process.exit(1);
});
