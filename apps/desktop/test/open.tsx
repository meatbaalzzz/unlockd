import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";
import { Client } from "../src/client/client";
import { MockTransport, type MockOptions } from "../src/client/mock";
import { Shell } from "../src/Shell";
import { App, type Memory } from "../src/state/app";
import { AppProvider } from "../src/state/context";

/** The whole window over an invented daemon. */
export async function open(options: MockOptions = {}, memory: Memory | null = null) {
  const mock = new MockTransport({ lang: "en", ...options });
  const app = new App(new Client(mock), memory);
  const user = userEvent.setup();
  const view = render(<AppProvider value={app}><Shell /></AppProvider>);
  await act(() => app.start());
  const asked = (method: string) => mock.calls.filter((c) => c.method === method).map((c) => c.params);
  return { mock, app, user, asked, view };
}

export const button = (name: string | RegExp) => screen.findByRole("button", { name });
/** A game on the shelf. */
export const card = (name: string) => button(new RegExp(`^${name}`));

/** Opens a game from the shelf. `page` looks only inside the page, without the rail. */
export async function openGame(name: string, options?: MockOptions) {
  const opened = await open(options);
  await opened.user.click(await card(name));
  await screen.findByRole("heading", { level: 1, name });
  const main = screen.getByRole("main");
  await waitFor(() => expect(within(main).queryByRole("status", { name: /Fetching/ })).toBeNull());
  return { ...opened, main, page: within(main) };
}

/** The badges on the wall, once the set is there. */
export const badges = async () => within(await screen.findByRole("listbox", { name: "Achievements" })).getAllByRole("option");
