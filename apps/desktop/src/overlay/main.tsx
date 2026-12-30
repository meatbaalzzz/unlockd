import "@unlockd/ui/styles.css";
import "./overlay.css";
import { createRoot } from "react-dom/client";
import { fonts } from "./fonts";
import { tauriHost } from "./host";
import { Overlay } from "./Overlay";

const host = tauriHost();
if (!host) throw new Error("this page only works inside the overlay");

await fonts();
createRoot(document.getElementById("root")!).render(<Overlay host={host} />);
