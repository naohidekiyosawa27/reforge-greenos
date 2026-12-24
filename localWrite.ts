// A browser-wide lock serializes read/check/write for tabs on the same origin.
export async function withLocalWrite<T>(key: string, write: () => T): Promise<T> {
  if (navigator.locks) return navigator.locks.request(key, write)
  return write()
}
