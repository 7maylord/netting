/**
 * The clearing bot from the command line (lib/server/clearing.ts). The site runs the same code right
 * after an invoice is accepted; GitHub runs this on a timer, for the loops that the site missed.
 *   pnpm clear:once              needs CLEARER_PRIVATE_KEY, a wallet that holds only test BNB for gas
 *   pnpm clear:once --dry-run    prints the loops and sends nothing (it still needs the key, to open the codes)
 */
import { clearOnce } from "../lib/server/clearing";

try {
  const { failed } = await clearOnce({ dry: process.argv.includes("--dry-run"), log: console.log });
  if (failed) process.exitCode = 1;
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
