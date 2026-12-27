import type { HardhatRuntimeEnvironment } from "hardhat/types";
import { ZeroHash, getAddress, id, isAddress, type BaseContract, type ContractTransactionResponse } from "ethers";
import { writeJson, type ContractRecord, type NetworkRecord } from "./deployments";

/** hash do papel (OpenZeppelin AccessControl: keccak256 do nome; DEFAULT_ADMIN_ROLE = 0x00) */
export const ROLE = (name: string) => (name === "DEFAULT_ADMIN_ROLE" ? ZeroHash : id(name));

/** Endereço em formato checksum; `undefined` se não veio; erro com o nome do campo se é inválido. */
export function normalizeAddress(a: string | undefined, label: string): string | undefined {
  if (!a) return undefined;
  if (!isAddress(a)) throw new Error(`${label} inválido: ${a}`);
  return getAddress(a);
}

type AccessControlled = {
  hasRole(r: string, a: string): Promise<boolean>;
  grantRole(r: string, a: string): Promise<ContractTransactionResponse>;
  revokeRole(r: string, a: string): Promise<ContractTransactionResponse>;
  defaultAdmin(): Promise<string>;
  pendingDefaultAdmin(): Promise<[string, bigint]>;
  beginDefaultAdminTransfer(a: string): Promise<ContractTransactionResponse>;
};

/**
 * Passos comuns aos deploys. Todos são idempotentes: rodar de novo depois de uma queda continua de
 * onde parou, a partir do registro da rede.
 */
export function createDeployer(
  { ethers }: HardhatRuntimeEnvironment,
  o: { deployer: string; admin: string; record: NetworkRecord; recordFile?: string; confirmations: number; log: (msg: string) => void },
) {
  const { record, log, confirmations } = o;

  const save = () => {
    record.updatedAt = new Date().toISOString();
    if (o.recordFile) writeJson(o.recordFile, record);
  };
  const hasCode = async (a?: string) => !!a && (await ethers.provider.getCode(a)) !== "0x";
  const wait = async (tx: Promise<ContractTransactionResponse>, what: string) => {
    const sent = await tx;
    const rc = await sent.wait(confirmations);
    log(`  ✓ ${what} (tx ${sent.hash}${rc ? `, bloco ${rc.blockNumber}` : ""})`);
    return rc;
  };
  const deploy = async (name: string, args: unknown[]): Promise<{ contract: BaseContract; rec: ContractRecord }> => {
    const contract = await ethers.deployContract(name, args);
    await contract.waitForDeployment();
    const tx = contract.deploymentTransaction();
    const rc = tx ? await tx.wait(confirmations) : null;
    const address = await contract.getAddress();
    log(`  ✓ ${name} em ${address}`);
    return {
      contract,
      rec: { address, args: JSON.parse(JSON.stringify(args, (_k, v) => (typeof v === "bigint" ? v.toString() : v))), txHash: tx?.hash, blockNumber: rc?.blockNumber },
    };
  };
  const isOurs = async (c: BaseContract) => (await (c as unknown as AccessControlled).defaultAdmin()) === o.deployer;
  const grant = async (c: BaseContract, label: string, role: string, account: string) => {
    const ac = c as unknown as AccessControlled;
    if (await ac.hasRole(ROLE(role), account)) return;
    await wait(ac.grantRole(ROLE(role), account), `${label}: ${role} → ${account}`);
  };
  const revoke = async (c: BaseContract, label: string, role: string, account: string) => {
    const ac = c as unknown as AccessControlled;
    if (!(await ac.hasRole(ROLE(role), account))) return;
    await wait(ac.revokeRole(ROLE(role), account), `${label}: ${role} retirado de ${account}`);
  };
  /** Inicia a entrega da administração à Safe (ela aceita depois do atraso de 2 dias). */
  const handOff = async (c: BaseContract, label: string) => {
    if (o.admin === o.deployer || !(await isOurs(c))) return; // nada a entregar, ou já entregue
    const ac = c as unknown as AccessControlled;
    const [pending] = await ac.pendingDefaultAdmin();
    if (pending !== o.admin) await wait(ac.beginDefaultAdminTransfer(o.admin), `${label}: transferência de admin → ${o.admin} iniciada`);
    const [, schedule] = await ac.pendingDefaultAdmin();
    const address = await c.getAddress();
    record.pendingAdminTransfers = record.pendingAdminTransfers.filter((p) => p.address !== address);
    record.pendingAdminTransfers.push({ contract: label, address, newAdmin: o.admin, acceptAfter: Number(schedule) });
  };
  /** Avisa o que ainda depende da Safe. */
  const warnPendingTransfers = () => {
    if (!record.pendingAdminTransfers.length) return;
    const when = Math.max(...record.pendingAdminTransfers.map((p) => p.acceptAfter));
    log(
      `\n⚠ A Safe ${o.admin} precisa chamar acceptDefaultAdminTransfer() em ${record.pendingAdminTransfers.length} contratos ` +
        `a partir de ${new Date(when * 1000).toISOString()} (npm run admin:accept gera o lote para o Transaction Builder). ` +
        `Até lá o deployer continua admin: guarde a chave com cuidado.`,
    );
  };
  return { save, hasCode, wait, deploy, grant, revoke, handOff, isOurs, warnPendingTransfers };
}
