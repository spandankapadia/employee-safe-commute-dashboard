function nowMs() {
  return Date.now();
}

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function classifyError(error, response) {
  if (response) {
    if (response.status >= 500) return "server_error";
    if (response.status === 429) return "rate_limited";
    if (response.status === 401 || response.status === 403) return "auth_error";
    if (response.status === 404) return "not_found";
    if (response.status >= 400) return "client_error";
    return "none";
  }
  if (!error) return "none";
  if (error.name === "AbortError" || error.code === "REQUEST_TIMEOUT") return "timeout";
  if (/network|fetch failed|getaddrinfo|enotfound|econnreset|socket|dns/i.test(asText(error.message))) return "network_error";
  return "unknown_error";
}

function createTimeoutError(timeoutMs) {
  const error = new Error("Request timed out after " + timeoutMs + "ms.");
  error.name = "AbortError";
  error.code = "REQUEST_TIMEOUT";
  return error;
}

function joinSignals(primary, secondary) {
  if (!primary) return secondary;
  if (!secondary) return primary;
  const controller = new AbortController();
  function abort() {
    if (!controller.signal.aborted) controller.abort();
  }
  if (primary.aborted || secondary.aborted) abort();
  primary.addEventListener("abort", abort, { once: true });
  secondary.addEventListener("abort", abort, { once: true });
  return controller.signal;
}

function shouldRetry(result, critical) {
  if (critical) return false;
  if (!result) return false;
  return ["timeout", "network_error", "server_error", "rate_limited"].includes(result.errorClassification);
}

function logRequest(record, logger) {
  if (logger === null) return;
  const target = logger || console;
  if (target && typeof target.warn === "function" && record.status !== "success") {
    target.warn("Network request " + record.status, record);
  } else if (target && typeof target.info === "function") {
    target.info("Network request " + record.status, record);
  }
}

async function runAttempt(url, options, config, attempt) {
  const controller = new AbortController();
  const timeoutMs = Number(config.timeoutMs || 8000);
  const startedAt = nowMs();
  let timeoutId;
  const signal = joinSignals(options.signal, controller.signal);
  try {
    timeoutId = setTimeout(() => controller.abort(createTimeoutError(timeoutMs)), timeoutMs);
    if (signal && signal.aborted) throw createTimeoutError(timeoutMs);
    const response = await config.fetchImpl(url, Object.assign({}, options, { signal }));
    const durationMs = nowMs() - startedAt;
    const errorClassification = classifyError(null, response);
    return {
      ok: response.ok,
      response,
      status: response.ok ? "success" : "http_error",
      httpStatus: response.status,
      errorClassification,
      timedOut: false,
      durationMs,
      attempt,
      url: asText(config.requestName || url)
    };
  } catch (error) {
    const durationMs = nowMs() - startedAt;
    const errorClassification = classifyError(error);
    return {
      ok: false,
      response: null,
      status: errorClassification === "timeout" ? "timeout" : "failed",
      httpStatus: "",
      errorClassification,
      timedOut: errorClassification === "timeout",
      durationMs,
      attempt,
      url: asText(config.requestName || url),
      error,
      errorMessage: error && error.message || "Request failed."
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function fetchWithTimeout(url, options = {}, requestOptions = {}) {
  const config = {
    timeoutMs: Number(requestOptions.timeoutMs || options.timeoutMs || 8000),
    critical: requestOptions.critical === true || options.critical === true,
    retry: requestOptions.retry !== undefined ? Boolean(requestOptions.retry) : options.retry !== undefined ? Boolean(options.retry) : undefined,
    logger: requestOptions.logger,
    requestName: requestOptions.requestName || options.requestName || "",
    fetchImpl: requestOptions.fetchImpl || globalThis.fetch
  };
  if (typeof config.fetchImpl !== "function") {
    throw new Error("No fetch implementation is available.");
  }

  const cleanOptions = Object.assign({}, options);
  delete cleanOptions.timeoutMs;
  delete cleanOptions.critical;
  delete cleanOptions.retry;
  delete cleanOptions.requestName;

  const attempts = [];
  let result = await runAttempt(url, cleanOptions, config, 1);
  attempts.push(result);

  const retryAllowed = config.retry === undefined ? !config.critical : config.retry;
  if (retryAllowed && shouldRetry(result, config.critical)) {
    result = await runAttempt(url, cleanOptions, config, 2);
    attempts.push(result);
  }

  const finalResult = Object.assign({}, result, {
    attempts: attempts.map((attempt) => ({
      status: attempt.status,
      httpStatus: attempt.httpStatus,
      errorClassification: attempt.errorClassification,
      timedOut: attempt.timedOut,
      durationMs: attempt.durationMs,
      attempt: attempt.attempt
    })),
    retried: attempts.length > 1
  });

  logRequest({
    url: finalResult.url,
    status: finalResult.status,
    httpStatus: finalResult.httpStatus,
    errorClassification: finalResult.errorClassification,
    timedOut: finalResult.timedOut,
    durationMs: finalResult.durationMs,
    attempts: finalResult.attempts.length,
    critical: config.critical
  }, config.logger);

  return finalResult;
}

async function runOperationAttempt(operation, config, attempt) {
  const controller = new AbortController();
  const timeoutMs = Number(config.timeoutMs || 8000);
  const startedAt = nowMs();
  let timeoutId;
  try {
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        const error = createTimeoutError(timeoutMs);
        controller.abort(error);
        reject(error);
      }, timeoutMs);
    });
    const value = await Promise.race([
      operation({ signal: controller.signal, attempt }),
      timeoutPromise
    ]);
    const durationMs = nowMs() - startedAt;
    return {
      ok: true,
      value,
      status: "success",
      httpStatus: "",
      errorClassification: "none",
      timedOut: false,
      durationMs,
      attempt,
      requestName: asText(config.requestName)
    };
  } catch (error) {
    const durationMs = nowMs() - startedAt;
    const errorClassification = classifyError(error);
    return {
      ok: false,
      value: null,
      status: errorClassification === "timeout" ? "timeout" : "failed",
      httpStatus: "",
      errorClassification,
      timedOut: errorClassification === "timeout",
      durationMs,
      attempt,
      requestName: asText(config.requestName),
      error,
      errorMessage: error && error.message || "Request failed."
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function runWithTimeout(operation, requestOptions = {}) {
  if (typeof operation !== "function") {
    throw new Error("runWithTimeout requires an operation function.");
  }
  const config = {
    timeoutMs: Number(requestOptions.timeoutMs || 8000),
    critical: requestOptions.critical === true,
    retry: requestOptions.retry !== undefined ? Boolean(requestOptions.retry) : undefined,
    logger: requestOptions.logger,
    requestName: requestOptions.requestName || "managed-operation"
  };

  const attempts = [];
  let result = await runOperationAttempt(operation, config, 1);
  attempts.push(result);

  const retryAllowed = config.retry === undefined ? !config.critical : config.retry;
  if (retryAllowed && shouldRetry(result, config.critical)) {
    result = await runOperationAttempt(operation, config, 2);
    attempts.push(result);
  }

  const finalResult = Object.assign({}, result, {
    attempts: attempts.map((attempt) => ({
      status: attempt.status,
      httpStatus: attempt.httpStatus,
      errorClassification: attempt.errorClassification,
      timedOut: attempt.timedOut,
      durationMs: attempt.durationMs,
      attempt: attempt.attempt
    })),
    retried: attempts.length > 1
  });

  logRequest({
    url: finalResult.requestName,
    status: finalResult.status,
    httpStatus: finalResult.httpStatus,
    errorClassification: finalResult.errorClassification,
    timedOut: finalResult.timedOut,
    durationMs: finalResult.durationMs,
    attempts: finalResult.attempts.length,
    critical: config.critical
  }, config.logger);

  return finalResult;
}

module.exports = {
  classifyError,
  fetchWithTimeout,
  runWithTimeout
};
