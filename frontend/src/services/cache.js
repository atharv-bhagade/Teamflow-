// Lightweight in-memory request deduplication, short-TTL cache, and UI snapshots.
// Never persists to localStorage/sessionStorage or Service Worker caches.
// Polling, chat, tasks, and notifications use `dedupInFlight` ONLY (always fresh).
// UI snapshots avoid showing loading skeletons repeatedly when revisiting tabs,
// while fresh network fetches still run in the background.

const inFlight = new Map()
const ttlStore = new Map()
const uiSnapshots = new Map()

export function dedupInFlight(key, fetcher) {
  if (inFlight.has(key)) {
    return inFlight.get(key)
  }
  const promise = Promise.resolve()
    .then(fetcher)
    .finally(() => {
      inFlight.delete(key)
    })
  inFlight.set(key, promise)
  return promise
}

export function cachedGet(key, fetcher, { ttlMs = 30000, force = false } = {}) {
  if (!force) {
    const entry = ttlStore.get(key)
    if (entry && entry.expiresAt > Date.now()) {
      return Promise.resolve(entry.value)
    }
    if (entry) {
      ttlStore.delete(key)
    }
  }
  return dedupInFlight(key, async () => {
    const value = await fetcher()
    ttlStore.set(key, { value, expiresAt: Date.now() + ttlMs })
    return value
  })
}

export function getSnapshot(key) {
  return uiSnapshots.get(key)
}

export function setSnapshot(key, value) {
  uiSnapshots.set(key, value)
}

export function deleteSnapshot(...prefixes) {
  if (prefixes.length === 0) {
    uiSnapshots.clear()
    return
  }
  for (const key of uiSnapshots.keys()) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      uiSnapshots.delete(key)
    }
  }
}

export function invalidateCache(...prefixes) {
  if (prefixes.length === 0) {
    ttlStore.clear()
    return
  }
  for (const key of ttlStore.keys()) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      ttlStore.delete(key)
    }
  }
}

export function clearAllCache() {
  ttlStore.clear()
  inFlight.clear()
  uiSnapshots.clear()
}
