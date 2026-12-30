// A small GIF89a writer for pixel art: exact colours, one shared palette, and only the
// rectangle that changed in each frame. Frames are arrays of palette indices.

/**
 * @param {{ width: number, height: number, scale: number, palette: number[][],
 *           frames: { pixels: Uint8Array, delay: number }[] }} art `delay` in hundredths of a
 * second. Colour 0 is transparent: nothing there, or the same as in the frame before.
 */
export function encodeGif({ width, height, scale, palette, frames }) {
  const bits = Math.max(2, Math.ceil(Math.log2(palette.length)));
  if (bits > 8) throw new Error(`${palette.length} colours do not fit in a GIF`);
  const out = [];
  const u16 = (n) => out.push(n & 255, n >> 8);

  out.push(...Buffer.from("GIF89a"));
  u16(width * scale);
  u16(height * scale);
  out.push(0xf0 | (bits - 1), 0, 0);
  for (let i = 0; i < 1 << bits; i++) out.push(...(palette[i] ?? [0, 0, 0]));
  out.push(0x21, 0xff, 11, ...Buffer.from("NETSCAPE2.0"), 3, 1, 0, 0, 0); // loop for ever

  let before = null;
  for (const { pixels, delay } of merge(frames)) {
    const box = before ? changed(before, pixels, width, height) : { x: 0, y: 0, w: width, h: height };
    out.push(0x21, 0xf9, 4, 0x05);
    u16(delay);
    out.push(0, 0, 0x2c);
    for (const n of [box.x, box.y, box.w, box.h]) u16(n * scale);
    out.push(0);

    const data = new Uint8Array(box.w * box.h * scale * scale);
    let at = 0;
    for (let y = 0; y < box.h; y++) {
      const start = at;
      for (let x = 0; x < box.w; x++) {
        const i = (box.y + y) * width + box.x + x;
        const value = before && before[i] === pixels[i] ? 0 : pixels[i];
        for (let s = 0; s < scale; s++) data[at++] = value;
      }
      for (let s = 1; s < scale; s++) {
        data.copyWithin(at, start, start + box.w * scale);
        at += box.w * scale;
      }
    }
    lzw(data, bits, out);
    before = pixels;
  }
  out.push(0x3b);
  return Buffer.from(out);
}

/** Frames that show the same picture become one that lasts longer. */
function merge(frames) {
  const kept = [];
  for (const { pixels, delay } of frames) {
    const last = kept.at(-1);
    if (last && Buffer.compare(last.pixels, pixels) === 0) last.delay += delay;
    else kept.push({ pixels, delay });
  }
  return kept;
}

function changed(a, b, width, height) {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (a[y * width + x] === b[y * width + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

function lzw(data, bits, out) {
  const clear = 1 << bits;
  const block = [];
  let [size, next, held, count] = [bits + 1, clear + 2, 0, 0];
  let table = new Map();
  const emit = (code) => {
    held |= code << count;
    count += size;
    for (; count >= 8; count -= 8, held >>>= 8) block.push(held & 255);
  };
  out.push(bits);
  emit(clear);
  let prefix = data[0];
  for (let i = 1; i < data.length; i++) {
    const key = (prefix << 8) | data[i];
    const code = table.get(key);
    if (code !== undefined) {
      prefix = code;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      if (next === 1 << size) size++;
      table.set(key, next++);
    } else {
      emit(clear);
      table = new Map();
      [size, next] = [bits + 1, clear + 2];
    }
    prefix = data[i];
  }
  emit(prefix);
  emit(clear + 1);
  if (count > 0) block.push(held & 255);
  for (let i = 0; i < block.length; i += 255) {
    const part = block.slice(i, i + 255);
    out.push(part.length);
    for (const byte of part) out.push(byte);
  }
  out.push(0);
}
