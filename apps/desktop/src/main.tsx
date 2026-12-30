import "@unlockd/ui/styles.css";
import "./styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Client, type Transport } from "./client/client";
import { tauri, tauriTransport } from "./client/tauri";
import { watchPointer } from "./pointer";
import type { Route } from "./routes";
import { Shell } from "./Shell";
import { App } from "./state/app";
import { AppProvider } from "./state/context";

async function connect(): Promise<{ transport: Transport; start?: Route }> {
  const native = tauri();
  if (native) return { transport: tauriTransport(native) };
  if (!import.meta.env.DEV) throw new Error("this page only works inside the app");
  const { mockFromUrl, startFromUrl } = await import("./client/mock");
  const mock = mockFromUrl(location.search);
  Object.assign(window, { mock });
  return { transport: mock, start: startFromUrl(location.search) };
}

const { transport, ...rest } = await connect();
watchPointer();
const app = new App(new Client(transport), localStorage);
createRoot(document.getElementById("root")!).render(
  <StrictMode><AppProvider value={app}><Shell {...rest} /></AppProvider></StrictMode>,
);
void app.start();
