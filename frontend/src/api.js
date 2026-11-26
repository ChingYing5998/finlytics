// VITE_API_URL is set at build time to point at the Flask backend (/api in the Codespace, see
// .devcontainer/start.sh).
export const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:5000";

export async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    },

    ...options
  });

  const data = await response.json();

  if (!response.ok) {
    const error = new Error(data.error || "Request failed.");
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}
