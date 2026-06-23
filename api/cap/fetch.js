const { parseSachetFeed } = require("../../utils/parseSachetFeed");
const { normalizeCapAlerts, toCap4fStore } = require("../../utils/normalizeCapAlert");
const { scoreCapAlerts, validationFor } = require("../../utils/scoreCapAlert");
const { dedupeCapAlerts } = require("../../utils/capDedupe");
const { dataHash, isAlertWithinHistory, storeCapCache } = require("../../utils/capCache");
const { fetchWithTimeout } = require("../../utils/requestManager");
const { canonicalCity, getFetchableCapSources } = require("../../utils/sourceRegistry");

const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_LINKED_ALERTS = 20;

function boundedTimeout(value) {
  const timeout = Number(value || DEFAULT_TIMEOUT_MS);
  return Math.max(10_000, Math.min(15_000, Number.isFinite(timeout) ? timeout : DEFAULT_TIMEOUT_MS));
}

function processParsedFeed(feed, context) {
  const normalized = normalizeCapAlerts(feed, {
    city: context.city,
    source: context.source,
    normalizedAt: context.normalizedAt || new Date(context.nowMs).toISOString()
  });
  const validations = normalized.map((alert) => validationFor(alert, context.nowMs));
  const scored = scoreCapAlerts(normalized, { nowMs: context.nowMs, verifiedAt: context.normalizedAt });
  const alerts = dedupeCapAlerts(scored);
  const warnings = validations.flatMap((validation, index) => {
    const identifier = normalized[index].alertCore.identifier || index + 1;
    if (validation.expired) return ["CAP alert " + identifier + " is expired."];
    if (validation.cityMismatch) return ["CAP alert " + identifier + " does not explicitly match the requested city."];
    if (validation.missing.length) return ["CAP alert " + identifier + " is missing required fields: " + validation.missing.join(", ") + "."];
    return [];
  });
  return {
    alerts,
    warnings,
    stages: {
      normalized: normalized.length,
      validated: validations.filter((validation) => validation.valid).length,
      scored: scored.length,
      deduped: alerts.length
    },
    entities: toCap4fStore(alerts)
  };
}

function approvedAlertLink(link, source) {
  try {
    const candidate = new URL(link);
    const configured = new URL(source.capFeedUrl);
    return candidate.protocol === "https:" && candidate.hostname === configured.hostname ? candidate.href : null;
  } catch (_error) {
    return null;
  }
}

async function expandLinkedCapItems(feed, source, options) {
  const direct = (feed.items || []).filter((item) => item.cap);
  const linked = (feed.items || []).filter((item) => !item.cap && approvedAlertLink(item.link, source)).slice(0, MAX_LINKED_ALERTS);
  if (!linked.length) return { format: feed.format, items: direct, warnings: feed.warnings || [] };
  const results = await Promise.all(linked.map(async (item) => {
    const managed = await fetchWithTimeout(item.link, {
      method: "GET", redirect: "follow",
      headers: { "Accept": "application/cap+xml, application/xml, text/xml" }
    }, {
      timeoutMs: boundedTimeout(options.timeoutMs), critical: true, retry: false,
      fetchImpl: options.fetchImpl, requestName: "sachet-cap-alert-link", logger: options.logger
    });
    if (!managed.ok) return { items: [], warning: "A SACHET alert link could not be fetched." };
    try {
      const parsed = parseSachetFeed(await managed.response.text());
      return parsed.format === "cap"
        ? { items: parsed.items, warning: null }
        : { items: [], warning: "A SACHET alert link did not return direct CAP XML." };
    } catch (_error) {
      return { items: [], warning: "A SACHET alert link returned malformed XML." };
    }
  }));
  return {
    format: feed.format,
    items: direct.concat(results.flatMap((result) => result.items)),
    warnings: (feed.warnings || []).concat(results.map((result) => result.warning).filter(Boolean))
  };
}

async function fetchSource(source, city, options) {
  const checkedAt = new Date(options.nowMs).toISOString();
  const managed = await fetchWithTimeout(source.capFeedUrl, {
    method: "GET",
    redirect: "follow",
    headers: {
      "Accept": "application/cap+xml, application/rss+xml, application/atom+xml, application/xml, text/xml",
      "User-Agent": "EmployeeSafeCommuteDashboard/1.0"
    }
  }, {
    timeoutMs: boundedTimeout(options.timeoutMs),
    critical: true,
    retry: false,
    fetchImpl: options.fetchImpl,
    requestName: "sachet-cap-feed",
    logger: options.logger
  });

  if (!managed.ok) {
    return {
      alerts: [],
      health: {
        sourceId: source.sourceId,
        sourceName: source.sourceName,
        city,
        category: source.category,
        status: managed.timedOut ? "failed" : "unavailable",
        lastCheckedAt: checkedAt,
        lastSuccessfulFetch: null,
        lastVerifiedAt: null,
        officialUrl: source.officialUrl,
        errorMessage: managed.timedOut ? "SACHET request timed out." : "SACHET request failed."
      },
      error: {
        sourceId: source.sourceId,
        sourceName: source.sourceName,
        status: managed.status,
        httpStatus: managed.httpStatus || null,
        errorClassification: managed.errorClassification,
        errorMessage: managed.timedOut ? "SACHET request timed out." : "SACHET request failed."
      }
    };
  }

  try {
    const xml = await managed.response.text();
    const parsedFeed = parseSachetFeed(xml);
    const feed = await expandLinkedCapItems(parsedFeed, source, options);
    if (feed.format === "unknown") throw new Error(feed.warnings[0] || "Unknown SACHET feed format.");
    const processed = processParsedFeed(feed, { city, source, nowMs: options.nowMs, normalizedAt: checkedAt });
    const alerts = processed.alerts;
    const verifiedCount = alerts.filter((alert) => alert.verificationMetadata.verificationStatus === "verified").length;
    const warnings = (feed.warnings || []).concat(processed.warnings);
    return {
      alerts,
      entities: processed.entities,
      health: {
        sourceId: source.sourceId,
        sourceName: source.sourceName,
        city,
        category: source.category,
        status: "live",
        feedFormat: feed.format,
        lastCheckedAt: checkedAt,
        lastSuccessfulFetch: checkedAt,
        lastVerifiedAt: checkedAt,
        officialUrl: source.officialUrl,
        alertCount: alerts.length,
        verifiedAlertCount: verifiedCount,
        warnings,
        pipelineStages: processed.stages,
        errorMessage: null
      },
      error: null
    };
  } catch (error) {
    return {
      alerts: [],
      health: {
        sourceId: source.sourceId,
        sourceName: source.sourceName,
        city,
        category: source.category,
        status: "unavailable",
        lastCheckedAt: checkedAt,
        lastSuccessfulFetch: null,
        lastVerifiedAt: null,
        officialUrl: source.officialUrl,
        errorMessage: "SACHET feed parsing or validation failed."
      },
      error: {
        sourceId: source.sourceId,
        sourceName: source.sourceName,
        status: "parse-failed",
        httpStatus: managed.httpStatus || null,
        errorClassification: "invalid_feed",
        errorMessage: "SACHET feed parsing or validation failed."
      }
    };
  }
}

async function runCapFetch(city, options = {}) {
  const canonical = canonicalCity(city);
  if (!canonical) {
    return { ok: false, status: "invalid-city", checkedAt: new Date().toISOString(), errorMessage: "Unknown city. Use mumbai, delhi, or bengaluru." };
  }

  const sources = Array.isArray(options.sources)
    ? options.sources.filter((source) => source.enabled === true && source.official === true && source.capFeedUrl)
    : getFetchableCapSources({ city: canonical });
  const allowedIds = new Set(getFetchableCapSources({ city: canonical }).map((source) => source.sourceId));
  const allowedSources = sources.filter((source) => allowedIds.has(source.sourceId));
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();

  if (!allowedSources.length) {
    const unavailable = {
      ok: false,
      status: "unavailable",
      checkedAt: new Date(nowMs).toISOString(),
      city: canonical,
      alerts: [],
      dedupedAlerts: [],
      sourceHealth: [],
      errors: [],
      errorMessage: "No enabled official CAP source is configured for this city."
    };
    if (options.store !== false) {
      const stored = await storeCapCache(canonical, unavailable, nowMs, {
        memoryOnly: options.memoryOnly, logger: options.logger, fetchImpl: options.firestoreFetchImpl
      });
      unavailable.cacheStatus = stored.cacheStatus || (options.memoryOnly ? "memory-only" : "available");
      unavailable.cacheMessage = stored.persistenceWarning || null;
    }
    return unavailable;
  }

  const results = await Promise.all(allowedSources.map((source) => fetchSource(source, canonical, {
    nowMs,
    timeoutMs: options.timeoutMs,
    fetchImpl: options.fetchImpl,
    logger: options.logger
  })));
  const bundles = dedupeCapAlerts(results.flatMap((result) => result.alerts))
    .filter((bundle) => isAlertWithinHistory(bundle.displayModel, nowMs));
  const entities = toCap4fStore(bundles);
  const alerts = entities.displayModel;
  const errors = results.map((result) => result.error).filter(Boolean);

  const response = {
    ok: errors.length < results.length,
    status: errors.length === results.length ? "failed" : errors.length ? "partial" : "success",
    checkedAt: new Date(nowMs).toISOString(),
    city: canonical,
    alerts,
    dedupedAlerts: alerts,
    entities,
    dataHash: dataHash(canonical, alerts),
    sourceHealth: results.map((result) => result.health),
    errors,
    errorMessage: errors.length === results.length ? "SACHET CAP data is unavailable." : null
  };
  if (options.store !== false) {
    const stored = await storeCapCache(canonical, response, nowMs, {
      memoryOnly: options.memoryOnly, logger: options.logger, fetchImpl: options.firestoreFetchImpl
    });
    response.cacheStatus = stored.cacheStatus || (options.memoryOnly ? "memory-only" : "available");
    response.cacheMessage = stored.persistenceWarning || null;
    response.capPayloadUnchanged = stored.capPayloadUnchanged === true;
  }
  return response;
}

function queryCity(request) {
  if (request.query && request.query.city) return request.query.city;
  try {
    return new URL(request.url || "", "http://localhost").searchParams.get("city") || "";
  } catch (_error) {
    return "";
  }
}

module.exports = async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  if (request.method !== "GET" && request.method !== "POST") {
    response.status(405).json({ ok: false, status: "method-not-allowed", errorMessage: "Method not allowed." });
    return;
  }
  try {
    const result = await runCapFetch(queryCity(request), { timeoutMs: process.env.CAP_FETCH_TIMEOUT_MS });
    // The fetch route reports lifecycle state only. Canonical relations remain server-side;
    // the browser reads the separate display model from /api/cap/alerts.
    const publicResult = Object.assign({}, result, { alertCount: Array.isArray(result.alerts) ? result.alerts.length : 0 });
    delete publicResult.entities;
    delete publicResult.alerts;
    delete publicResult.dedupedAlerts;
    response.status(result.status === "invalid-city" ? 400 : result.status === "failed" ? 502 : 200).json(publicResult);
  } catch (error) {
    console.error("CAP fetch endpoint failed", error);
    response.status(500).json({ ok: false, status: "failed", errorMessage: "CAP fetch endpoint failed." });
  }
};

module.exports.runCapFetch = runCapFetch;
module.exports.fetchSource = fetchSource;
module.exports.processParsedFeed = processParsedFeed;
module.exports.validationFor = validationFor;
module.exports.expandLinkedCapItems = expandLinkedCapItems;
