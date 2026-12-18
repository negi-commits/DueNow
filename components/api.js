// One small helper for talking to our own API from the browser.
//   const data = await api("/api/board");
//   await api("/api/settings", { method: "PUT", body: JSON.stringify({ ... }) });
export async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    // The sign-in cookie expired: go back to the login page.
    if (res.status === 401 && typeof window !== "undefined") window.location.href = "/login";
    throw new Error(data.detail || `Request failed (${res.status})`);
  }
  return data;
}

// 135 -> "2h 15m"
export function formatMinutes(total) {
  const m = Math.abs(Math.round(total));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}
