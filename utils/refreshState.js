export function createRefreshState() {
  let lastAttempt = null;
  let lastResult = null;

  return {
    getLastAttempt() {
      return lastAttempt;
    },
    getLastResult() {
      return lastResult;
    },
    recordAttempt(attempt) {
      lastAttempt = attempt || { attemptedAt: new Date().toISOString() };
      return lastAttempt;
    },
    recordResult(result) {
      lastResult = result || null;
      return lastResult;
    }
  };
}
