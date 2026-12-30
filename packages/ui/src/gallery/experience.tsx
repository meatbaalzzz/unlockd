import { useRef, useState } from "react";
import {
  BADGES, Badge, Button, CompletedFrame, CompletionCelebration, CountUp, Dialog, GameScene, Icon, IconButton, Progress,
  RarityBadge, Reveal, SegmentedControl, Swap, Tabs, TierLabel, TIERS, toDataUri, Tooltip, type Lang, type Side, type Tier,
} from "../index";

const SHARE: Record<Tier, number> = { common: 71.4, uncommon: 32.8, rare: 12.4, epic: 3.1, legendary: 0.42 };
const SIZES = [40, 64, 96, 160];
const art = (i: number) => BADGES[i % BADGES.length]!;

export function Rarity({ lang }: { lang: Lang }) {
  const [round, setRound] = useState(0);
  return (
    <section id="rarity">
      <div className="g-head">
        <h2>Rarity</h2>
        <Button size="sm" onClick={() => setRound(round + 1)}>Unlock one of each</Button>
      </div>
      <div className="g-pair">
        {(["graphite", "bone"] as const).map((appearance) => (
          <div key={appearance} data-appearance={appearance} className="g-panel g-tiers">
            {TIERS.map((tier, i) => (
              <div key={tier} className="g-tier">
                <TierLabel tier={tier} lang={lang} rarity={SHARE[tier]} />
                <div className="g-row g-row--badges">
                  {SIZES.map((size) => <RarityBadge key={size} tier={tier} size={size} art={art(i * 3 + 2)} />)}
                </div>
                <div className="g-row g-row--badges">
                  {SIZES.slice(0, 3).map((size) => <RarityBadge key={size} tier={tier} size={size} art={art(i * 3 + 2)} locked />)}
                  {round > 0 ? <RarityBadge key={`play${round}`} tier={tier} size={96} art={art(i * 3 + 2)} play /> : null}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <Wall />
    </section>
  );
}

/** What a real set looks like: mostly common, a few worth a second look, 200 on screen. */
function Wall() {
  const tiers: Tier[] = ["common", "uncommon", "common", "rare", "uncommon", "common", "epic", "uncommon", "rare", "common", "common", "legendary", "uncommon"];
  return (
    <div className="g-wall" id="wall">
      {Array.from({ length: 200 }, (_, i) => (
        <RarityBadge key={i} tier={tiers[(i * 7) % 13]!} art={art(i * 5)} locked={(i * 11) % 5 < 2} className="u-press" />
      ))}
    </div>
  );
}

export function Completion({ lang }: { lang: Lang }) {
  const [playing, setPlaying] = useState<"box" | "viewport" | null>(null);
  const [sound, setSound] = useState(false);
  const cover = <GameScene scene="dusk" />;
  const celebration = (viewport: boolean) => (
    <CompletionCelebration
      art={cover}
      title={lang === "es" ? "Set completado" : "Set completed"}
      detail="Quarry Runner"
      count={96}
      badges={BADGES.map((badge) => toDataUri(badge))}
      sound={sound}
      viewport={viewport}
      onDone={() => setPlaying(null)}
    />
  );
  return (
    <section id="completion">
      <div className="g-head">
        <h2>Completed set</h2>
        <Button id="celebrate" size="sm" onClick={() => setPlaying("box")}>Celebrate in the hero</Button>
        <Button id="celebrate-all" size="sm" onClick={() => setPlaying("viewport")}>In the whole window</Button>
        <Button size="sm" variant="quiet" aria-pressed={sound} onClick={() => setSound(!sound)}>{sound ? "Sound on" : "Sound off"}</Button>
      </div>
      <div className="g-hero">
        <GameScene scene="noon" />
        {playing === "box" ? celebration(false) : null}
      </div>
      {playing === "viewport" ? celebration(true) : null}
      <div className="g-pair">
        {(["graphite", "bone"] as const).map((appearance) => (
          <div key={appearance} data-appearance={appearance} className="g-panel g-covers">
            {[120, 160].map((width) => (
              <CompletedFrame key={width} className="g-poster" style={{ inlineSize: width }}>{cover}</CompletedFrame>
            ))}
            <CompletedFrame complete={false} className="g-poster" style={{ inlineSize: 120 }}>{cover}</CompletedFrame>
          </div>
        ))}
      </div>
    </section>
  );
}

type Tab = "unlocks" | "comments" | "about";

export function Motion() {
  const [side, setSide] = useState<Side | "none">("none");
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState<Tab>("unlocks");
  const [points, setPoints] = useState(1240);
  const [run, setRun] = useState(0);
  const [walk, setWalk] = useState<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const badge = art(walk ?? 0);
  return (
    <section id="motion">
      <h2>Gestures</h2>
      <div className="g-pair">
        <div className="g-panel">
          <div className="g-row">
            <SegmentedControl label="From" size="sm" value={side} onValueChange={setSide} options={(["none", "left", "right", "bottom"] as const).map((v) => ({ value: v, label: v === "none" ? "fade" : v }))} />
            <Button size="sm" onClick={() => setPage(page + 1)}>Swap</Button>
          </div>
          <Swap id={page} from={side === "none" ? null : side}>
            <div className="g-row"><Badge art={art(page)} size={64} /><strong>{art(page).en.title}</strong></div>
          </Swap>
          <Tabs
            label="Achievement"
            value={tab}
            onValueChange={setTab}
            tabs={[{ value: "unlocks", label: "Recent unlocks", count: 12 }, { value: "comments", label: "Comments", count: 48 }, { value: "about", label: "About" }]}
          >
            <p className="g-note">Content of “{tab}”. Arrow keys walk the tabs.</p>
          </Tabs>
        </div>
        <div className="g-panel">
          <div className="g-row">
            <CountUp value={points} from={0} className="g-points" format={(n) => n.toLocaleString("en")} />
            <Button size="sm" onClick={() => setPoints(points + 325)}>Add points</Button>
          </div>
          <Progress label="Points" value={points % 1000} max={1000} grow />
          <div className="g-row">
            <Tooltip label="Opens on hover, and on focus from the keyboard." side="bottom"><Button size="sm">Tooltip</Button></Tooltip>
            {(["top", "right", "bottom", "left"] as const).map((at) => <IconButton key={at} label={`Fold, ${at}`} side={at} icon={<Icon name="rail" />} />)}
            <Button size="sm" onClick={() => setRun(run + 1)}>Reveal a grid</Button>
          </div>
          <div ref={grid}>
            <Reveal key={run} name={`gallery-${run}`} className="g-row g-row--badges">
              {BADGES.slice(0, 8).map((b, i) => (
                <button key={b.id} type="button" className="g-plain u-press" aria-label={b.en.title} onClick={() => setWalk(i)}>
                  <RarityBadge art={b} tier={TIERS[i % 5]!} size={48} />
                </button>
              ))}
            </Reveal>
          </div>
        </div>
      </div>
      <Dialog
        open={walk !== null}
        onClose={() => setWalk(null)}
        title={badge.en.title}
        origin={() => (walk === null ? null : grid.current?.querySelectorAll(".u-rarity")[walk])}
        footer={<Button onClick={() => setWalk(((walk ?? 0) + 1) % 8)}>Next</Button>}
      >
        <div className="g-dialog">
          <RarityBadge data-travel="" art={badge} tier={TIERS[(walk ?? 0) % 5]!} size={128} />
          <div><TierLabel tier={TIERS[(walk ?? 0) % 5]!} rarity={3.1} /><p>{badge.en.description}</p></div>
        </div>
      </Dialog>
    </section>
  );
}
