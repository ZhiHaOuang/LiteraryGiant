import {useState} from 'react'

// One foreground task per panel. The caller owns cancellation and any retry policy.
export function usePanelTask() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function work(task, failureHint = '') {
    setBusy(true)
    setError('')
    try { await task() }
    catch (error) { setError(error.message + failureHint) }
    finally { setBusy(false) }
  }
  return {busy, error, work, setBusy, setError}
}
