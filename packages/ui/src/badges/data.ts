import type { PixelArt } from "./pixels";

export interface BadgeText {
  readonly title: string;
  readonly description: string;
}

export interface BadgeData extends PixelArt {
  readonly id: BadgeId;
  readonly points: number;
  readonly en: BadgeText;
  readonly es: BadgeText;
}

/** Every badge draws from this one box of paints, so a wall of them looks like one set. */
const PAINT = {
  k: "#17131f", // ink
  "1": "#2b2d42",
  "2": "#4b5170",
  "3": "#8088a6",
  "4": "#c3c9d9",
  "5": "#f8f4e6", // paper white
  b: "#3b2027",
  n: "#7a4334",
  t: "#b97748",
  s: "#ebc28a", // sand
  r: "#8e1f3a",
  R: "#dc3b3f",
  o: "#ff6b3d", // signal
  y: "#ffb63d",
  Y: "#ffe58a",
  g: "#17504a",
  G: "#2e9a5c",
  l: "#93d65c",
  d: "#1d2a5e",
  B: "#2f62c9",
  c: "#53b8ea",
  w: "#c2f0f2",
  m: "#f291a5",
} as const;

type Paint = keyof typeof PAINT;

/** Rows are written with paint keys. "." and "," are the two background tones. */
function badge(
  id: BadgeId,
  points: number,
  ground: readonly [Paint, Paint?],
  en: readonly [string, string],
  es: readonly [string, string],
  drawing: string,
): BadgeData {
  const rows = drawing.trim().split(/\s+/);
  const palette: Record<string, string> = {};
  for (const key of new Set(rows.join(""))) {
    if (key === ".") palette[key] = PAINT[ground[0]];
    else if (key === ",") palette[key] = PAINT[ground[1] ?? ground[0]];
    else if (key in PAINT) palette[key] = PAINT[key as Paint];
  }
  return {
    id,
    points,
    rows,
    palette,
    en: { title: en[0], description: en[1] },
    es: { title: es[0], description: es[1] },
  };
}

// Light always comes from the top left.

export const cartridge = /* @__PURE__ */ badge(
  "cartridge", 5, ["G", "g"],
  ["Blow on it", "Fixed a game with nothing but lung power."],
  ["Sopla y reza", "Arregla un juego solo con los pulmones."],
  `
  ................
  ..kkkkkkkkkkkk..
  .k554444444443k.
  .k544444444433k.
  .k54kkkkkkkk33k.
  .k54kyyyyyyk33k.
  .k54kyy55yok33k.
  .k54ky5555ok33k.
  .k54kyo55ook33k.
  .k54kRRRRRRk33k.
  .k54kkkkkkkk32k.
  .k433333333322k.
  ,kkk22222222kkk,
  ,,,kytytytytk,,,
  ,,,kytytytytk,,,
  ,,,kkkkkkkkkk,,,
  `,
);

export const saveBattery = /* @__PURE__ */ badge(
  "save-battery", 10, ["G", "g"],
  ["Still holding a charge", "Opened a save file older than your driving licence."],
  ["La pila aguanta", "Abre una partida guardada más vieja que tu carné."],
  `
  .....,....,...l.
  .l...,....,...,.
  .,..kkkkkkkk..,.
  .,.k55554444k.,.
  ...k54444443k...
  ..k5444224443k..
  llk5444224443k,,
  ..k5422222243k..
  ..k5422222243k..
  ,,k5444224433kll
  ..k4444224433k..
  ...k44444433k...
  .,.k33333333k.,.
  .,..kkkkkkkk..,.
  .,...,....,...l.
  .l...,....,.....
  `,
);

export const bossDoor = /* @__PURE__ */ badge(
  "boss-door", 25, ["1"],
  ["Suspiciously generous room", "Found full health, ammo and a save point. Read the room."],
  ["Sala sospechosamente generosa", "Vida, munición y un punto de guardado. Mala señal."],
  `
  ....kkkkkkkk....
  ..kk44333322kk..
  .k4kkkkkkkkkk2k.
  .k4kRRRkkrRrk2k.
  k4kRRRRkkRRRrk2k
  k4kRYYRkkRYYrk2k
  k4kRRYYkkYYRrk2k
  k4kRRRRkkRRRrk2k
  k4kRRkkkkkkRrk2k
  k4kRRkYyyokRrk2k
  k4kRRkykkokRrk2k
  k4kRRkyykokRrk2k
  k4kRRkkkkkkRrk2k
  k4kRrRrkkrRrrk2k
  k4krrrrkkrrrrk2k
  4433333333333322
  `,
);

export const lastHeart = /* @__PURE__ */ badge(
  "last-heart", 10, ["d", "k"],
  ["Half a heart is plenty", "Won a fight you had already apologised for losing."],
  ["Medio corazón basta", "Gana un combate que ya dabas por perdido."],
  `
  ................
  ..kkkk....kkkk..
  .kmmRRk..k2222k.
  km55mRRkk222222k
  km5mRRRRk222221k
  kmmRRRRk2222221k
  kRRRRRRRk222221k
  kRRRRRRk2222211k
  kRRRRRRRk222211k
  .kRRRRRRk22211k.
  ..kRRRRk22211k..
  ...kRRRrk111k...
  ....krrk111k....
  .....krrk1k.....
  ......kkkk......
  .......,,.......
  `,
);

export const splitClock = /* @__PURE__ */ badge(
  "split-clock", 25, ["B", "d"],
  ["Sum of best", "Beat your own split by a single frame."],
  ["La suma de los mejores", "Mejora tu propio parcial por un solo frame."],
  `
  ......kkkk......
  ......kYyk......
  .......kk...kk..
  .....kkkkkkkRRk.
  ...kkYyyyookrrk.
  ..kYy5555554okk.
  ..ky555k55554ok.
  .kYy555k55554ook
  .ky5555k555544ok
  .ky5555kkkk544ok
  .ky55555555544ok
  ..ky555555544ok.
  ..koo44444444ok.
  ...kkoooooookk,.
  ...,,kkkkkkk,,..
  ....,,,,,,,,....
  `,
);

export const secretExit = /* @__PURE__ */ badge(
  "secret-exit", 10, ["n", "b"],
  ["The wall was hollow", "Hit every brick in the castle until one gave in."],
  ["La pared sonaba hueca", "Golpea todos los ladrillos hasta que uno cede."],
  `
  ttt,tttt,tttt,tt
  ...,....,....,..
  ,,,,,,,,,,,,,,,,
  t,ttt,kkkkk,ttt,
  .,..,kYYYYYk,..,
  ,,,,kY55555Yk,,,
  ttt,kY55555Yk,tt
  ...,kY5kkk5yk,..
  ,,,,kY5kkk5yk,,,
  t,tt,YYYkYYyk,tt
  .,..kYkkkkkyk,..
  ,,,kkykkkkkyk,,,
  ttt,kyykkkyok,tt
  ...,yyykykyook..
  ,,,yyyyyyyyooo,,
  ssyyyyyyyyoooott
  `,
);

export const brokenBridge = /* @__PURE__ */ badge(
  "broken-bridge", 10, ["c", "d"],
  ["Minimum jump, maximum faith", "Crossed the gap on the last pixel of the last plank."],
  ["Salto mínimo, fe máxima", "Cruza el hueco desde el último píxel de la última tabla."],
  `
  ................
  ..555...........
  .55555.....555..
  ..........55555.
  ................
  kk............kk
  tkn..........nkt
  tk.nn......nn.kt
  kk...nk..kn...kk
  lksstk....ktsskl
  Gknnnkk..kknnnkG
  Gkkkk,k,,k,kkkkG
  gnbk,,,st,,,kbng
  gnbk,,,,kn,,kbng
  gnnbk,n,,,,kbnng
  gnnbk,,,,,,kbnng
  `,
);

export const oneHp = /* @__PURE__ */ badge(
  "one-hp", 25, ["r", "b"],
  ["One is not zero", "Finished a level with a single hit point left."],
  ["Uno no es cero", "Termina un nivel con un solo punto de vida."],
  `
  ................
  ......kkkk......
  ....kk555k......
  ...k55555k......
  ...k55s55k......
  ...kkkk55k......
  ......k55k......
  ......k55k......
  ......k55k......
  ....kkk55kkk....
  ....k55555sk....
  ....kssssssk....
  ,,,,kkkkkkkk,,,,
  ,kkkkkkkkkkkkkk,
  ,koR11111111111k
  ,kkkkkkkkkkkkkk,
  `,
);

export const warp = /* @__PURE__ */ badge(
  "warp", 10, ["d", "k"],
  ["Skipped the middle part", "Went from world 2 to world 7 and called it exploration."],
  ["Me salté lo de en medio", "Pasa del mundo 2 al 7 y llámalo exploración."],
  `
  ,...........5..,
  ....BBBBBBB.....
  ..BBcccccccBB...
  .BccBBBBBBBccB..
  .BcBdddddddBcB..
  BcBddBBBBBddBcB.
  BcBdBcccccBdBcB.
  BcBdBcwwwcBdBcB.
  BcBdBcw5wcBdBcB.
  BcBdBccwwcBdBcB.
  BcBddBBcBBdBcB..
  .BcBdddddddBcB..
  .BccBBBBBBBcB...
  ..BBccccccBB...5
  .5..BBBBBB......
  ,..............,
  `,
);

export const lantern = /* @__PURE__ */ badge(
  "lantern", 5, ["k", "1"],
  ["Should have bought oil", "Walked an entire dungeon in the dark, from memory."],
  ["Tenía que haber comprado aceite", "Cruza una mazmorra entera a oscuras, de memoria."],
  `
  ................
  ......tttt......
  .....t....n.....
  .....t....n.....
  ....ysttttnn....
  ...yssttttnnn...
  ..,,k,,,,,,k,,..
  .,,,tYYyyYon,,,.
  .,,,tYy55yon,,,.
  .,,,tY5555on,,,.
  .,,,tYy55yon,,,.
  .,,,tooyyoon,,,.
  ..,,k,,rr,,k,,..
  ...yssttttnnn...
  ...tttttnnnnb...
  ....,,,,,,,,....
  `,
);

export const tapeRewind = /* @__PURE__ */ badge(
  "tape-rewind", 5, ["o", "R"],
  ["Loading, side B", "Waited out the whole tape. It worked on the third try."],
  ["Cargando, cara B", "Espera la cinta entera. Funcionó a la tercera."],
  `
  ................
  ................
  .kkkkkkkkkkkkkk.
  k42222222222221k
  k2555555555554.k
  k25kkkkkkkkk54.k
  k2555555555554.k
  k25kkkkkkkkkk4.k
  k25k5k5tt5k5k4.k
  k25kk5kttk5kk4.k
  k25k5k5tt5k5k4.k
  k24kkkkkkkkkk4.k
  k22222222222221k
  k2221k3333k1221k
  ,kkkkkkkkkkkkkk,
  ,,,,,,,,,,,,,,,,
  `,
);

export const mimic = /* @__PURE__ */ badge(
  "mimic", 10, ["g", "k"],
  ["It was a mimic", "Opened the only chest in an empty corridor."],
  ["Era un mímico", "Abre el único cofre de un pasillo vacío."],
  `
  ................
  ...kkkkkkkkkk...
  ..kyttttttttok..
  .kyttnttttntnok.
  .kytnttttttnnok.
  .kyyyyyyoooooook
  .k5k5kk55kk5k5k.
  .kkkYRkkkkYRkkk.
  .kkkRRkkkkRRkkk.
  .k5kk5kmmk5kk5k.
  .kyyyyymmRoooook
  .kyttttmmRtnnok.
  .kytnttmRRtnnok.
  .kytttttttnnnok.
  .kkkkkkkkkkkkkk.
  ,,,,,,,,,,,,,,,,
  `,
);

export const potion = /* @__PURE__ */ badge(
  "potion", 5, ["s", "t"],
  ["Saving it for the final boss", "Reached the credits with 99 unused potions."],
  ["Me la guardo para el jefe final", "Llega a los créditos con 99 pociones sin usar."],
  `
  ................
  ......kkkk......
  .....kttnnk.....
  .....kkkkkk.....
  ......k5wk......
  ......k5wk......
  .....k5w4ck.....
  ....k5w444ck....
  ...k5wRRRRRck...
  ..k5mRRRRmRrck..
  ..kwmRRmRRRrck..
  ..kwRRRRRRRrck..
  ..kwRmRRRRrrck..
  ...kcrrrrrrck,..
  ,,,,kkkkkkkk,,,,
  ,,,,,,,,,,,,,,,,
  `,
);

export const smallKey = /* @__PURE__ */ badge(
  "small-key", 5, ["B", "d"],
  ["It was in the first room", "Searched six floors for a key you walked past."],
  ["Estaba en la primera sala", "Busca por seis pisos una llave que ya habías visto."],
  `
  ................
  ....kkkkk.......
  ...kYYYyyk......
  ..kYykkkyok.....
  ..kYk...kok.....
  ..kYk...kok.....
  ..kyykkkook.....
  ...kyyyoook.....
  ....kkkYyook....
  .......kYyook...
  ........kYyook..
  .......kkkYyook.
  ......kyokkYyok.
  .......kokyokk..
  .......,kkokk,..
  ........,,k,,...
  `,
);

export const starterSword = /* @__PURE__ */ badge(
  "starter-sword", 25, ["y", "o"],
  ["Starter sword, final boss", "Never upgraded. Never apologised."],
  ["Espada inicial, jefe final", "Sin mejorar nada. Sin pedir perdón."],
  `
  ............kkkk
  ...........k554k
  ..........k5543k
  .........k5543k.
  ........k5543k..
  .......k5543k...
  ......k5543k....
  .kk..k5543k.....
  .kGkk5543k......
  .kgGk543k.......
  ..kgGk3k........
  ..,kgGGkk.......
  ..kttkgGGk......
  .kttnkkkkk,.....
  kRrnk,,,,,,.....
  kkkk,,,,,.......
  `,
);

export const channelThree = /* @__PURE__ */ badge(
  "channel-three", 5, ["t", "n"],
  ["Channel 3", "Found the picture without reading the manual."],
  ["Canal 3", "Encuentra la imagen sin leer el manual."],
  `
  ...3........3...
  ....3......3....
  .....3....3.....
  ......kkkk......
  .kkkkkkkkkkkkkk.
  k43333333333332k
  k3kkkkkkkkk2222k
  k3kccccBBBk2k42k
  k3kcc555BBk2kk2k
  k3kcccB5BBk2222k
  k3kccB55BBk2k42k
  k3kcBBB5BBk2kk2k
  k3kBB555BBk2222k
  k3kkkkkkkkk2kk2k
  k22222222222222k
  ,kkkkkkkkkkkkkk,
  `,
);

export const lastCoin = /* @__PURE__ */ badge(
  "last-coin", 5, ["R"],
  ["Last one and we go", "Said it at six. Left when the lights went off."],
  ["La última y nos vamos", "Lo dijo a las seis. Salió cuando apagaron las luces."],
  `
  ................
  .....kkkkkk.....
  ...kkYYYYyykk...
  ..kYYyyyyyyook..
  ..kYykkkkkkyok..
  .kYyykY5Y5oyyok.
  .kYyykYYYYoyyok.
  .kYyykYyyyoyyok.
  .kYyykoooooyyok.
  ..kyyyyyyyyook..
  .kkkkkkkkkkkkkk.
  k44444444444443k
  k43kkkkkkkkkk32k
  k43rrrrrrrrrr32k
  k33222222222222k
  kkkkkkkkkkkkkkkk
  `,
);

export const fourAm = /* @__PURE__ */ badge(
  "four-am", 10, ["d"],
  ["Just until the next save", "There was no save. It is four in the morning."],
  ["Solo hasta el siguiente guardado", "No había guardado. Son las cuatro de la mañana."],
  `
  ................
  .5....YYYY......
  .....Y5YY.......
  ....Y5Y......c..
  ....YYY.........
  ..c.YYY.........
  ....YYYy..y.....
  .....YYyyy....5.
  ......YYy.......
  ...........B....
  ..BB......BkB...
  .BkkB....BkkkB..
  BkkkkBBBBkkkkkB.
  kkkkkkkkkkyykkkB
  kkykkkkkkkyykkkk
  kkkkkkkkkkkkkkkk
  `,
);

export const goneFishing = /* @__PURE__ */ badge(
  "gone-fishing", 10, ["c", "B"],
  ["The main quest can wait", "Fished for three hours while the world was ending."],
  ["La misión principal puede esperar", "Pesca tres horas mientras el mundo se acaba."],
  `
  .........5......
  .........5......
  .........5......
  wwwww....5..wwww
  ,,,,,wwwwwww,,,,
  ,,,,,,kkkk3,,,,,
  ,kk,kkyYYYk3,,,,
  ,koky5YYYyyk3,,,
  ,koooyyyky5kk3,,
  ,,kooyoyyykk,3,,
  ,koooooyoooook,,
  ,kokroooooook,,,
  ,kk,kkrrrkkk,,,,
  ,,,,,,kkk,,,,w,,
  ,,w,,,,,,,,,,,,,
  ,,,,,,,,w,,,,,,,
  `,
);

export const divingHelmet = /* @__PURE__ */ badge(
  "diving-helmet", 25, ["g", "d"],
  ["Water level, no complaints", "Not one complaint out loud, anyway."],
  ["Nivel de agua, sin quejas", "Al menos, ninguna en voz alta."],
  `
  ..........w.....
  .....kkkkk....w.
  ...kkYYyyykk....
  ..kYYyyyyyook.w.
  ..kYykkkkkyok...
  .kYykw5ccckook..
  .kYyk5cccBkoook.
  .kyykwcccBkoktok
  .kyykcccBBkoktok
  .kyykccBBBkoook.
  ..kyykkkkkook...
  ..kyyyooooook...
  .kkkkkkkkkkkkk..
  kYykyyyyyookook.
  kyyyykyyokoooook
  kkkkkkkkkkkkkkkk
  `,
);

export const spikes = /* @__PURE__ */ badge(
  "spikes", 10, ["y", "o"],
  ["Learned by dying", "The seventeenth attempt felt different. It was not."],
  ["Aprendido a base de morir", "El intento diecisiete parecía distinto. No lo era."],
  `
  ................
  .....kkkkkk.....
  ....k555554k....
  ...k55555544k...
  ...k5kk5kk54k...
  ...k5kk5kk44k...
  ...k55555544k...
  ....k5k5k44k....
  ....kkkkkkkk....
  ...,.,.,.,.,....
  ..k...k...k...k.
  .k5k.k5k.k5k.k5k
  .k5k.k5k.k5k.k5k
  k543k543k543k543
  k543k543k543k543
  2222222222222222
  `,
);

export const oldHen = /* @__PURE__ */ badge(
  "old-hen", 5, ["l", "G"],
  ["The hen remembers", "Hit it once. Then met the rest of the family."],
  ["La gallina no olvida", "La golpeó una vez. Luego conoció a la familia."],
  `
  ................
  ........kRk.....
  .......kRRRk....
  .......k555k....
  ......k55k55k...
  .kk...k5555yyk..
  k55k..k555Rkk...
  k554kk5555Rk....
  .k54455555k.....
  .k5555445555k...
  .k5554444555k...
  ..k555444554k...
  ...k5555544k....
  ,,,,kkkkkk,,,,,,
  ,,,,,y,y,,,,,,,,
  ,,,,yy,yy,,,,,,,
  `,
);

export const finalForm = /* @__PURE__ */ badge(
  "final-form", 50, ["b", "k"],
  ["That was not its final form", "Beat the boss. Then beat the boss. Then beat the boss."],
  ["Esa no era su forma final", "Vence al jefe. Luego vence al jefe. Y otra vez."],
  `
  R..r........r..R
  Rr..r..RR..r..rR
  .Rr..RRRRRR..rR.
  ..RRRRRRRRRRRR..
  ...RRR5555RRR...
  ..RR55555555rr..
  .RR555yyyy444rr.
  RR555yykkyo444rr
  RR555ykk5ko444rr
  .RR55ykkkko44rr.
  ..RR55yooo44rr..
  ...RRr4444rrr...
  ..RRrrrrrrrrrr..
  .Rr..rrrrrr..rr.
  Rr..r..rr..r..rr
  r..r........r..r
  `,
);

export const handDrawnMap = /* @__PURE__ */ badge(
  "hand-drawn-map", 25, ["n", "b"],
  ["Mapped it by hand", "Graph paper, pencil, and one wall that does not add up."],
  ["El mapa, a mano", "Papel cuadriculado, lápiz y una pared que no cuadra."],
  `
  ................
  .5555555555555..
  .5c5c5c5c5c5cs,.
  .5555kkkkk555s,.
  .5c5ck5c5kkk5s,.
  .5kkkk555k5k5s,.
  .5k5c5c555ck5s,.
  .5k555kkkkkk5s,.
  .5kkkkk5c5c5cs,.
  .5555o55R5R55s,.
  .5c5co5c5R5c5s,.
  .5555oo5R5R55s,.
  .5c5c5ooo5c5cs,.
  .555555555555s,.
  .sssssssssssss,.
  ..,,,,,,,,,,,,,.
  `,
);

export const linkCable = /* @__PURE__ */ badge(
  "link-cable", 10, ["m", "R"],
  ["Who has the cable", "Four friends, four consoles, one cable that worked."],
  ["Quién trae el cable", "Cuatro amigos, cuatro consolas, un cable que funciona."],
  `
  ................
  ................
  ..kkkkkkkk......
  .k44444443kkkk..
  .k43333332k54k..
  .k4k3k3k32k5kk..
  .k43333332k54k..
  .k4k3k3k32k5kk..
  .k43333332k54k..
  .k32222222kkkk..
  ..kkkk2kkk......
  ....k2k....kkkk.
  ....k22k..k2222k
  ,,,,,k22kk22kk2k
  ,,,,,,k2222k,k2k
  ,,,,,,,kkkk,,k2k
  `,
);

export const ownGhost = /* @__PURE__ */ badge(
  "own-ghost", 10, ["2", "1"],
  ["Lost to my own ghost", "The one from yesterday took the inside line."],
  ["Me ganó mi propio fantasma", "El de ayer tomó mejor la curva."],
  `
  ................
  .....wwwwww.....
  c...w55wwwwc....
  ...w55wwwwwcc...
  cc.w5wkwwkwcc...
  ...wwwkwwkwcc...
  c..wwwwwwwwcc...
  ...wwwwkkwwcc...
  ..wwwwwwwwwccc..
  .wwwwwwwwwwwccc.
  ..c.wwwwwwwc.c..
  ....wwcwwcwc....
  ,,,,,c,,c,,c,,,,
  ,,,,,,,,,,,,,,,,
  5511551155115511
  1155115511551155
  `,
);

export const campfire = /* @__PURE__ */ badge(
  "campfire", 5, ["1", "k"],
  ["Nobody attacks near the fire", "Sat down for a minute. Stayed for the music."],
  ["Nadie ataca junto al fuego", "Se sentó un minuto. Se quedó por la música."],
  `
  .5..........5...
  .......o........
  ..5...oo....5...
  ......oo.o......
  .....ooooo......
  ....oooyoo.o....
  ....ooyyyooo....
  ...ooyyYyyoo....
  ...ooyYYYyyoo...
  ...oyYY5YYyoo...
  ...ooyY55Yyoo...
  ....ooYYYyoo....
  ,,ttkooyookttn,,
  ,,,nntttttnnb,,,
  ,,ttnnbbnnttnn,,
  ,,,,,,,,,,,,,,,,
  `,
);

export const memoryCard = /* @__PURE__ */ badge(
  "memory-card", 10, ["c", "B"],
  ["Block 15 of 15", "Deleted someone else's save to make room. They know."],
  ["Bloque 15 de 15", "Borró la partida de otro para hacer sitio. Lo sabe."],
  `
  ................
  ..kkkkkkkkkkk...
  ..k3222222221k..
  ..k2222222221k..
  ..k2k1k1k1k21k..
  ..k2222222221k..
  ..k25555555s1k..
  ..k25o5o5o5s1k..
  ..k25555555s1k..
  ..k25o5o5o5s1k,.
  ..k25555555s1k,.
  ..k25o5o5R5s1k,.
  ..k2sssssssl1k,.
  ..k1111111111k,.
  ..kkkkkkkkkkkk,.
  ....,,,,,,,,,,,.
  `,
);

export const nothingLeft = /* @__PURE__ */ badge(
  "nothing-left", 100, ["r", "b"],
  ["Nothing left to do", "Earned the whole set. Started another one the same night."],
  ["No queda nada por hacer", "Completa el set entero. Empieza otro esa misma noche."],
  `
  ....5......5....
  ................
  ...kkkkkkkkkk...
  .kkkY5YYyyyokkk.
  kYykY5YyyyyokYyk
  kyk.kYYyyyok.kok
  kyk.kY5yyyok.kok
  kyyk.kYyyok.kook
  .kyyykYyyokyook.
  ..kkk.kyok.kkk..
  .......yo.......
  ......kyok......
  .....kYyyok.....
  ....kkkkkkkk....
  ,,,,kttttnnk,,,,
  ,,,,kkkkkkkk,,,,
  `,
);

export const BADGES: readonly BadgeData[] = [
  cartridge, lastHeart, bossDoor, lantern, splitClock, secretExit, potion,
  finalForm, channelThree, starterSword, goneFishing, saveBattery, oneHp, warp,
  mimic, tapeRewind, divingHelmet, smallKey, oldHen, brokenBridge, lastCoin,
  campfire, ownGhost, fourAm, handDrawnMap, spikes, linkCable, memoryCard, nothingLeft,
];

export type BadgeId =
  | "cartridge" | "save-battery" | "boss-door" | "last-heart" | "split-clock"
  | "secret-exit" | "broken-bridge" | "one-hp" | "warp" | "lantern" | "tape-rewind"
  | "mimic" | "potion" | "small-key" | "starter-sword" | "channel-three" | "last-coin"
  | "four-am" | "gone-fishing" | "diving-helmet" | "spikes" | "old-hen" | "final-form"
  | "hand-drawn-map" | "link-cable" | "own-ghost" | "campfire" | "memory-card" | "nothing-left";

export function getBadge(id: BadgeId): BadgeData {
  const found = BADGES.find((b) => b.id === id);
  if (!found) throw new Error(`Unknown badge "${id}"`);
  return found;
}
