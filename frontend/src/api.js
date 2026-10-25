// VITE_API_URL is set at build time (e.g. in Vercel's project
// settings) to point at the deployed Flask backend - falls back to
// the local dev server so nothing changes for local development.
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
