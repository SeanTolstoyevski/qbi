/*
 * Global test setup — runs once before every test file.
 *
 * Responsibilities:
 *   1. Stub the Wails runtime globals (window.go, window.runtime) that the
 *      real app receives from the Wails shell. Without these stubs, any import
 *      of api.js would throw at module load time.
 *   2. Reset per-test mocks automatically so tests never bleed into each other.
 *   3. Provide a small helper (mockApi) that individual tests can import to
 *      override specific api calls without re-stubbing everything.
 */

import { vi, beforeEach, afterEach } from "vitest";
import { config } from "@vue/test-utils";

// Node 25+ defines a global localStorage getter that returns an unusable stub
// when --localstorage-file is omitted, shadowing happy-dom's Storage. Install
// a simple in-memory Storage shim so tests work consistently across Node versions.
if (typeof globalThis.localStorage?.clear !== "function") {
  const store = new Map();
  const memoryStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key) {
      const k = String(key);
      return store.has(k) ? store.get(k) : null;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key) {
      store.delete(String(key));
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: memoryStorage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, "localStorage", {
    value: memoryStorage,
    configurable: true,
    writable: true,
  });
}

const serviceProxy = new Proxy(
  {},
  {
    get(_, method) {
      return vi.fn().mockResolvedValue(undefined);
    },
  },
);

Object.assign(window, {
  go: { main: { Service: serviceProxy } },
  runtime: {
    EventsOn: vi.fn(),
    EventsOnMultiple: vi.fn(),
    EventsOff: vi.fn(),
    EventsEmit: vi.fn(),
  },
});

beforeEach(() => {
  localStorage.clear();
});

config.global.config.warnHandler = (msg) => {
  if (msg.includes("Extraneous non-props")) return;
  console.warn(msg);
};

afterEach(() => {
  vi.restoreAllMocks();
});
