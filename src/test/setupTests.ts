/**
 * Test environment bootstrap (jsdom + Node 25):
 * Ghi đè `globalThis.localStorage` & `window.localStorage` bằng in-memory Storage chuẩn Web Storage API
 * trước khi bất kỳ test nào chạm tới getter thử nghiệm của Node 25 -> 0 warning & 100% real localStorage!
 */
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

const memLocal = createMemoryStorage();
const memSession = createMemoryStorage();

Object.defineProperty(globalThis, 'localStorage', {
  value: memLocal,
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, 'sessionStorage', {
  value: memSession,
  configurable: true,
  writable: true,
});

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {
    value: memLocal,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, 'sessionStorage', {
    value: memSession,
    configurable: true,
    writable: true,
  });
}
