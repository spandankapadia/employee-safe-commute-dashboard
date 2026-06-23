const assert = require("node:assert/strict");
const { loadCityRisk, normalizeCityRisk } = require("../utils/loadCityRisk");

const unavailable = {
  mumbai: { level: "unavailable", label: "Unavailable" },
  delhi: { level: "unavailable", label: "Unavailable" },
  bengaluru: { level: "unavailable", label: "Unavailable" }
};

assert.deepEqual(normalizeCityRisk("mumbai", {
  city: "mumbai",
  riskLevel: "green",
  riskLabel: "No active CAP alert",
  verifiedOfficialData: false,
  lastVerification: "2026-06-22T10:00:00Z"
}), null, "unverified green cannot pass validation");

assert.deepEqual(normalizeCityRisk("mumbai", {
  city: "mumbai",
  riskLevel: "green",
  riskLabel: "No active CAP alert",
  verifiedOfficialData: true,
  lastVerification: "2026-06-22T10:00:00Z",
  sourceFreshness: "fresh"
}), {
  level: "green",
  label: "No active CAP alert",
  sourceFreshness: "fresh",
  lastVerification: "2026-06-22T10:00:00Z",
  verifiedOfficialData: true
}, "verified official green can pass validation");

(async () => {
  const seen = [];
  const loaded = await loadCityRisk({
    fetch: async (url) => {
      seen.push(url);
      const city = new URL(url, "http://localhost").searchParams.get("city");
      return {
        ok: true,
        async json() {
          return {
            city,
            riskLevel: city === "delhi" ? "amber" : "unavailable",
            riskLabel: city === "delhi" ? "CAP data stale" : "Unavailable",
            verifiedOfficialData: city === "delhi",
            lastVerification: city === "delhi" ? "2026-06-22T10:00:00Z" : null
          };
        }
      };
    }
  });

  assert.deepEqual(seen, [
    "/api/cap/city-risk?city=mumbai",
    "/api/cap/city-risk?city=delhi",
    "/api/cap/city-risk?city=bengaluru"
  ]);
  assert.equal(loaded.delhi.level, "amber");
  assert.equal(loaded.mumbai.level, "unavailable");

  const failed = await loadCityRisk({ fetch: async () => { throw new Error("network down"); } });
  assert.deepEqual(failed, unavailable, "fetch failure returns exact unavailable map");

  console.log("City risk loader tests passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
