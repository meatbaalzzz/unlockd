import "@unlockd/ui/styles.css";
import "./styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Client, type Transport } from "./client/client";
import { tauri, tauriTransport } from "./client/tauri";
import { Shell } from "./Shell";
import { App } from "./state/app";
import { AppProvider } from "./state/context";

async function transport(): Promise<Transport> {
  const native = tauri();
  if (native) return tauriTransport(native);
  if (!import.meta.env.DEV) throw new Error("this page only works inside the app");
  const { mockFromUrl } = await import("./client/mock");
  const mock = mockFromUrl(location.search);
  Object.assign(window, { mock });
  return mock;
}

const app = new App(new Client(await transport()), localStorage);
createRoot(document.getElementById("root")!).render(
  <StrictMode><AppProvider value={app}><Shell /></AppProvider></StrictMode>,
);
void app.start();
