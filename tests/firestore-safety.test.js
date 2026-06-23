const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { firestoreCacheConfig, isAllowedCapCity } = require("../utils/firestoreCacheConfig");
const { isAlertWithinHistory } = require("../utils/capCache");

const config = firestoreCacheConfig();
assert.equal(config.enabled, true, "Firestore CAP cache defaults enabled when credentials exist");
assert.equal(config.costSafeMode, true, "Firestore cost-safe mode defaults enabled");
assert.equal(config.maxHistoryHours, 72, "CAP history defaults to 72 hours");
assert.equal(config.writeOnlyOnChange, true, "change-only writes default enabled");

assert.equal(isAllowedCapCity("mumbai"), true, "Mumbai cache document is allowed");
assert.equal(isAllowedCapCity("user-123"), false, "user-specific cache documents are rejected");

const nowMs = Date.parse("2026-06-22T10:00:00Z");
assert.equal(isAlertWithinHistory({ expiresAt: "2026-06-19T10:00:00Z" }, nowMs, 72), true, "alert at history boundary is retained");
assert.equal(isAlertWithinHistory({ expiresAt: "2026-06-19T09:59:59Z" }, nowMs, 72), false, "alert older than history limit is removed");

const publicFiles = ["api/firestoreCache.js", "assets/js/firestore-cache-client.js"].map((file) => {
  return fs.readFileSync(path.join(__dirname, "..", file), "utf8");
}).join("\n");
assert.doesNotMatch(publicFiles, /onSnapshot|addSnapshotListener|listen\s*\(/i, "public dashboard uses no Firestore real-time listeners");
assert.doesNotMatch(publicFiles, /method\s*:\s*["'](?:PATCH|POST|PUT|DELETE)["']/i, "public dashboard performs no Firestore writes on page load");

console.log("Firestore safety tests passed");
