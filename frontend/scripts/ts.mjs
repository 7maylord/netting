// Lets plain Node run the app's TypeScript: Node strips the types, this finds the files the way Next does.
import { registerHooks } from "node:module";

const root = new URL("../", import.meta.url).href;

registerHooks({
  resolve(s, c, next) {
    if (c.parentURL?.includes("/node_modules/")) return next(s, c);
    if (s === "next/server") return next("next/server.js", c);
    const path = s.startsWith("@/") ? root + s.slice(2) : s;
    const noExtension = /^(\.\.?\/|file:)/.test(path) && !/\.[^/]*$/.test(path);
    return next(noExtension ? `${path}.ts` : path, c);
  },
});
