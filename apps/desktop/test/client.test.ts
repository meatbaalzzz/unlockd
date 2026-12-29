import { describe, expect, it, vi } from "vitest";
import { ApiError, Client, type Transport } from "../src/client/client";
import { tauriTransport, type TauriGlobal } from "../src/client/tauri";
import { LINKS, portRequest } from "../src/links";

const transport = (call: Transport["call"]) => ({ call }) as Transport;

describe("Client", () => {
  it("sends an empty object when a method takes nothing", async () => {
    const call = vi.fn(async () => []);
    await new Client(transport(call)).call("library.list");
    expect(call).toHaveBeenCalledWith("library.list", {});
  });

  it.each([
    [{ code: "auth_failed", message: "no" }, "auth_failed", "no"],
    [new Error("boom"), "io", "boom"],
    ["rpc not allowed", "io", "rpc not allowed"],
    [null, "io", "null"],
  ])("rejects with an ApiError for %o", async (thrown, code, message) => {
    const failed = new Client(transport(() => Promise.reject(thrown))).call("settings.get");
    await expect(failed).rejects.toBeInstanceOf(ApiError);
    await expect(failed).rejects.toMatchObject({ code, message });
  });
});

describe("tauriTransport", () => {
  function fake() {
    const order: string[] = [];
    const handlers = new Map<string, (event: { payload: unknown }) => void>();
    const invoke = vi.fn(async (command: string) => {
      order.push(command);
      return { state: "up" };
    });
    const native = {
      core: { invoke },
      event: {
        listen: async (name: string, handler: (event: { payload: unknown }) => void) => {
          order.push(`listen ${name}`);
          handlers.set(name, handler);
          return () => {};
        },
      },
    } as unknown as TauriGlobal;
    return { order, handlers, invoke, transport: tauriTransport(native) };
  }

  it("listens before it connects, so that nothing is lost", async () => {
    const { order, handlers, transport } = fake();
    const listener = { connection: vi.fn(), event: vi.fn() };
    expect(await transport.connect(listener)).toEqual({ state: "up" });
    expect(order).toEqual(["listen daemon", "listen connection", "connect"]);
    handlers.get("daemon")!({ payload: { event: "server.changed", data: "offline" } });
    handlers.get("connection")!({ payload: { state: "stopped" } });
    expect(listener.event).toHaveBeenCalledWith({ event: "server.changed", data: "offline" });
    expect(listener.connection).toHaveBeenCalledWith({ state: "stopped" });
  });

  it("maps to the commands of the native side", async () => {
    const { invoke, transport } = fake();
    await transport.call("library.remove", { id: "a" });
    await transport.pick("folder", "Choose");
    await transport.openLink(LINKS.ra);
    await transport.copy("text");
    await transport.retry();
    expect(invoke.mock.calls).toEqual([
      ["rpc", { method: "library.remove", params: { id: "a" } }],
      ["pick", { kind: "folder", title: "Choose" }],
      ["open_link", { url: "https://retroachievements.org" }],
      ["copy_text", { text: "text" }],
      ["retry"],
    ]);
  });
});

describe("links", () => {
  it("lead only to the project and RetroAchievements", () => {
    const urls = Object.values(LINKS).map((link) => (typeof link === "string" ? link : link("../evil?a#b" as never)));
    for (const url of urls) {
      expect(["https://github.com", "https://retroachievements.org"]).toContain(new URL(url).origin);
      if (url.startsWith("https://github.com")) expect(new URL(url).pathname).toMatch(/^\/meatbaalzzz\/unlockd(\/|$)/);
    }
  });

  it("ask a port politely, naming the project and the contract", () => {
    const text = portRequest({ name: "Hollow Harbor", project: "hollow-harbor-decomp" });
    expect(text).toContain("hollow-harbor-decomp");
    expect(text).toContain("docs/CONTRACT.md");
    expect(portRequest({ name: "Quarry Quest", project: null })).toContain("Quarry Quest");
  });
});
