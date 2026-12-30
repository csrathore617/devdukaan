const SESSION_KEY = 'devdukaan.restaurant.session';
const DEFAULT_NATIVE_API = 'https://devdukaan.in';
const API_BASE_URL = import.meta.env.VITE_RESTAURANT_API_URL
  || (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.() ? DEFAULT_NATIVE_API : '');

export function readRestaurantSession() {
  try {
    const stored = window.sessionStorage.getItem(SESSION_KEY);
    if (!stored) return null;
    const session = JSON.parse(stored);
    return session?.token && session?.role ? session : null;
  } catch {
    return null;
  }
}

export function writeRestaurantSession(session) {
  window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearRestaurantSession() {
  window.sessionStorage.removeItem(SESSION_KEY);
}

export async function restaurantApiRequest(path, { token, ...options } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Restaurant API se connection nahi ho pa raha. Backend start karne ke liye `npm run dev:api` chalayein.', { cause: error });
  }

  if (response.status === 204) return null;

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(body?.message || body?.detail || 'Request complete nahi ho saki.');
    error.status = response.status;
    throw error;
  }
  return body;
}
