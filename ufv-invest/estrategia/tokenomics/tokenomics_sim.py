#!/usr/bin/env python3
"""
Aferi Capital - simulacao de tokenomics (10 anos, 2027-2036).

Compara 3 arquiteturas:
  A) So cotas de usina + recompra/cancelamento de cotas com parte da taxa de gestao.
  B) Token de plataforma "AFR" (supply fixo) com buyback-and-burn financiado por receita real.
  C) Hibrido recomendado: "cotas fundadoras" (bonus pago pela estruturacao) + fidelidade on-chain
     nao transferivel + fundo de liquidez que recompra e cancela cotas abaixo do NAV.

Base economica: fluxo POR MWp extraido do modelo real do site (prontuario/modelo.ts aplicado as
7 usinas do catalogo com a fixture de analise -> plants_model.json). Todas as premissas abaixo sao
explicitas e conservadoras. Nada aqui e promessa de retorno: tudo e "projetado".
"""
import json, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = HERE
rng = np.random.default_rng(20261213)

# ------------------------------------------------------------------ base por MWp (modelo real)
D = json.load(open(os.path.join(HERE, "plants_model.json")))
KWP = sum(p["dcKWp"] for p in D.values())
MWP = KWP / 1000
CAPT_PER_MWP = sum(p["investment"] for p in D.values()) / MWP            # captacao R$/MWp
REV = np.sum([p["revenue"] for p in D.values()], axis=0) / MWP          # receita SPE por ano de operacao
MGMT = np.sum([p["mgmt"] for p in D.values()], axis=0) / MWP            # 8 % da receita
DIST = np.sum([p["dist"] for p in D.values()], axis=0) / MWP            # distribuicao ao cotista
TAX_SPE = 0.1133
FIXED_SPE = REV - MGMT - DIST - TAX_SPE * REV                             # O&M+seguro+arrend.+reposicao
NLIFE = len(REV)                                                          # 25 anos
IPCA = 0.035
G_MGMT = 0.08
S_FEE = 0.04

def irr(flows):
    flows = np.asarray(flows, float)
    lo, hi = -0.99, 3.0
    f = lambda r: np.sum(flows / (1 + r) ** np.arange(len(flows)))
    if f(lo) * f(hi) > 0:
        return np.nan
    for _ in range(200):
        mid = (lo + hi) / 2
        if f(lo) * f(mid) <= 0: hi = mid
        else: lo = mid
    return (lo + hi) / 2

def plant_dist(gen=1.0, extra_default=0.0, mgmt=G_MGMT):
    """distribuicao por MWp com fator de geracao e inadimplencia extra (sobre os 6 % do modelo)."""
    rev = REV * gen * (1 - extra_default)
    return rev * (1 - mgmt - TAX_SPE) - FIXED_SPE, rev

def pv(flows, r, start=1):
    t = np.arange(start, start + len(flows))
    return float(np.sum(np.asarray(flows) / (1 + r) ** t))

# ------------------------------------------------------------------ custos da plataforma (premissas.ts)
FIXED_PLAT = 1_300_000
STAFF_PER_50MWP = 600_000         # premissa propria: equipe cresce com a carteira (conservador)
PER_OFFERING = 150_000
ORIGINATION = 60_000
PER_INVESTOR = 35 + 150
TICKET = 10_000
SPE_OP_PCT = 0.03
SPE_FIXED = 30_000
TAX_FEES = 0.1953
MWP_PER_OFFERING = 2.5            # tamanho medio das ofertas do catalogo (~17,3 MWp / 7)
YEARS = 10

SCEN = {  # MWp captados no ano 1 e crescimento anual da captacao
    "pessimista": dict(m0=4.0, g=0.05, gen=0.92, dflt=0.05),   # geracao ~P90, +5 % inadimplencia
    "base":       dict(m0=8.0, g=0.25, gen=0.97, dflt=0.02),
    "otimista":   dict(m0=15.0, g=0.40, gen=1.00, dflt=0.00),
}

def platform_path(new_mwp, gen, dflt, mgmt_rate=G_MGMT, s_fee=S_FEE, rebate_mgmt=None):
    """Projeta a plataforma ano a ano. Cohort captada no ano t opera a partir de t+1 (1 ano de obra)."""
    T = len(new_mwp)
    _, rev_mwp = plant_dist(gen, dflt)
    out = {k: np.zeros(T) for k in ["capt", "struct", "orig", "mgmt", "rev_spe", "aum", "op_mwp", "costs", "net", "mgmt_cohort1"]}
    aum = 0.0
    for t in range(T):
        aum += new_mwp[t]
        out["aum"][t] = aum
        out["capt"][t] = new_mwp[t] * CAPT_PER_MWP * (1 + IPCA) ** t
        n_off = new_mwp[t] / MWP_PER_OFFERING
        out["struct"][t] = s_fee * out["capt"][t]
        out["orig"][t] = ORIGINATION * n_off
        for c in range(t):                      # cohorts em operacao
            k = t - c - 1                       # ano de operacao da cohort c
            if k < NLIFE:
                r = new_mwp[c] * rev_mwp[k] * (1 + IPCA) ** c
                out["rev_spe"][t] += r
                out["op_mwp"][t] += new_mwp[c]
                m = mgmt_rate * r
                out["mgmt"][t] += m
                if c == 0: out["mgmt_cohort1"][t] += m
        spe_count = out["op_mwp"][t] / MWP_PER_OFFERING
        fixed = (FIXED_PLAT + STAFF_PER_50MWP * max(0.0, aum - 20) / 50) * (1 + IPCA) ** t
        var = PER_OFFERING * n_off + PER_INVESTOR * out["capt"][t] / TICKET
        spe = SPE_OP_PCT * out["rev_spe"][t] + SPE_FIXED * spe_count * (1 + IPCA) ** t
        fees = out["struct"][t] + out["orig"][t] + out["mgmt"][t]
        out["costs"][t] = fixed + var + spe
        out["net"][t] = fees * (1 - TAX_FEES) - fixed - var - spe
    out["fees"] = out["struct"] + out["orig"] + out["mgmt"]
    return out

def mwp_series(m0, g, noise=None):
    t = np.arange(YEARS)
    s = m0 * (1 + g) ** t
    return s if noise is None else s * noise

# ================================================================== 1. COTA DE USINA (base de A e C)
print("=" * 78)
print("BASE ECONOMICA (modelo do site, 7 usinas do catalogo, fixture de analise)")
print(f"  carteira {MWP:.2f} MWp | captacao R$ {CAPT_PER_MWP/1e6:.3f} mi/MWp | receita SPE ano1 R$ {REV[0]/1e3:.0f} mil/MWp")
print(f"  gestao ano1 R$ {MGMT[0]/1e3:.1f} mil/MWp | distribuicao ano1 R$ {DIST[0]/1e3:.0f} mil/MWp ({DIST[0]/CAPT_PER_MWP*100:.1f} % da captacao)")
flows0 = np.r_[-CAPT_PER_MWP, DIST]
IRR_BASE = irr(flows0)
print(f"  TIR nominal do cotista (P50, carteira media, 25 anos): {IRR_BASE*100:.2f} %  | real {((1+IRR_BASE)/(1+IPCA)-1)*100:.2f} %")
vv = D["ufv-vale-verde"]
print(f"  Vale Verde na fixture: TIR {vv['irr']:.2f} %, dist. ano1 R$ {vv['dist'][0]/vv['cotas']/12:.2f}/cota/mes, media 25a R$ {np.mean(vv['dist'])/vv['cotas']/12:.2f}")

cota = {}
for name, s in SCEN.items():
    d, _ = plant_dist(s["gen"], s["dflt"])
    cota[name] = irr(np.r_[-CAPT_PER_MWP, d])
print("  TIR do cotista por cenario de geracao/inadimplencia: " + ", ".join(f"{k} {v*100:.1f} %" for k, v in cota.items()))

# NAV e re-precificacao (de onde vem a 'valorizacao' honesta de uma cota)
def nav_per_1000(k, r, dist=DIST):
    """valor justo (R$) de uma cota de R$1.000 no fim do ano de operacao k, descontando os fluxos restantes a r."""
    rest = dist[k:]
    return pv(rest, r) / CAPT_PER_MWP * 1000

print("\n  NAV de uma cota comprada por R$ 1.000 (fluxo P50) conforme a taxa exigida pelo mercado secundario:")
rerate = {}
for r in [IRR_BASE, 0.18, 0.16, 0.14]:
    row = [nav_per_1000(k, r) for k in [0, 2, 5, 10]]
    rerate[r] = row
    print(f"   r={r*100:5.1f} %: ano0 {row[0]:7.0f} | ano2 {row[1]:7.0f} | ano5 {row[2]:7.0f} | ano10 {row[3]:7.0f}")
# investidor inicial que vende no ano 2 apos de-risking (r cai de TIR para 16 %)
sell2 = nav_per_1000(2, 0.16)
irr_early_sell = irr(np.r_[-1000, DIST[:1] / CAPT_PER_MWP * 1000, DIST[1] / CAPT_PER_MWP * 1000 + sell2])
irr_late_buy = irr(np.r_[-sell2, DIST[2:] / CAPT_PER_MWP * 1000])
print(f"  Re-rating: inicial compra a R$1.000, vende no ano 2 a R$ {sell2:.0f} (r=16 %) -> TIR {irr_early_sell*100:.1f} %;"
      f" comprador tardio que paga isso fica com TIR {irr_late_buy*100:.1f} %")

# ================================================================== 2. PLATAFORMA (MC + cenarios)
print("\n" + "=" * 78)
print("PLATAFORMA - cenarios deterministicos (R$ mi)")
plat = {}
for name, s in SCEN.items():
    p = platform_path(mwp_series(s["m0"], s["g"]), s["gen"], s["dflt"])
    plat[name] = p
    be = next((t + 2027 for t in range(YEARS) if p["net"][t] > 0 and all(p["net"][t:] > 0)), None)
    print(f"  {name:10s} AUM ano10 {p['aum'][-1]:6.1f} MWp | captacao acum. R$ {p['capt'].sum()/1e6:7.1f} | taxas ano10 R$ {p['fees'][-1]/1e6:5.2f}"
          f" (gestao {p['mgmt'][-1]/1e6:4.2f}) | lucro liq. ano10 R$ {p['net'][-1]/1e6:5.2f} | acum. R$ {p['net'].sum()/1e6:6.2f} | lucro sustentado desde {be}")

N = 10_000
m0 = np.exp(rng.normal(np.log(8), 0.45, N))                  # P10~4,5 / P90~14 MWp
g = np.clip(rng.normal(0.22, 0.15, N), -0.15, 0.70)
gen = np.clip(rng.normal(0.97, 0.05, N), 0.80, 1.10)         # vies abaixo do P50; P90 ~0,91
dflt = rng.uniform(0.0, 0.06, N)
adopt_shock = rng.random(N) < 0.15                            # 15 %: captacao para (sem novos entrantes) a partir do ano 4
MC = {k: np.zeros((N, YEARS)) for k in ["aum", "fees", "mgmt", "struct", "net"]}
for i in range(N):
    noise = np.exp(rng.normal(0, 0.25, YEARS))
    nm = mwp_series(m0[i], g[i], noise)
    if adopt_shock[i]: nm[3:] = 0.0
    p = platform_path(nm, gen[i], dflt[i])
    for k in MC: MC[k][i] = p[k]
q = lambda a: np.percentile(a, [10, 50, 90], axis=0)
print("\nPLATAFORMA - Monte Carlo (10.000 trajetorias; P10/P50/P90 no ano 10)")
for k, lab in [("aum", "AUM MWp"), ("fees", "taxas R$ mi"), ("mgmt", "gestao R$ mi"), ("net", "lucro liq. R$ mi")]:
    v = q(MC[k][:, -1]) / (1 if k == "aum" else 1e6)
    print(f"  {lab:16s} P10 {v[0]:7.2f} | P50 {v[1]:7.2f} | P90 {v[2]:7.2f}")
print(f"  prob. de lucro liquido acumulado 10a < 0: {np.mean(MC['net'].sum(1) < 0)*100:.0f} %")

# ================================================================== 3. ARQUITETURA A - recompra de cotas
print("\n" + "=" * 78)
print("A) SO COTAS + recompra/cancelamento com 20 % da taxa de gestao")
BB_A = 0.20
d_reb, _ = plant_dist(1.0, 0.0, mgmt=G_MGMT * (1 - BB_A))
irr_A = irr(np.r_[-CAPT_PER_MWP, d_reb])
print(f"  Recomprar e cancelar cotas a NAV equivale a devolver {BB_A*G_MGMT*100:.1f} % da receita ao cotista:"
      f" TIR {IRR_BASE*100:.2f} % -> {irr_A*100:.2f} % (+{(irr_A-IRR_BASE)*1e4:.0f} bp)")
# comprando com desconto de 10 % sobre o NAV (mercado iliquido) o ganho do cotista remanescente e maior
pb = plat["base"]
bb_cash = BB_A * pb["mgmt"]
nav_pool = np.array([pv(DIST[k:], 0.16) for k in range(YEARS)])        # NAV/MWp por idade, referencia
print(f"  Cenario base: caixa de recompra ano5 R$ {bb_cash[4]/1e3:.0f} mil, ano10 R$ {bb_cash[-1]/1e3:.0f} mil;"
      f" acumulado R$ {bb_cash.sum()/1e6:.2f} mi = {bb_cash.sum()/pb['capt'].sum()*100:.2f} % da captacao acumulada")
print(f"  Custo para a plataforma: lucro liquido acumulado base R$ {pb['net'].sum()/1e6:.2f} mi -> {(pb['net'].sum()-bb_cash.sum())/1e6:.2f} mi")

# ================================================================== 4. ARQUITETURA B - token AFR
print("\n" + "=" * 78)
print("B) TOKEN DE PLATAFORMA AFR (supply fixo 100 mi)")
S0 = 100e6
ALLOC = {"Tesouraria (bloqueada; queima por marcos)": 0.25, "Equipe (cliff 1a + 4a linear)": 0.15,
         "Seed/early (cliff 1a + 2a linear)": 0.10, "Oferta limitada publica": 0.10,
         "Incentivos a cotistas (8 anos, pro rata cota-mes)": 0.30, "Liquidez/market making": 0.10}
P_SEED, P_PUB = 0.15, 0.30
R_TOK = 0.30            # taxa de desconto de um token de startup sem historico
G_TERM = 0.03
BB_B = 0.15             # 15 % das taxas brutas
print("  Alocacao: " + "; ".join(f"{k} {v*100:.0f} %" for k, v in ALLOC.items()))

def afr_value(bb, r=R_TOK, gT=G_TERM):
    """PV no ano 0 de todo o caixa de recompra (10 anos + perpetuidade do ano 10)."""
    T = len(bb)
    tv = bb[-1] * (1 + gT) / (r - gT)
    return pv(bb, r) + tv / (1 + r) ** T, tv

def afr_path(bb, supply_out, r=R_TOK, gT=G_TERM):
    """preco justo por token e tokens queimados assumindo mercado = valor fundamental."""
    T = len(bb)
    tv = bb[-1] * (1 + gT) / (r - gT)
    PV = np.zeros(T + 1)
    PV[T] = tv
    for t in range(T - 1, -1, -1):
        PV[t] = (PV[t + 1] + bb[t]) / (1 + r)       # valor antes da recompra do ano t+1
    S = np.zeros(T + 1); S[0] = supply_out
    burned = np.zeros(T)
    for t in range(T):
        price = (PV[t] * (1 + r)) / S[t]             # preco no momento da recompra (fim do ano t+1)
        burned[t] = bb[t] / price
        S[t + 1] = S[t] - burned[t]
    return PV / S, S, burned

afr = {}
for name in SCEN:
    p = plat[name]
    bb_mg, bb_st = BB_B * p["mgmt"], BB_B * (p["struct"] + p["orig"])
    bb = bb_mg + bb_st
    V0, tv = afr_value(bb)
    circ = S0 * (1 - ALLOC["Tesouraria (bloqueada; queima por marcos)"])
    v_tok, S, burned = afr_path(bb, circ)
    share_new = pv(bb_st, R_TOK) / (pv(bb, R_TOK) + 1e-9)
    afr[name] = dict(bb=bb, V0=V0, v=v_tok, S=S, burned=burned, share_new=share_new, bb_mg=bb_mg)
    irr_seed = (v_tok[-1] / P_SEED) ** (1 / 10) - 1
    irr_pub = (v_tok[-1] / P_PUB) ** (1 / 10) - 1
    print(f"  {name:10s} recompra ano1 R$ {bb[0]/1e3:5.0f} mil, ano10 R$ {bb[-1]/1e6:4.2f} mi | PV total R$ {V0/1e6:5.2f} mi"
          f" -> valor justo/token ano0 R$ {v_tok[0]:.3f}, ano10 R$ {v_tok[-1]:.3f} | queimados {burned.sum()/1e6:4.1f} mi"
          f" ({burned.sum()/circ*100:.0f} % do circulante) | TIR seed {irr_seed*100:5.1f} %, publico {irr_pub*100:5.1f} %"
          f" | % do valor vindo da estruturacao (dinheiro novo) {share_new*100:.0f} %")

# Prova numerica: queimar tesouraria nao cria valor
p = plat["base"]; bb = afr["base"]["bb"]; V0, _ = afr_value(bb)
treas = S0 * 0.25; circ = S0 - treas
print("\n  PROVA - queima da tesouraria (base, PV total do caixa de recompra = R$ %.2f mi):" % (V0 / 1e6))
print(f"   (i) tesouraria fica bloqueada para sempre : valor/token = {V0/circ:.4f} | valor da empresa nos tokens = 0")
print(f"   (ii) tesouraria queimada                   : valor/token = {V0/circ:.4f}  (identico: token que nunca circula nao dilui)")
# (iii) empresa vende a tesouraria ao valor justo: holders perdem em valor/token o que a empresa ganha em caixa
v_iii = V0 / S0
print(f"   (iii) tesouraria vendida a mercado         : valor/token = {v_iii:.4f} | holders antigos perdem R$ {(V0/circ-v_iii)*circ/1e6:.2f} mi"
      f" e a empresa recebe R$ {v_iii*treas/1e6:.2f} mi -> soma = R$ {V0/1e6:.2f} mi em todos os casos")
print("   => queimar so troca valor entre empresa e holders; o valor total e sempre o PV do caixa real de recompra.")

# Teste de Ponzi: sem novos entrantes depois do ano 1
nm = mwp_series(8.0, 0.25); nm[1:] = 0.0
p0 = platform_path(nm, 0.97, 0.02)
bb0 = BB_B * (p0["mgmt"] + p0["struct"] + p0["orig"])
V0z, _ = afr_value(bb0); vz, _, _ = afr_path(bb0, circ)
print(f"\n  TESTE DE PONZI (sem novos MWp apos o ano 1): valor justo AFR ano0 R$ {vz[0]:.4f} vs base R$ {afr['base']['v'][0]:.4f}"
      f" ({vz[0]/afr['base']['v'][0]*100:.0f} % do base); TIR do seed {((vz[-1]/P_SEED)**0.1-1)*100:.1f} %")
d_ponzi = irr(np.r_[-CAPT_PER_MWP, plant_dist(0.97, 0.02)[0]])
print(f"  Mesmo teste para a COTA: TIR {d_ponzi*100:.1f} % (identica com ou sem crescimento: o caixa vem da energia).")
# lucro da plataforma no cenario sem crescimento
print(f"  Plataforma sem crescimento: lucro liq. acumulado R$ {p0['net'].sum()/1e6:.2f} mi (nao paga a estrutura fixa)")

# MC para B
VB = np.zeros(N); VB10 = np.zeros(N)
for i in range(N):
    bbi = BB_B * MC["fees"][i]
    v_t, _, _ = afr_path(bbi, circ)
    VB[i], VB10[i] = v_t[0], v_t[-1]
pB = np.percentile(VB, [10, 50, 90])
print(f"\n  MC valor justo AFR/token ano0: P10 R$ {pB[0]:.3f} | P50 R$ {pB[1]:.3f} | P90 R$ {pB[2]:.3f}"
      f" | P(valor < preco seed R$ {P_SEED}) = {np.mean(VB<P_SEED)*100:.0f} % | P(< publico R$ {P_PUB}) = {np.mean(VB<P_PUB)*100:.0f} %")
irr_seed_mc = (np.maximum(VB10, 1e-9) / P_SEED) ** 0.1 - 1
irr_pub_mc = (np.maximum(VB10, 1e-9) / P_PUB) ** 0.1 - 1
print(f"  MC TIR 10a (marcado ao valor justo): seed P10/P50/P90 {np.percentile(irr_seed_mc,[10,50,90])*100}"
      f" | publico {np.percentile(irr_pub_mc,[10,50,90])*100}")
# premio especulativo: comprador tardio no pico de hype
hype = np.array([1.0, 2.0, 3.0, 2.5, 1.8, 1.4, 1.2, 1.1, 1.0, 1.0, 1.0])
vb = afr["base"]["v"]
late_buy = vb[3] * hype[3]
print(f"  Especulativo: se o mercado pagar {hype[3]:.0f}x o valor justo no ano 3 (R$ {late_buy:.3f}), o comprador tardio tem"
      f" TIR 7a de {((vb[-1]/late_buy)**(1/7)-1)*100:.1f} % ao convergir ao fundamental")

# ================================================================== 5. ARQUITETURA C - hibrido
print("\n" + "=" * 78)
print("C) HIBRIDO: cotas fundadoras + fidelidade on-chain (nao transferivel) + fundo de liquidez")
FOUNDER_MWP = 20.0          # primeiras ofertas (ate 20 MWp) = coorte fundadora
BONUS = 0.015               # 1,5 p.p. dos 4 % de estruturacao devolvidos em cotas extras
MGMT_FOUNDER = 0.065        # gestao 6,5 % (vs 8 %) nos 5 primeiros anos para a coorte fundadora
LOYAL_DISC = 0.02           # pontos de fidelidade: ate 2 p.p. de desconto na estruturacao ao reinvestir
LIQ_FUND = 0.10             # 10 % da gestao para fundo de liquidez que recompra a <=90 % do NAV e cancela
d_std = DIST.copy()
rev = REV
d_f = d_std + (G_MGMT - MGMT_FOUNDER) * rev * (np.arange(NLIFE) < 5)
# bonus: investidor paga 1,000 e recebe 1,015 cotas (pago pela plataforma com a taxa de estruturacao)
irr_founder = irr(np.r_[-CAPT_PER_MWP / (1 + BONUS), d_f])
# fundo de liquidez: recompra a 90 % do NAV(16 %) e cancela -> ganho dos remanescentes = desconto + rebate
d_liq = d_f + LIQ_FUND * G_MGMT * rev / 0.90
irr_founder_liq = irr(np.r_[-CAPT_PER_MWP / (1 + BONUS), d_liq])
# reinvestimento automatico (DRIP) com desconto de fidelidade: rendimentos dos 10 primeiros anos
# reinvestidos em novas cotas com estruturacao 2 % (vs 4 %): o desconto aumenta as cotas compradas em ~2,1 %
irr_late = irr(np.r_[-CAPT_PER_MWP, DIST + LIQ_FUND * G_MGMT * rev / 0.90])
irr_late_noliq = IRR_BASE
print(f"  TIR fundador (bonus 1,5 % + gestao 6,5 % por 5a): {irr_founder*100:.2f} %  (+{(irr_founder-IRR_BASE)*1e4:.0f} bp)")
print(f"  TIR fundador + fundo de liquidez (10 % da gestao, recompra a 90 % NAV): {irr_founder_liq*100:.2f} % (+{(irr_founder_liq-IRR_BASE)*1e4:.0f} bp)")
print(f"  TIR investidor tardio (termos padrao + fundo de liquidez): {irr_late*100:.2f} % | sem fundo {irr_late_noliq*100:.2f} %")

def drip_moic(disc):
    """10 anos de rendimentos reinvestidos em novas ofertas com estruturacao 4 % - disc; MOIC em caixa ate o ano 25."""
    hold = np.zeros(NLIFE + 10); hold_units = [(0, 1.0)]  # (ano de inicio, unidades de MWp-equivalente / captacao)
    cash = np.zeros(NLIFE + 10)
    units = [(0, 1.0 / CAPT_PER_MWP * 1000)]
    for t in range(1, 26):
        inc = sum(u * DIST[t - s - 1] for s, u in units if 0 <= t - s - 1 < NLIFE)
        if t <= 10:
            price = CAPT_PER_MWP * (1 + IPCA) ** t * (1 - 0.04) / (1 - (0.04 - disc))
            units.append((t, inc / price))
        else:
            cash[t] = inc
    # valor residual das cotas compradas (fluxos restantes descontados a 16 %)
    resid = sum(u * pv(DIST[max(0, 25 - s):], 0.16) for s, u in units)
    return (cash.sum() + resid) / 1000
print(f"  DRIP 10a (R$1.000 iniciais, valor em caixa anos 11-25 + residual a 16 %): sem desconto {drip_moic(0.0):.2f}x | com fidelidade (-2 p.p.) {drip_moic(LOYAL_DISC):.2f}x")

pb = plat["base"]
cost_bonus = BONUS * min(FOUNDER_MWP, pb["aum"][-1]) * CAPT_PER_MWP / (1 + BONUS)
cost_mgmt = sum((G_MGMT - MGMT_FOUNDER) * rev[k] * FOUNDER_MWP for k in range(5))
liq_cash = LIQ_FUND * pb["mgmt"]
print(f"  Custo para a plataforma (base): bonus R$ {cost_bonus/1e6:.2f} mi + gestao reduzida R$ {cost_mgmt/1e6:.2f} mi + fundo de liquidez R$ {liq_cash.sum()/1e6:.2f} mi (10a)"
      f" vs lucro liq. acumulado R$ {pb['net'].sum()/1e6:.2f} mi")
# quantas cotas o fundo de liquidez absorve
nav16 = pv(DIST[3:], 0.16)
print(f"  Fundo de liquidez absorve ~{liq_cash[-1]/(0.9*nav16)*100/pb['op_mwp'][-1]:.2f} % do estoque operacional por ano (ano10)"
      f" -> piso de liquidez, nao motor de preco")

# ================================================================== 5b. VARIANTE B' e CUSTO POR ARQUITETURA
print("\n" + "=" * 78)
print("B') AFR com recompra = 20 % da taxa de GESTAO, so quando o lucro liquido do ano anterior > 0")
for name in SCEN:
    p = plat[name]
    gate = np.r_[0.0, (p["net"][:-1] > 0).astype(float)]
    bbp = 0.20 * p["mgmt"] * gate
    v_t, S_t, burned_t = afr_path(bbp + 1e-6, circ)
    print(f"  {name:10s} recompra acum. R$ {bbp.sum()/1e6:6.2f} mi | 1o ano com recompra {next((2027+t for t in range(YEARS) if bbp[t]>0), None)}"
          f" | valor justo/token ano0 R$ {v_t[0]:.4f} | TIR seed {((v_t[-1]/P_SEED)**0.1-1)*100:5.1f} % | dependencia de dinheiro novo 0 %")
print("\nCUSTO/IMPACTO POR ARQUITETURA (cenario base, 10 anos, R$ mi)")
pb = plat["base"]
bbB = afr["base"]["bb"]
print(f"  Plataforma sem mecanismo: lucro liq. acum. {pb['net'].sum()/1e6:6.2f}")
print(f"  A (20 % gestao -> recompra+cancelamento): custo {0.20*pb['mgmt'].sum()/1e6:6.2f} -> lucro {pb['net'].sum()/1e6-0.20*pb['mgmt'].sum()/1e6:6.2f}")
print(f"  B (15 % taxas brutas -> buyback AFR)     : custo {bbB.sum()/1e6:6.2f} -> lucro {(pb['net'].sum()-bbB.sum())/1e6:6.2f}"
      f" (+ venda de tokens seed/publico R$ {(0.10*S0*P_SEED+0.10*S0*P_PUB)/1e6:.1f} mi de caixa para a empresa)")
costC = cost_bonus + cost_mgmt
print(f"  C (bonus fundador + gestao 6,5 % 5a)     : custo {costC/1e6:6.2f} -> lucro {(pb['net'].sum()-costC)/1e6:6.2f}"
      f"; fundo de liquidez (10 % gestao, {liq_cash.sum()/1e6:.2f}) compra cotas a <=90 % NAV e as MANTEM -> ativo, nao despesa")
print(f"  C: bonus fundador = {BONUS/S_FEE*100:.0f} % da estruturacao da coorte fundadora; desconto de fidelidade de 2 p.p. no reinvestimento"
      f" ~ CAC+KYC evitado ({PER_INVESTOR/TICKET*100:.2f} % do ticket)")
# re-rating por liquidez: ganho de quem ja esta dentro quando o mercado secundario reduz o premio de iliquidez
for r1 in [0.18, 0.16]:
    print(f"  Re-rating por liquidez/de-risking (r {IRR_BASE*100:.1f} % -> {r1*100:.0f} %): NAV de cota de R$1.000 no ano 2 = R$ {nav_per_1000(2, r1):.0f}")

# ================================================================== 6. SENSIBILIDADE (tornado: valor AFR ano0 e TIR da cota)
print("\n" + "=" * 78)
print("SENSIBILIDADE")
def afr_v0(m0=8, g=0.25, gen=0.97, dflt=0.02, bbp=BB_B, r=R_TOK, mg=G_MGMT):
    p = platform_path(mwp_series(m0, g), gen, dflt, mgmt_rate=mg)
    v, _, _ = afr_path(bbp * p["fees"], circ, r=r)
    return v[0]
base_v = afr_v0()
tor = [("Crescimento captacao 10 %/40 %", afr_v0(g=0.10), afr_v0(g=0.40)),
       ("MWp ano1 4/15", afr_v0(m0=4), afr_v0(m0=15)),
       ("Taxa de desconto 40 %/20 %", afr_v0(r=0.40), afr_v0(r=0.20)),
       ("% recompra 10 %/25 %", afr_v0(bbp=0.10), afr_v0(bbp=0.25)),
       ("Geracao P90 (0,91)/P50 (1,0)", afr_v0(gen=0.91), afr_v0(gen=1.0)),
       ("Gestao 6 %/10 %", afr_v0(mg=0.06), afr_v0(mg=0.10))]
for n, lo, hi in tor:
    print(f"  AFR valor ano0 | {n:32s}: R$ {lo:.3f} .. R$ {hi:.3f} (base {base_v:.3f})")
for gl, gv in [("P90 0,91", 0.91), ("0,95", 0.95), ("P50 1,00", 1.0), ("1,05", 1.05)]:
    for dl in [0.0, 0.05]:
        print(f"  TIR cota | geracao {gl:8s} inadimpl. extra {dl*100:.0f} %: {irr(np.r_[-CAPT_PER_MWP, plant_dist(gv, dl)[0]])*100:5.1f} %")

# ================================================================== 7. GRAFICOS
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
plt.rcParams.update({"font.size": 10, "axes.spines.top": False, "axes.spines.right": False})
yrs = np.arange(2027, 2027 + YEARS)
C1, C2, C3, GR = "#2a6f97", "#e09f3e", "#9e2a2b", "#8d99ae"

fig, ax = plt.subplots(1, 2, figsize=(12, 4.6))
for k, a, lab in [("aum", ax[0], "Carteira sob gestao (MWp)"), ("net", ax[1], "Lucro liquido da plataforma (R$ mi)")]:
    div = 1 if k == "aum" else 1e6
    p10, p50, p90 = q(MC[k]) / div
    a.fill_between(yrs, p10, p90, color=C1, alpha=0.18, label="Monte Carlo P10-P90")
    a.plot(yrs, p50, color=C1, lw=2, label="MC P50")
    for nm_, c in [("pessimista", C3), ("otimista", C2)]:
        a.plot(yrs, plat[nm_][k] / div, color=c, lw=1.2, ls="--", label=nm_)
    a.set_title(lab); a.axhline(0, color=GR, lw=0.8)
ax[0].legend(frameon=False, fontsize=8)
fig.suptitle("Aferi - projecao da plataforma 2027-2036 (10.000 trajetorias; valores projetados)")
fig.tight_layout(); f1 = os.path.join(OUT, "fig1_plataforma_mc.png"); fig.savefig(f1, dpi=140); plt.close(fig)

fig, ax = plt.subplots(1, 2, figsize=(12, 4.6))
for nm_, c in [("pessimista", C3), ("base", C1), ("otimista", C2)]:
    ax[0].plot(np.arange(2026, 2027 + YEARS), afr[nm_]["v"], color=c, lw=2, label=f"valor justo - {nm_}")
ax[0].plot(np.arange(2026, 2027 + YEARS), afr["base"]["v"] * hype, color=GR, ls=":", lw=2, label="preco c/ premio especulativo (base)")
ax[0].axhline(P_SEED, color="k", lw=0.8, ls="--"); ax[0].text(2026.1, P_SEED * 1.04, "preco seed", fontsize=8)
ax[0].axhline(P_PUB, color="k", lw=0.8, ls="-."); ax[0].text(2026.1, P_PUB * 1.04, "preco oferta publica", fontsize=8)
ax[0].set_title("B) AFR: valor fundamental por token (R$)"); ax[0].legend(frameon=False, fontsize=8)
ax[1].hist(VB, bins=80, color=C1, alpha=0.8)
ax[1].axvline(P_SEED, color="k", ls="--"); ax[1].axvline(P_PUB, color="k", ls="-.")
ax[1].set_title(f"B) MC: valor justo AFR no lancamento (P(< oferta publica) = {np.mean(VB<P_PUB)*100:.0f} %)")
ax[1].set_xlabel("R$ por token")
fig.tight_layout(); f2 = os.path.join(OUT, "fig2_afr_valor.png"); fig.savefig(f2, dpi=140); plt.close(fig)

fig, ax = plt.subplots(1, 2, figsize=(12, 4.6))
labels = ["Cota\npadrao", "A) recompra\n20 % gestao", "C)\nfundador", "C) fundador\n+ liquidez", "C) tardio\n+ liquidez"]
vals = [IRR_BASE, irr_A, irr_founder, irr_founder_liq, irr_late]
ax[0].bar(labels, np.array(vals) * 100, color=[GR, C1, C2, C2, C1])
for i, v in enumerate(vals): ax[0].text(i, v * 100 + 0.2, f"{v*100:.1f}", ha="center", fontsize=9)
ax[0].tick_params(axis="x", labelsize=8); ax[0].set_ylim(min(vals) * 100 - 3, max(vals) * 100 + 2); ax[0].set_title("TIR nominal projetada do cotista (P50, 25 anos, %)")
names = [t[0] for t in tor]
lo = np.array([t[1] for t in tor]) - base_v; hi = np.array([t[2] for t in tor]) - base_v
order = np.argsort(np.abs(hi - lo))
ax[1].barh(np.array(names)[order], lo[order], color=C3, alpha=0.8, label="baixo")
ax[1].barh(np.array(names)[order], hi[order], color=C1, alpha=0.8, label="alto")
ax[1].axvline(0, color="k", lw=0.8); ax[1].set_title(f"B) Sensibilidade do valor AFR ano0 (base R$ {base_v:.3f})")
ax[1].legend(frameon=False, fontsize=8)
fig.tight_layout(); f3 = os.path.join(OUT, "fig3_tir_e_sensibilidade.png"); fig.savefig(f3, dpi=140); plt.close(fig)
print("\nGraficos:", f1, f2, f3, sep="\n  ")
