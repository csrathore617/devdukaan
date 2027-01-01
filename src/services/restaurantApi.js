const SESSION_KEY = 'devdukaan.restaurant.session';
const DEFAULT_NATIVE_API = 'https://devdukaan.in';
const API_BASE_URL = import.meta.env.VITE_RESTAURANT_API_URL
  || (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.() ? DEFAULT_NATIVE_API : '');

// A browser forgets the sign-in when it is closed. The app keeps it, because Android
// closes apps in the background and staff would have to sign in again each time.
const sessionStore = () => (window.Capacitor?.isNativePlatform?.() ? window.localStorage : window.sessionStorage);

export function readRestaurantSession() {
  try {
    const stored = sessionStore().getItem(SESSION_KEY);
    if (!stored) return null;
    const session = JSON.parse(stored);
    return session?.token && session?.role ? session : null;
  } catch {
    return null;
  }
}

export function writeRestaurantSession(session) {
  sessionStore().setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearRestaurantSession() {
  sessionStore().removeItem(SESSION_KEY);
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
    throw new Error('Could not reach the server. Check your internet connection and try again.', { cause: error });
  }

  if (response.status === 204) return null;

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(body?.message || body?.detail || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return body;
}
