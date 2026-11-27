import { describe, it, expect, vi, beforeEach } from "vitest";

const { logFrontend } = vi.hoisted(() => ({
  logFrontend: vi.fn(),
}));

vi.mock("../../bindings/qbi/service.js", () => ({
  LogFrontend: logFrontend,
}));

import { forwardError, initErrorForwarding } from "../logging.js";

describe("error forwarding", () => {
  beforeEach(() => {
    logFrontend.mockReset();
    logFrontend.mockResolvedValue(undefined);
  });

  it("forwards window error events to the backend", async () => {
    initErrorForwarding();
    window.dispatchEvent(
      new ErrorEvent("error", {
        message: "boom",
        filename: "App.vue",
        lineno: 3,
      }),
    );
    await Promise.resolve();
    expect(logFrontend).toHaveBeenCalledWith("error", "boom", "App.vue:3");
  });

  it("forwards unhandled rejections", async () => {
    initErrorForwarding();
    const ev = new Event("unhandledrejection");
    ev.reason = new Error("rejected");
    window.dispatchEvent(ev);
    await Promise.resolve();
    expect(logFrontend).toHaveBeenCalledWith(
      "error",
      "rejected",
      expect.any(String),
    );
  });

  it("does nothing when the backend binding throws synchronously", () => {
    logFrontend.mockImplementation(() => {
      throw new Error("runtime unavailable");
    });
    expect(() => forwardError("error", "x", "")).not.toThrow();
  });

  it("survives a failing backend call", async () => {
    logFrontend.mockRejectedValue(new Error("no binding"));
    expect(() => forwardError("error", "x", "")).not.toThrow();
    await Promise.resolve();
  });

  it("stops forwarding after the session cap", async () => {
    vi.resetModules();
    const fresh = await import("../logging.js");
    for (let i = 0; i < 150; i++) fresh.forwardError("error", "x", "");
    expect(logFrontend).toHaveBeenCalledTimes(100);
  });
});
