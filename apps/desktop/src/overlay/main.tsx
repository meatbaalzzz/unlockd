import "@unlockd/ui/styles.css";
import "./overlay.css";
import { createRoot } from "react-dom/client";
import { tauriHost } from "./host";
import { Overlay } from "./Overlay";

const host = tauriHost();
if (!host) throw new Error("this page only works inside the overlay");

// Toasts are measured before they are shown, so the letters have to be here first.
const fonts = ["400 16px 'Archivo Variable'", "400 16px 'Departure Mono'"];
await Promise.allSettled(fonts.map((font) => document.fonts.load(font)));
createRoot(document.getElementById("root")!).render(<Overlay host={host} />);
