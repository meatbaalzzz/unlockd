import sharp from "sharp";
import { H, paintFrame, still, tables, W } from "../level/world";

/** The level as a picture: what shows before the script runs, or without one. */
export async function levelPng(unlocked: boolean): Promise<Buffer> {
  const view = { buffer: new Uint8Array(W * H), width: W, height: H, camera: 0 };
  paintFrame(view, still(unlocked));
  const [grey, colour] = tables();
  const table = unlocked ? colour : grey;
  const pixels = Uint32Array.from(view.buffer, (value) => table[value] ?? 0);
  return sharp(Buffer.from(pixels.buffer), { raw: { width: W, height: H, channels: 4 } })
    .removeAlpha()
    .png({ palette: true, colours: 128, effort: 10, compressionLevel: 9 })
    .toBuffer();
}
