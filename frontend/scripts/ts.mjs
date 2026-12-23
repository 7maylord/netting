// Lets plain Node run the app's TypeScript: Node strips the types, this adds the ".ts" that Next resolves by itself.
import { registerHooks } from "node:module";

registerHooks({ resolve: (s, c, next) => next(/^\.\.?\/([^/]+\/)*[^./]+$/.test(s) ? `${s}.ts` : s, c) });
