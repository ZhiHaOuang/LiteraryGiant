// Keep the URL relative to the active profile. Optional services can handle 404 before parsing.
export function postJSON(endpoint, input, signal) {
  return fetch(`api/lg/${endpoint}`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

// Use only when the host's {ok, value, error} envelope determines success.
export async function requestValue(endpoint, input, signal, fallback) {
  const response = await postJSON(endpoint, input, signal)
  const result = await response.json()
  if (!result.ok) throw new Error(fallback === undefined ? result.error : result.error ?? fallback)
  return result.value
}

// Only the author's confirm handler calls submit. All retries use the original preview.
export async function previewChange(request, endpoint, path, change) {
  const preview = await request(endpoint, {action: 'preview', path, change})
  const operation = crypto.randomUUID()
  return {
    ...preview, change,
    submit: () => request(endpoint, {action: 'apply', path, change, token: preview.token, operation}),
  }
}
