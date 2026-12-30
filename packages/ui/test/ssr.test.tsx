import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as ui from "../src/index";

const toast: ui.Toast = {
  kind: "achievement", title: "Half a heart is plenty", description: "Won it.", points: 10, badge_url: null, game: null,
};

// This file runs in plain Node: any window access at import or render fails it.
describe("server rendering", () => {
  it("has no DOM here", () => expect(typeof window).toBe("undefined"));

  it.each(ui.TOAST_THEMES)("%s renders its resting pose with an accessible name", (theme) => {
    for (const kind of ["achievement", "mastery", "connected"] as const) {
      const html = renderToString(<ui.UnlockToast theme={theme} toast={{ ...toast, kind }} />);
      expect(html).toContain('role="img"');
      expect(html).toContain("Half a heart is plenty");
      expect(html).not.toContain("visibility:hidden");
    }
  });

  it("starts hidden when it is about to play", () => {
    expect(renderToString(<ui.UnlockToast theme="dmg" toast={toast} play />)).toContain("visibility:hidden");
  });

  it("keeps opacity inside its range", () => {
    const at = (opacity: number) => renderToString(<ui.UnlockToast theme="dmg" toast={toast} opacity={opacity} />);
    expect(at(0)).toContain("--ut-opacity:0.3");
    expect(at(7)).toContain("--ut-opacity:1");
    expect(at(Number.NaN)).toContain("--ut-opacity:0.92");
  });

  it("escapes text that looks like markup", () => {
    for (const theme of ui.TOAST_THEMES) {
      const html = renderToString(<ui.UnlockToast theme={theme} toast={{ ...toast, title: "<img src=x>" }} />);
      expect(html).not.toContain("<img src=x>");
    }
  });

  it("renders everything else", () => {
    const html = renderToString(
      <>
        <ui.ToastStage position="top-right" theme="unlockd" />
        <ui.Badge id="warp" /> <ui.Badge src="/a.png" locked /> <ui.BadgeUnlock id="warp" play />
        <ui.Led state="live" /> <ui.Wordmark /> <ui.LogoMark /> <ui.GameScene />
        <ui.Dialog open={false} onClose={() => {}} title="T">x</ui.Dialog>
        <ui.TextField label="Name" error="Bad" />
        <ui.Slider label="S" min={0} max={1} value={0.5} onValueChange={() => {}} />
        <ui.Progress label="P" value={3} max={0} />
        {ui.TIERS.map((tier) => <ui.RarityBadge key={tier} tier={tier} id="warp" play />)}
        <ui.CompletedFrame><i /></ui.CompletedFrame>
        <ui.Tabs label="T" tabs={[{ value: "a", label: "A" }]} value="a" onValueChange={() => {}}>x</ui.Tabs>
        <ui.Tooltip label="L"><button type="button">B</button></ui.Tooltip>
        <ui.Reveal name="ssr"><i /></ui.Reveal> <ui.CountUp value={3} from={0} />
        <ui.CompletionCelebration art={<i />} title="Done" onDone={() => {}} />
      </>,
    );
    expect(html).toContain("u-wordmark");
  });
});
