/** `text` at one step of decoding: the start is real, the rest still looks encrypted. Same output on server and browser. */
export function decoded(text: string, step: number, steps: number) {
  const done = Math.floor((Math.min(step, steps) / steps) * text.length);
  return text.slice(0, done) + text.slice(done).replace(/[\da-z]/gi, (_, i: number) => "7f3a9c1e5b"[(i * 3 + step * 7) % 10]);
}
