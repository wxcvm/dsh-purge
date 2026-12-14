/**
 * Resolve one engagement without materialising the whole workspace.
 *
 * RedteamStore#getEngagement reads only the requested directory and its
 * metadata. Test doubles and older injected stores may only implement
 * listEngagements(), so keep that shape as a compatibility fallback.
 */
export function engagementFor(store, id, options = {}) {
  if (!store || typeof id !== 'string' || !id) return undefined
  if (typeof store.getEngagement === 'function') return store.getEngagement(id, options) ?? undefined
  if (typeof store.listEngagements !== 'function') return undefined
  return store.listEngagements().find((item) => item && item.id === id)
}
