/**
 * 0.3.0-alpha.1 moved SessionStore out of @deepseek-ai/dsh-session into
 * @deepseek-ai/dsh-session-store. Tests load the host packages through a
 * resolver, so return one namespace that works on both layouts.
 */
export async function loadSession(load) {
  let base;
  try {
    base = await load('@deepseek-ai/dsh-session');
  } catch {
    base = {};
  }
  try {
    const store = await load('@deepseek-ai/dsh-session-store');
    const storeDefault = store?.default ?? store?.SessionStore;
    if (storeDefault) return { ...base, default: storeDefault, SessionStore: storeDefault };
  } catch {
    /* 0.2.x: keep the session package's own default */
  }
  return base;
}
