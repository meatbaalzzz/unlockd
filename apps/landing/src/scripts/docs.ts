/** On wide screens the list of guides is a sidebar, so it stays open. */
const menu = document.querySelector<HTMLDetailsElement>("[data-menu]");
const wide = matchMedia("(min-width: 900px)");
const fit = () => { if (menu) menu.open = wide.matches; };
wide.addEventListener("change", fit);
fit();

const prose = document.querySelector<HTMLElement>("[data-prose]");
for (const pre of prose?.querySelectorAll<HTMLElement>("pre") ?? []) {
  const button = document.createElement("button");
  const { copy = "", copied = "" } = prose?.dataset ?? {};
  button.type = "button";
  button.className = "code__copy";
  button.textContent = copy;
  let back = 0;
  button.addEventListener("click", async () => {
    await navigator.clipboard.writeText(pre.innerText.trimEnd());
    button.textContent = copied;
    clearTimeout(back);
    back = window.setTimeout(() => { button.textContent = copy; }, 2000);
  });
  // Outside the block, so that long lines scroll under it.
  const frame = document.createElement("div");
  frame.className = "code";
  pre.replaceWith(frame);
  frame.append(pre, button);
}

/** Marks the part being read in the list of contents. */
const links = new Map([...document.querySelectorAll<HTMLAnchorElement>(".docs__contents a")].map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
const headings = [...links.keys()].flatMap((id) => document.getElementById(id) ?? []);
if (headings.length) {
  const mark = () => {
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    const now = atEnd ? headings.at(-1) : headings.findLast((h) => h.getBoundingClientRect().top < innerHeight * 0.3);
    for (const [id, link] of links) link.toggleAttribute("data-now", id === now?.id);
  };
  addEventListener("scroll", mark, { passive: true });
  mark();
}
