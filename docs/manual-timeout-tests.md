# Manual Timeout Test Checklist

Use this checklist before deploying changes that affect source checks, cache reads, AI summaries, journey planning, or dashboard boot.

Core expected behavior for every case:

- The splash/loading screen closes or is removed after the dashboard finishes handling the result.
- The dashboard shows a clear status, warning, or error state.
- Stale, expired, unavailable, failed, or timed-out data is never labeled `Live`.
- Green/Safe guidance is blocked when any critical source is stale, expired, unavailable, or timed out.
- Existing cached information can remain visible only with a stale/outdated warning and its original timestamp.

## API Success

Setup:

- Configure Firestore/cache or a test provider to return current verified data.
- Ensure critical sources have current `lastVerifiedAt`, `sourcePublishedAt`, and data age under the live threshold.

Expected result:

- Splash screen closes.
- Global banner is Green: `Live data active` or equivalent fresh verified state.
- Source chips show `Fresh` or `Live / Verified`.
- `Last successful update`, `Official source timestamp`, and `Data age` are visible.
- Green may be shown only if the local risk engine also returns Green.

## API Timeout

Setup:

- Set a very low timeout, such as `FIRESTORE_TIMEOUT_MS=1` or a test provider that never resolves.
- Load the homepage and one city dashboard.

Expected result:

- Splash screen closes.
- Dashboard shows a Red or unavailable warning such as `Live advisory unavailable. Verify official sources before travel.`
- Cache/source status shows `timeout`, `failed`, or `unavailable`.
- Old data is not re-timestamped and is not labeled `Live`.
- Green/Safe guidance is blocked.

## API Failure

Setup:

- Configure the cache/provider to return HTTP 500, HTTP 403, malformed JSON, or a rejected request.

Expected result:

- Splash screen closes.
- Dashboard shows a clear error or source unavailable state.
- Console warning includes the managed request result with duration and error classification.
- Existing cached data, if shown, keeps its previous timestamp and displays an outdated/stale warning.
- No section claims fresh verified data unless a successful source result was received.

## Partial Source Timeout

Setup:

- Simulate weather success, traffic timeout, transport success, and emergency unavailable.
- Repeat for each city dashboard.

Expected result:

- Splash screen closes.
- Weather and transport sections render their own successful status.
- Traffic section shows timeout/unavailable without breaking other sections.
- Emergency section shows unavailable or verification warning, not an active emergency unless a fresh verified emergency exists.
- Global banner reflects the worst critical source state, usually Amber or Red.
- Green/Safe guidance is blocked when the timed-out source is critical.

## AI Timeout

Setup:

- Temporarily enable `ENABLE_AI_SUMMARY=true`.
- Configure `AI_SUMMARY_PROVIDER` to return a promise that never resolves, or set `AI_TIMEOUT_MS=1`.

Expected result:

- Splash screen closes.
- Core dashboard source health, risk, and advisory sections render normally.
- Generated summary area shows `AI summary unavailable` or timeout messaging.
- AI timeout does not change Red/Amber/Green risk.
- No stale/static data is promoted because the AI summary failed.

## Route Planner Timeout

Setup:

- Configure geocoding or routing provider to never resolve, or set provider timeout very low.
- Submit a journey check on Mumbai and Bengaluru route forms.

Expected result:

- Route form returns a clear unavailable/timeout result.
- UI shows routing provider validation is unavailable or timed out.
- Existing dashboard sections remain usable.
- No route is marked safe from fallback/demo data.
- Expired or stale alert data cannot validate a route.

## Final Pass

After each timeout scenario:

- Click `Check for Updates`.
- Confirm the button result says checked/failed/timeout accurately.
- Confirm `Last checked` may update, but `Last successful update` does not change unless fresh verified data arrived.
- Confirm source freshness tables show per-source states instead of one generic success state.
