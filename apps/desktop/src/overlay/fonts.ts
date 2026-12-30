/** Everything is measured before it is shown, so the letters have to be here first. */
export async function fonts(): Promise<void> {
  const used = ["400 16px 'Archivo Variable'", "400 16px 'Departure Mono'"];
  await Promise.allSettled(used.map((font) => document.fonts.load(font)));
}
