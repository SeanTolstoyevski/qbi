/*
 * Tests for api.js - the friendly-error choke point over the Wails v3
 * generated bindings (frontend/bindings/qbi/service.js) and @wailsio/runtime.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const { serviceMocks, eventsOn } = vi.hoisted(() => ({
  serviceMocks: {
    ListPods: vi.fn(),
    ListNamespaces: vi.fn(),
    ListNodes: vi.fn(),
    GetPod: vi.fn(),
    GetPodMetrics: vi.fn(),
    ListSecrets: vi.fn(),
    AcknowledgeWelcome: vi.fn(),
  },
  eventsOn: vi.fn(),
}));

vi.mock("../../bindings/qbi/service.js", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    ...serviceMocks,
  };
});

vi.mock("@wailsio/runtime", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    Events: {
      ...actual.Events,
      On: eventsOn,
    },
    Browser: {
      ...actual.Browser,
      OpenURL: vi.fn().mockResolvedValue(undefined),
    },
  };
});

import { api, onEvent } from "../api.js";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("api - friendly error mapping", () => {
  it("maps Forbidden to a permission message", async () => {
    serviceMocks.ListPods.mockRejectedValue(new Error("pods is forbidden"));
    await expect(api.listPods("default")).rejects.toThrow(
      "You don't have permission to access this resource.",
    );
  });

  it("maps context deadline exceeded to a timeout message", async () => {
    serviceMocks.ListNamespaces.mockRejectedValue(
      new Error("context deadline exceeded"),
    );
    await expect(api.listNamespaces()).rejects.toThrow(
      "The request timed out.",
    );
  });

  it("maps connection refused to a connectivity message", async () => {
    serviceMocks.ListNodes.mockRejectedValue(
      new Error("dial tcp: connection refused"),
    );
    await expect(api.listNodes()).rejects.toThrow("Cannot reach the cluster.");
  });

  it("maps not found to a deleted-resource message", async () => {
    serviceMocks.GetPod.mockRejectedValue(new Error('pods "x" not found'));
    await expect(api.getPod("default", "x")).rejects.toThrow(
      "The resource was not found.",
    );
  });

  it("maps metrics-server 'not available yet' to an unavailable-metrics message", async () => {
    serviceMocks.GetPodMetrics.mockRejectedValue(
      new Error("metrics not available yet"),
    );
    await expect(api.getPodMetrics("default", "x")).rejects.toThrow(
      "Live usage metrics are unavailable",
    );
  });

  it("passes through unrecognized errors verbatim", async () => {
    serviceMocks.ListSecrets.mockRejectedValue(
      new Error("boom: something unexpected"),
    );
    await expect(api.listSecrets("default")).rejects.toThrow(
      "boom: something unexpected",
    );
  });

  it("resolved values pass through unwrapped", async () => {
    serviceMocks.ListPods.mockResolvedValue([{ name: "p1" }]);
    await expect(api.listPods("default")).resolves.toEqual([{ name: "p1" }]);
  });

  it("acknowledgeWelcome calls the bound AcknowledgeWelcome method", async () => {
    serviceMocks.AcknowledgeWelcome.mockResolvedValue(undefined);
    await api.acknowledgeWelcome();
    expect(serviceMocks.AcknowledgeWelcome).toHaveBeenCalledTimes(1);
  });

  it("onEvent subscribes via Wails v3 Events.On, unwraps ev.data, and unsubscribes", () => {
    const unsub = vi.fn();
    let registered;
    eventsOn.mockImplementation((_name, cb) => {
      registered = cb;
      return unsub;
    });

    const handler = vi.fn();
    const off = onEvent("log:x", handler);
    expect(eventsOn).toHaveBeenCalledWith("log:x", expect.any(Function));

    registered({ name: "log:x", data: "hello line" });
    expect(handler).toHaveBeenCalledWith("hello line");

    off();
    expect(unsub).toHaveBeenCalledTimes(1);
  });
});
