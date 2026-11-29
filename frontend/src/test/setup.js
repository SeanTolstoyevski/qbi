/*
 * Global test setup — runs once before every test file.
 *
 * Responsibilities:
 *   1. Provide an in-memory localStorage shim when running under Node 25+
 *      without --localstorage-file.
 *   2. Reset localStorage and Vitest mocks between tests so suites never
 *      bleed into each other.
 *   3. Suppress noisy Vue Test Utils extraneous-prop warnings.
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
