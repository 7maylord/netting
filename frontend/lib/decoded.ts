/** `text` at one step of decoding: the figures at the start are real, the others still change. Same output on server and browser. */
export function decoded(text: string, step: number, steps: number) {
  const done = Math.floor((Math.min(step, steps) / steps) * text.length);
  return text.slice(0, done) + text.slice(done).replace(/\d/g, (_, i: number) => "7391528046"[(i * 3 + step * 7) % 10]);
}
