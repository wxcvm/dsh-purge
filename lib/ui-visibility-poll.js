/**
 * Visibility-aware polling for browser panels.
 *
 * Hidden windows keep their state but stop issuing background requests.
 * Returning to the foreground triggers one immediate refresh and resumes the
 * original cadence. Environments without a document fall back to plain timers.
 */
export function createVisibilityPoll(fn, intervalMs, options = {}) {
  const win = options.window ?? (typeof window !== "undefined" ? window : null)
  const doc = options.document ?? (typeof document !== "undefined" ? document : null)
  const every = Number.isFinite(Number(intervalMs)) && Number(intervalMs) > 0 ? Number(intervalMs) : 1000
  if (!win || typeof win.setInterval !== "function" || typeof fn !== "function") return () => {}
  let timer = 0
  let stopped = false
  const hidden = () => Boolean(doc && doc.visibilityState === "hidden")
  const tick = () => {
    if (stopped || hidden()) return
    return fn()
  }
  const clear = () => {
    if (!timer) return
    win.clearInterval(timer)
    timer = 0
  }
  const start = () => {
    if (stopped || timer || hidden()) return
    timer = win.setInterval(tick, every)
  }
  const onVisibility = () => {
    if (stopped) return
    if (hidden()) clear()
    else if (!timer) {
      start()
      tick()
    }
  }
  start()
  if (doc && typeof doc.addEventListener === "function") doc.addEventListener("visibilitychange", onVisibility)
  return () => {
    stopped = true
    clear()
    if (doc && typeof doc.removeEventListener === "function") doc.removeEventListener("visibilitychange", onVisibility)
  }
}
