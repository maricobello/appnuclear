import fs from "node:fs";
import { killGroup } from "./global-setup";
import { STATE_FILE } from "./support/env";

/** Derruba o nó Hardhat e o servidor Next (grupos de processo inteiros). E2E_KEEP=1 mantém. */
export default async function globalTeardown() {
  if (process.env.E2E_KEEP === "1" || !fs.existsSync(STATE_FILE)) return;
  const { pids } = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as { pids: number[] };
  for (const pid of pids) killGroup(pid);
}
