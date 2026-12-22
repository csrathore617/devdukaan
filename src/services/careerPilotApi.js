const API_BASE_URL = import.meta.env.VITE_CAREERPILOT_API_URL || '';

export async function careerPilotRequest(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/careerpilot${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        ...(options.body && !(options.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error(
      'CareerPilot API se connection nahi ho pa raha. Backend start karne ke liye `npm run dev:api` chalayein.',
      { cause: error },
    );
  }

  if (response.status === 204) return null;

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const validationMessage = body?.errors
      ? Object.values(body.errors).flat().join(' ')
      : null;
    const error = new Error(body?.message || body?.detail || validationMessage || 'CareerPilot could not complete this request.');
    error.status = response.status;
    throw error;
  }

  return body;
}
