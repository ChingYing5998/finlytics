// VITE_API_URL is set at build time to point at the Flask backend (/api in the Codespace, see
// .devcontainer/start.sh).
export const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:5000";

const SERVER_BUSY_MESSAGE =
  "The server is not responding right now. Please wait a moment and refresh the page.";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The reply is read as text first, so an empty or non-JSON reply (the server restarting, still
// loading the model, or the Codespace link dropping for a moment) shows a clear message instead
// of the browser's "Unexpected end of JSON input".
async function sendOnce(path, options) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    },

    ...options
  });

  const text = await response.text();
  let data;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (data === null) {
    const error = new Error(SERVER_BUSY_MESSAGE);
    error.status = response.status;
    error.data = {};
    error.serverUnavailable = true;
    throw error;
  }

  if (!response.ok) {
    const error = new Error(data.error || "Request failed.");
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  // Only loading data is tried again; saving is never sent twice
  const attempts = method === "GET" ? 3 : 1;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await sendOnce(path, options);
    } catch (err) {
      // fetch() itself fails when the server cannot be reached at all
      const unreachable = err instanceof TypeError;
      const retryable = unreachable || err.serverUnavailable;

      if (!retryable || attempt >= attempts) {
        if (unreachable) {
          const error = new Error(SERVER_BUSY_MESSAGE);
          error.serverUnavailable = true;
          error.data = {};
          throw error;
        }

        throw err;
      }

      await wait(1500 * attempt);
    }
  }
}
