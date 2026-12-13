#!/usr/bin/env bash
# Deploy completo na BSC Testnet (chainId 97) a partir de uma máquina isolada (ex.: Vercel Sandbox).
#
#   scripts/testnet/deploy-testnet.sh <ADMIN> <RELAYER>
#
#   ADMIN    carteira que vai administrar os contratos (handoff em 2 etapas: aceitar pelo /admin)
#   RELAYER  relayer do KYC automático do site (GET /api/kyc/relayer → address); recebe COMPLIANCE_ROLE
#
# A chave do deployer é lida de $DEPLOYER_ENV_FILE (padrão /vercel/keys/deployer.env, modo 600,
# com DEPLOYER_PRIVATE_KEY=...). Ela nunca é impressa. Saídas em $OUT_DIR (padrão /vercel/out):
#   web-deployments.json  → copiar para web/src/data/deployments.json
#   97.json               → copiar para contracts/deployments/97.json
#
# Depois do deploy, repassa gás: até RELAYER_FUND (padrão 0,003 tBNB) ao relayer e até ADMIN_FUND
# (padrão 0,0005 tBNB) ao admin, sempre deixando RESERVE (padrão 0,0005 tBNB) com o deployer.
set -euo pipefail
umask 077

ADMIN="${1:?uso: deploy-testnet.sh <ADMIN> <RELAYER>}"
RELAYER="${2:?uso: deploy-testnet.sh <ADMIN> <RELAYER>}"
KEYFILE="${DEPLOYER_ENV_FILE:-/vercel/keys/deployer.env}"
OUT_DIR="${OUT_DIR:-/vercel/out}"
RPC="${BSC_TESTNET_RPC_URL:-https://bsc-testnet-rpc.publicnode.com}"
cd "$(dirname "$0")/../.."

[ -f "$KEYFILE" ] || { echo "sem $KEYFILE" >&2; exit 1; }
set -a; . "$KEYFILE"; set +a
mkdir -p "$OUT_DIR"

export BSC_TESTNET_RPC_URL="$RPC"
export ADMIN_ADDRESS="$ADMIN"
export EXTRA_COMPLIANCE_ADDRESSES="$RELAYER"
export WEB_DEPLOYMENTS_FILE="$OUT_DIR/web-deployments.json"
export DEPLOYMENTS_RECORD_FILE="$OUT_DIR/97.json"
[ -f "$WEB_DEPLOYMENTS_FILE" ] || echo '{}' > "$WEB_DEPLOYMENTS_FILE"

node -e '
const { JsonRpcProvider, Wallet, formatEther } = require("ethers");
(async () => {
  const p = new JsonRpcProvider(process.env.BSC_TESTNET_RPC_URL);
  const w = new Wallet(process.env.DEPLOYER_PRIVATE_KEY, p);
  const net = await p.getNetwork();
  if (net.chainId !== 97n) throw new Error("RPC não é a BSC Testnet: " + net.chainId);
  const bal = await p.getBalance(w.address);
  console.log("deployer", w.address, formatEther(bal), "tBNB");
  if (bal < 6_000_000_000_000_000n) { console.error("saldo insuficiente (mínimo 0,006 tBNB)"); process.exit(2); }
})().catch((e) => { console.error(e.message); process.exit(1); });
'

npx hardhat run scripts/deploy.ts --network bscTestnet

node -e '
const { JsonRpcProvider, Wallet, Contract, formatEther, parseEther, getAddress, id } = require("ethers");
const fs = require("fs");
(async () => {
  const p = new JsonRpcProvider(process.env.BSC_TESTNET_RPC_URL);
  const w = new Wallet(process.env.DEPLOYER_PRIVATE_KEY, p);
  const web = JSON.parse(fs.readFileSync(process.env.WEB_DEPLOYMENTS_FILE, "utf8"));
  const reg = web["97"]?.identityRegistry;
  if (!reg) throw new Error("deployments sem identityRegistry");
  const relayer = getAddress(process.argv[1]);
  const admin = getAddress(process.argv[2]);
  const r = new Contract(reg, ["function hasRole(bytes32,address) view returns (bool)", "function pendingDefaultAdmin() view returns (address,uint48)"], p);
  console.log("relayer tem COMPLIANCE_ROLE:", await r.hasRole(id("COMPLIANCE_ROLE"), relayer));
  console.log("admin pendente:", (await r.pendingDefaultAdmin())[0]);
  const reserve = parseEther(process.env.RESERVE || "0.0005");
  const fund = async (to, max) => {
    const bal = await p.getBalance(w.address);
    const have = await p.getBalance(to);
    if (have >= max) return console.log("já tem gás:", to, formatEther(have));
    const amount = bal - reserve > max - have ? max - have : bal - reserve;
    if (amount <= 0n) return console.log("sem saldo para repassar a", to);
    const tx = await w.sendTransaction({ to, value: amount });
    await tx.wait();
    console.log("repassado", formatEther(amount), "tBNB para", to);
  };
  await fund(relayer, parseEther(process.env.RELAYER_FUND || "0.003"));
  if (admin !== w.address) await fund(admin, parseEther(process.env.ADMIN_FUND || "0.0005"));
  console.log("deployer ficou com", formatEther(await p.getBalance(w.address)), "tBNB");
})().catch((e) => { console.error(e.message); process.exit(1); });
' "$RELAYER" "$ADMIN"

echo "--- web-deployments.json"; cat "$WEB_DEPLOYMENTS_FILE"
