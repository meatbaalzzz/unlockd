import type { PixelArt } from "../badges/pixels";

/**
 * The mark: a badge square holding a U whose right arm stops short to leave room for a lit
 * LED. Fixed colours, so it looks the same on a taskbar, in a tab and in the app.
 */
export const MARK: PixelArt = {
  palette: { "#": "#ff6b3d", u: "#1a0d07", l: "#fff1cf" },
  rows: [
    "################",
    "################",
    "##uuu######lll##",
    "##uuu######lll##",
    "##uuu######lll##",
    "##uuu###########",
    "##uuu######uuu##",
    "##uuu######uuu##",
    "##uuu######uuu##",
    "##uuu######uuu##",
    "##uuu######uuu##",
    "##uuuuuuuuuuuu##",
    "##uuuuuuuuuuuu##",
    "###uuuuuuuuuu###",
    "################",
    "################",
  ],
};
