import { postJSON } from '../../shared/client-api.js'
export async function requestBooks(input, signal) {
  const response = await postJSON('books', input, signal)
  const result = await response.json()
  if (!response.ok || !result.ok) throw new Error(result.error ?? '请求失败')
  return result.value
}

// Context's snapshot reader has no cancellation parameter. Ignore disposed results;
// share an in-flight read with manual refresh and schedule only after it settles.
export function pollOverview(load, onValue, onError) {
  let stopped = false, pending, timer
  function refresh() {
    clearTimeout(timer)
    if (stopped) return
    if (pending) return pending
    pending = Promise.resolve().then(load)
      .then(value => { if (!stopped) onValue(value) }, error => { if (!stopped) onError(error) })
      .finally(() => {
        pending = undefined
        if (!stopped) timer = setTimeout(refresh, 30000)
      })
    return pending
  }
  return { refresh, dispose() { stopped = true; clearTimeout(timer) } }
}

export async function requestTeams(input,signal){
 const response=await postJSON('teams', input, signal)
 if(response.status===404)return null
 const body=await response.json();if(!response.ok||!body.ok)throw Error(body.error??'文学协作查询失败');return body.value
}
