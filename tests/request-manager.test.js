const assert = require("node:assert/strict");
const { fetchWithTimeout, runWithTimeout, classifyError } = require("../utils/requestManager");

async function run() {
  const okResponse = { ok: true, status: 200 };
  const success = await fetchWithTimeout("https://example.com/ok", {}, {
    timeoutMs: 100,
    fetchImpl: async () => okResponse,
    logger: null
  });
  assert.equal(success.status, "success", "successful request status");
  assert.equal(success.httpStatus, 200, "successful request http status");
  assert.equal(success.retried, false, "successful request is not retried");
  assert.equal(typeof success.durationMs, "number", "duration is logged");

  let attempts = 0;
  const retry = await fetchWithTimeout("https://example.com/retry", {}, {
    timeoutMs: 100,
    fetchImpl: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("fetch failed");
      return okResponse;
    },
    logger: null
  });
  assert.equal(retry.status, "success", "non-critical request retries once");
  assert.equal(retry.retried, true, "retry flag");
  assert.equal(retry.attempts.length, 2, "two attempts recorded");

  attempts = 0;
  const critical = await fetchWithTimeout("https://example.com/critical", {}, {
    timeoutMs: 100,
    critical: true,
    fetchImpl: async () => {
      attempts += 1;
      throw new Error("fetch failed");
    },
    logger: null
  });
  assert.equal(critical.status, "failed", "critical request fails");
  assert.equal(critical.retried, false, "critical request is not retried");
  assert.equal(attempts, 1, "critical request single attempt");

  const timeout = await fetchWithTimeout("https://example.com/timeout", {}, {
    timeoutMs: 5,
    fetchImpl: async (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }),
    logger: null
  });
  assert.equal(timeout.status, "timeout", "timeout status");
  assert.equal(timeout.errorClassification, "timeout", "timeout classification");
  assert.equal(timeout.timedOut, true, "timeout flag");

  const operation = await runWithTimeout(async () => ({ ok: true }), {
    timeoutMs: 100,
    logger: null
  });
  assert.equal(operation.status, "success", "managed operation status");
  assert.deepEqual(operation.value, { ok: true }, "managed operation value");

  let operationAttempts = 0;
  const operationRetry = await runWithTimeout(async () => {
    operationAttempts += 1;
    if (operationAttempts === 1) throw Object.assign(new Error("fetch failed"), { code: "ECONNRESET" });
    return "recovered";
  }, {
    timeoutMs: 100,
    logger: null
  });
  assert.equal(operationRetry.value, "recovered", "managed operation retries once");
  assert.equal(operationRetry.retried, true, "managed operation retry flag");

  const operationTimeout = await runWithTimeout(async () => new Promise(() => {}), {
    timeoutMs: 5,
    retry: false,
    logger: null
  });
  assert.equal(operationTimeout.status, "timeout", "managed operation timeout status");
  assert.equal(operationTimeout.timedOut, true, "managed operation timeout flag");

  const controller = new AbortController();
  const aborted = fetchWithTimeout("https://example.com/abort", { signal: controller.signal }, {
    timeoutMs: 100,
    fetchImpl: async (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }),
    logger: null
  });
  controller.abort();
  const abortedResult = await aborted;
  assert.equal(abortedResult.errorClassification, "timeout", "abort controller classifies abort");

  assert.equal(classifyError(null, { status: 503 }), "server_error", "server error classification");
  assert.equal(classifyError(null, { status: 404 }), "not_found", "not found classification");
}

run()
  .then(() => console.log("Request manager tests passed"))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
