# Homepage Source Health Manual Tests

Run with `vercel dev`. Open `/`, then use browser network tools and `Check for Updates`. Confirm request order for each selected city:

```text
POST /api/cap/fetch?city=currentCity
/api/cap/alerts?city=currentCity
/api/source-health?city=currentCity
/api/cap/city-risk?city=currentCity
```

After completion, confirm city risk cards, active alerts, source-health panel, source-verification panel, and homepage timestamp placeholders update together.

## Scenarios

1. Source health success
   - Return valid refresh, successful-fetch, and verification timestamps with `sourceFreshness: fresh` and `mode: live`.
   - Expect green `Fresh verified sources`, updated risk cards, alerts, timestamps, checked-source list, and no failed-source list.

2. Source health unavailable
   - Return HTTP failure or `sourceFreshness: unavailable`.
   - Expect red unavailable warning, `Unavailable` placeholders where values are missing, and no Green/Safe state.

3. Stale data
   - Return valid verification plus `sourceFreshness: stale`, `mode: stale`, and nonzero data age.
   - Expect amber warning, original successful-fetch timestamp, and stale label.

4. No successful fetch
   - Return refresh-attempt timestamp but no `lastSuccessfulFetch`.
   - Expect red unavailable state. Refresh-attempt time must not become successful-fetch time.

5. Failed source
   - Include one or more `failedSources` with source name, city, status, and error.
   - Expect red unavailable state and visible failed-source rows.

6. Parser warning
   - Return valid verification plus `sourceFreshness: parser-warning` and `mode: stale`.
   - Expect amber warning. Parsed data must not appear fresh.

Reload after each case. Confirm page load performs no Firestore write and no real-time listener starts.
