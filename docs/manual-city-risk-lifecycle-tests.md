# City Risk Badge Lifecycle Manual Tests

Run against a local or preview deployment with demo/fallback disabled unless the case says otherwise.

1. No CAP data
   - Clear CAP cache or use a city with no cached CAP/source-health document.
   - Load `/`.
   - Expected: Mumbai, Delhi, Bengaluru badges show `Unavailable`; source warning remains visible; no Green/Safe text.

2. Verified green risk
   - Seed city risk response with verified official source health, no active unexpired CAP alerts.
   - Load `/`.
   - Expected: badge shows Green / `No active CAP alert`; `lastVerification` exists.

3. Amber alert
   - Seed one verified official active CAP alert with risk score 1 or 2, or stale parser-warning source health.
   - Click `Check for Updates`.
   - Expected: badge changes to Amber after CAP fetch/source-health update.

4. Red emergency alert
   - Seed verified official unexpired active CAP alert with risk score 3 or 4.
   - Click `Check for Updates`.
   - Expected: badge changes to Red only when the alert is active, official, verified, and not expired.

5. Expired alert
   - Seed an alert with `expiresAt` in the past.
   - Load page and click `Check for Updates`.
   - Expected: badge stays `Unavailable`; expired alert cannot set Green/Amber/Red.

6. Stale source health
   - Seed source health as `stale` with a previous successful fetch.
   - Load page or click `Check for Updates`.
   - Expected: badge cannot show Green; stale data shows Amber/unavailable based on API risk result.

7. API failure
   - Make `/api/cap/city-risk` fail or return invalid JSON.
   - Load page and click `Check for Updates`.
   - Expected: all badges render `Unavailable`; no fake verified/live risk appears.
