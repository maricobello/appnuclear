import { getAddress, isAddress } from "viem";
import { z } from "zod";

/**
 * Formato do src/data/deployments.json (contrato entre contracts/scripts/deploy.ts e o front),
 * validado com zod. Usado pelo teste tests/web3.deployments.test.ts (CI) e pela rota /api/saude.
 * Fica fora de lib/web3/deployments.ts de propósito: o zod não precisa ir para o bundle do navegador.
 *
 * Regras:
 *  - chaves = chainId de uma rede do site ("56", "97" ou "202612");
 *  - endereços em formato checksum (EIP-55), não nulos e sem repetição entre contratos;
 *  - rede "implantada" (tem identityRegistry) precisa de paymentToken e de TODAS as ofertas abertas
 *    do catálogo do site, cada uma com token e oferta; usina encerrada pode aparecer, fora do catálogo não;
 *  - `aferi` (programa do token AFERI) é opcional, mas vem inteiro.
 */
const ZERO = "0x0000000000000000000000000000000000000000";

export const checksumAddress = z
  .string()
  .refine((a) => isAddress(a, { strict: false }) && a !== ZERO, { message: "endereço inválido" })
  .refine((a) => isAddress(a, { strict: false }) && getAddress(a) === a, { message: "endereço fora do formato checksum (EIP-55)" });

const plantEntry = z.object({ token: checksumAddress, offering: checksumAddress }).strict();
const aferiEntry = z.object({ token: checksumAddress, vault: checksumAddress, sale: checksumAddress, router: checksumAddress, founderLock: checksumAddress }).strict();

export const networkSchema = z
  .object({
    identityRegistry: checksumAddress.optional(),
    paymentToken: checksumAddress.optional(),
    paymentTokenDecimals: z.number().int().min(0).max(36).optional(),
    plants: z.record(z.string().regex(/^[a-z0-9-]+$/, "slug deve ser kebab-case"), plantEntry).optional(),
    aferi: aferiEntry.optional(),
  })
  .strict();

// partialRecord: no zod 4, `record` com chaves enum exige TODAS as chaves
export const deploymentsSchema = z.partialRecord(z.enum(["56", "97", "202612"]), networkSchema);

export type DeploymentsFile = z.infer<typeof deploymentsSchema>;

export type DeploymentsCheck = { ok: true; networks: string[] } | { ok: false; issues: string[] };

/**
 * Valida o JSON. `requiredSlugs` = ofertas abertas do catálogo, exigidas em toda rede implantada;
 * `catalogSlugs` = todas as usinas do catálogo.
 */
export function validateDeployments(raw: unknown, requiredSlugs: readonly string[], catalogSlugs: readonly string[] = requiredSlugs): DeploymentsCheck {
  const parsed = deploymentsSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`) };
  }
  const issues: string[] = [];
  for (const [chainId, n] of Object.entries(parsed.data)) {
    if (!n) continue;
    const deployed = Boolean(n.identityRegistry);
    const plants = n.plants ?? {};
    if (!deployed) {
      if (n.paymentToken || n.aferi || Object.keys(plants).length) issues.push(`${chainId}: contratos sem identityRegistry (rede pela metade)`);
      continue;
    }
    if (!n.paymentToken) issues.push(`${chainId}: paymentToken ausente`);
    for (const slug of requiredSlugs) if (!plants[slug]) issues.push(`${chainId}: usina do catálogo ausente: ${slug}`);
    for (const slug of Object.keys(plants)) if (!catalogSlugs.includes(slug)) issues.push(`${chainId}: usina fora do catálogo: ${slug}`);
    const addrs = [n.identityRegistry, n.paymentToken, ...Object.values(plants).flatMap((p) => [p.token, p.offering]), ...Object.values(n.aferi ?? {})].filter(Boolean) as string[];
    const dup = addrs.filter((a, i) => addrs.indexOf(a) !== i);
    if (dup.length) issues.push(`${chainId}: endereço repetido entre contratos: ${[...new Set(dup)].join(", ")}`);
  }
  return issues.length ? { ok: false, issues } : { ok: true, networks: Object.keys(parsed.data) };
}
