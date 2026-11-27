export function createPaperCache({ maxEntries, maxBytes, now = Date.now }) {
  const entries = new Map();
  let bytes = 0;
  const remove = (key, entry) => {
    if (entries.get(key) !== entry) return;
    entries.delete(key);
    bytes -= entry.bytes;
  };
  const trim = () => {
    while (entries.size > maxEntries || bytes > maxBytes) {
      const [key, entry] = entries.entries().next().value;
      remove(key, entry);
    }
  };
  return {
    get(key, ttl, load) {
      const hit = entries.get(key);
      if (hit && hit.expires > now()) {
        entries.delete(key);
        entries.set(key, hit);
        return hit.promise;
      }
      if (hit) remove(key, hit);
      const entry = { bytes: 0, expires: Infinity };
      entry.promise = Promise.resolve().then(load).then(value => {
        if (entries.get(key) !== entry) return value;
        const size = JSON.stringify(value).length * 2;
        if (size > maxBytes) remove(key, entry);
        else {
          entry.expires = now() + ttl;
          entry.bytes = size;
          bytes += size;
          trim();
        }
        return value;
      }).catch(error => {
        remove(key, entry);
        throw error;
      });
      entries.set(key, entry);
      trim();
      return entry.promise;
    },
    clear() {
      entries.clear();
      bytes = 0;
    },
  };
}

export const paperCacheTtl = Object.freeze({
  '/paper/abstract': 5 * 60_000,
  '/paper/text': 10 * 60_000,
  '/paper/translation': 10 * 60_000,
  '/paper/figures': 10 * 60_000,
  '/paper/figure': 15 * 60_000,
});
