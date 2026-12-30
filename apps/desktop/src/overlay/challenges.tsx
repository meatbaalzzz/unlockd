import "@unlockd/ui/styles.css";
import "./overlay.css";
import { createRoot } from "react-dom/client";
import { ChallengeLayer } from "./ChallengeLayer";
import { fonts } from "./fonts";
import { tauriChallengesHost } from "./host";

const host = tauriChallengesHost();
if (!host) throw new Error("this page only works inside the overlay");

await fonts();
createRoot(document.getElementById("root")!).render(<ChallengeLayer host={host} />);
