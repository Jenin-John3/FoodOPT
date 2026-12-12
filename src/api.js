export async function request(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(method !== 'GET' && {
        headers: { 'Content-Type': 'application/json', 'X-FoodOPT-Request': '1' },
        body: JSON.stringify(body ?? {})
      })
    });
  } catch {
    throw new Error('Could not connect to FoodOPT. Please try again.');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    if (response.status === 401 && data?.error === 'Sign in to continue.' && path !== '/me') {
      window.dispatchEvent(new Event('foodopt-session-ended'));
    }
    const error = new Error(data?.error || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return data;
}
