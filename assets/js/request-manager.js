(function (global) {
  "use strict";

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
    if (/network|fetch failed|getaddrinfo|enotfound|econnreset|socket|dns|failed to fetch/i.test(asText(error.message))) return "network_error";
    return "unknown_error";
  }

  function createTimeoutError(timeoutMs) {
    var error = new Error("Request timed out after " + timeoutMs + "ms.");
    error.name = "AbortError";
    error.code = "REQUEST_TIMEOUT";
    return error;
  }

  function joinSignals(primary, secondary) {
    if (!primary) return secondary;
    if (!secondary) return primary;
    var controller = new AbortController();
    function abort() {
      if (!controller.signal.aborted) controller.abort();
    }
    if (primary.aborted || secondary.aborted) abort();
    primary.addEventListener("abort", abort, { once: true });
    secondary.addEventListener("abort", abort, { once: true });
    return controller.signal;
  }

  function shouldRetry(result, critical) {
    if (critical || !result) return false;
    return ["timeout", "network_error", "server_error", "rate_limited"].indexOf(result.errorClassification) !== -1;
  }

  function logRequest(record, logger) {
    if (logger === null) return;
    var target = logger || console;
    if (target && typeof target.warn === "function" && record.status !== "success") {
      target.warn("Network request " + record.status, record);
    } else if (target && typeof target.info === "function") {
      target.info("Network request " + record.status, record);
    }
  }

  async function runFetchAttempt(url, options, config, attempt) {
    var controller = new AbortController();
    var timeoutMs = Number(config.timeoutMs || 8000);
    var startedAt = nowMs();
    var timeoutId;
    var signal = joinSignals(options.signal, controller.signal);
    try {
      timeoutId = global.setTimeout(function () {
        controller.abort(createTimeoutError(timeoutMs));
      }, timeoutMs);
      if (signal && signal.aborted) throw createTimeoutError(timeoutMs);
      var response = await config.fetchImpl(url, Object.assign({}, options, { signal: signal }));
      var durationMs = nowMs() - startedAt;
      var errorClassification = classifyError(null, response);
      return {
        ok: response.ok,
        response: response,
        status: response.ok ? "success" : "http_error",
        httpStatus: response.status,
        errorClassification: errorClassification,
        timedOut: false,
        durationMs: durationMs,
        attempt: attempt,
        url: asText(config.requestName || url)
      };
    } catch (error) {
      var failedDurationMs = nowMs() - startedAt;
      var failedClassification = classifyError(error);
      return {
        ok: false,
        response: null,
        status: failedClassification === "timeout" ? "timeout" : "failed",
        httpStatus: "",
        errorClassification: failedClassification,
        timedOut: failedClassification === "timeout",
        durationMs: failedDurationMs,
        attempt: attempt,
        url: asText(config.requestName || url),
        error: error,
        errorMessage: error && error.message || "Request failed."
      };
    } finally {
      if (timeoutId) global.clearTimeout(timeoutId);
    }
  }

  async function fetchWithTimeout(url, options, requestOptions) {
    var cleanOptions = Object.assign({}, options || {});
    var config = {
      timeoutMs: Number((requestOptions && requestOptions.timeoutMs) || cleanOptions.timeoutMs || 8000),
      critical: Boolean(requestOptions && requestOptions.critical === true || cleanOptions.critical === true),
      retry: requestOptions && requestOptions.retry !== undefined ? Boolean(requestOptions.retry) : cleanOptions.retry !== undefined ? Boolean(cleanOptions.retry) : undefined,
      logger: requestOptions && requestOptions.logger,
      requestName: requestOptions && requestOptions.requestName || cleanOptions.requestName || "",
      fetchImpl: requestOptions && requestOptions.fetchImpl || global.fetch
    };
    if (typeof config.fetchImpl !== "function") {
      throw new Error("No fetch implementation is available.");
    }
    delete cleanOptions.timeoutMs;
    delete cleanOptions.critical;
    delete cleanOptions.retry;
    delete cleanOptions.requestName;

    var attempts = [];
    var result = await runFetchAttempt(url, cleanOptions, config, 1);
    attempts.push(result);
    var retryAllowed = config.retry === undefined ? !config.critical : config.retry;
    if (retryAllowed && shouldRetry(result, config.critical)) {
      result = await runFetchAttempt(url, cleanOptions, config, 2);
      attempts.push(result);
    }
    var finalResult = Object.assign({}, result, {
      attempts: attempts.map(function (attempt) {
        return {
          status: attempt.status,
          httpStatus: attempt.httpStatus,
          errorClassification: attempt.errorClassification,
          timedOut: attempt.timedOut,
          durationMs: attempt.durationMs,
          attempt: attempt.attempt
        };
      }),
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
    var controller = new AbortController();
    var timeoutMs = Number(config.timeoutMs || 8000);
    var startedAt = nowMs();
    var timeoutId;
    try {
      var timeoutPromise = new Promise(function (_resolve, reject) {
        timeoutId = global.setTimeout(function () {
          var error = createTimeoutError(timeoutMs);
          controller.abort(error);
          reject(error);
        }, timeoutMs);
      });
      var value = await Promise.race([
        operation({ signal: controller.signal, attempt: attempt }),
        timeoutPromise
      ]);
      var durationMs = nowMs() - startedAt;
      return {
        ok: true,
        value: value,
        status: "success",
        httpStatus: "",
        errorClassification: "none",
        timedOut: false,
        durationMs: durationMs,
        attempt: attempt,
        requestName: asText(config.requestName)
      };
    } catch (error) {
      var failedDurationMs = nowMs() - startedAt;
      var failedClassification = classifyError(error);
      return {
        ok: false,
        value: null,
        status: failedClassification === "timeout" ? "timeout" : "failed",
        httpStatus: "",
        errorClassification: failedClassification,
        timedOut: failedClassification === "timeout",
        durationMs: failedDurationMs,
        attempt: attempt,
        requestName: asText(config.requestName),
        error: error,
        errorMessage: error && error.message || "Request failed."
      };
    } finally {
      if (timeoutId) global.clearTimeout(timeoutId);
    }
  }

  async function runWithTimeout(operation, requestOptions) {
    if (typeof operation !== "function") {
      throw new Error("runWithTimeout requires an operation function.");
    }
    var config = {
      timeoutMs: Number(requestOptions && requestOptions.timeoutMs || 8000),
      critical: Boolean(requestOptions && requestOptions.critical === true),
      retry: requestOptions && requestOptions.retry !== undefined ? Boolean(requestOptions.retry) : undefined,
      logger: requestOptions && requestOptions.logger,
      requestName: requestOptions && requestOptions.requestName || "managed-operation"
    };
    var attempts = [];
    var result = await runOperationAttempt(operation, config, 1);
    attempts.push(result);
    var retryAllowed = config.retry === undefined ? !config.critical : config.retry;
    if (retryAllowed && shouldRetry(result, config.critical)) {
      result = await runOperationAttempt(operation, config, 2);
      attempts.push(result);
    }
    var finalResult = Object.assign({}, result, {
      attempts: attempts.map(function (attempt) {
        return {
          status: attempt.status,
          httpStatus: attempt.httpStatus,
          errorClassification: attempt.errorClassification,
          timedOut: attempt.timedOut,
          durationMs: attempt.durationMs,
          attempt: attempt.attempt
        };
      }),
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

  global.RequestManager = {
    classifyError: classifyError,
    fetchWithTimeout: fetchWithTimeout,
    runWithTimeout: runWithTimeout
  };
}(window));
