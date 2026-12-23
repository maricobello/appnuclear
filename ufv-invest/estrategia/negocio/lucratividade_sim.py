#!/usr/bin/env python3
"""
Aferi Capital - o modelo de negocio e lucrativo? Quanto pode render?  (horizonte 2027-2036)

Reprodutivel: `python3 lucratividade_sim.py` (numpy + matplotlib, < 30 s). Gera
lucratividade_output.txt e fig*.png nesta pasta.

Base economica da usina: fluxo POR MWp extraido do modelo do site (prontuario/modelo.ts aplicado as 7
usinas do catalogo -> ../tokenomics/plants_model.json; 17,28 MWp, captacao R$ 4,09 mi/MWp).
Custos da plataforma: premissas.ts (versao "site") e uma versao "realista" com premissas proprias,
TODAS marcadas como ESTIMATIVA no lucratividade.md. Nada aqui e promessa de retorno: tudo e projetado.

Variantes de modelo de negocio:
  A_site  marketplace atual com os custos do site (CAC R$ 150, ticket R$ 10 mil, fixo R$ 1,3 mi)
  A       marketplace atual (4 % estruturacao + 8 % da receita) com custos realistas
  A2      marketplace com tabela rebalanceada (5 % + 8 % + 15 % de performance acima de IPCA+8 %)
  B       A + desenvolvedor/gestor de EPC (margem de desenvolvimento no proprio pipeline)
  C       B + veiculo de escala (fundo listado: FII/FIP-IE/FI-Infra) a partir de 2029
  D       A + gestao de assinantes GD para usinas de terceiros
  E       A + SaaS de tokenizacao white-label
  F       A + coinvestimento de 5 % + performance de 20 % acima de IPCA+8 %
  R       recomendado: A2 + B + C + coinvestimento de 3 %
"""
import json, os, sys, time
import numpy as np

T0 = time.time()
HERE = os.path.dirname(os.path.abspath(__file__))
OUTTXT = os.path.join(HERE, "lucratividade_output.txt")
_lines = []
def out(s=""):
    _lines.append(s); print(s)

# =============================================================== 1. BASE DA USINA (por MWp)
D = json.load(open(os.path.join(HERE, "..", "tokenomics", "plants_model.json")))
MWP_CAT = sum(p["dcKWp"] for p in D.values()) / 1000
CAPEX_MWP = sum(p["capex"] for p in D.values()) / MWP_CAT              # R$ 3,93 mi/MWp (custo fisico p/ a SPE)
RAISE_MWP = sum(p["investment"] for p in D.values()) / MWP_CAT          # R$ 4,09 mi/MWp com estruturacao 4 %
REV = np.sum([p["revenue"] for p in D.values()], axis=0) / MWP_CAT      # receita da SPE por ano de operacao
MGMT = np.sum([p["mgmt"] for p in D.values()], axis=0) / MWP_CAT
DIST = np.sum([p["dist"] for p in D.values()], axis=0) / MWP_CAT
TAX_SPE = 0.1133
FIXED = REV - MGMT - DIST - TAX_SPE * REV                               # O&M + seguro + arrendamento + reposicao
NLIFE = len(REV)
K = np.arange(NLIFE)
IPCA = 0.035                                                            # premissa do modelo do site (IPCA LP)
YEARS = 10
Y0 = 2027
CAL = np.arange(Y0, Y0 + YEARS)

def irr(flows):
    flows = np.asarray(flows, float)
    f = lambda r: np.sum(flows / (1 + r) ** np.arange(len(flows)))
    lo, hi = -0.9, 2.0
    if f(lo) * f(hi) > 0: return np.nan
    for _ in range(120):
        mid = (lo + hi) / 2
        if f(lo) * f(mid) <= 0: hi = mid
        else: lo = mid
    return (lo + hi) / 2

def pv(flows, r, start=1):
    t = np.arange(start, start + len(flows))
    return float(np.sum(np.asarray(flows) / (1 + r) ** t))

def plant_vectors(gen, dflt, s=0.04, g=0.08, c=0.0, h_real=0.08, capex_add_wp=0.0, upfront_extra=0.0,
                  nav_fee=0.0, ops_in_plant=0.0):
    """Cascata da SPE por MWp, vetorizada em trajetorias (gen, dflt: arrays (N,)).
    s: estruturacao (% da captacao); g: gestao (% da receita); c: performance acima do hurdle IPCA+h_real
    (com deficit acumulado, igual ao modelo.ts); capex_add_wp: R$/Wp somados ao preco da usina (negativo =
    desconto repassado ao cotista); upfront_extra: custo de distribuicao do fundo (% da captacao);
    nav_fee: taxa anual sobre o capital (fundo); ops_in_plant: gestao de assinantes paga pela SPE (% receita)."""
    gen = np.atleast_1d(gen).astype(float)[:, None]; dflt = np.atleast_1d(dflt).astype(float)[:, None]
    capex = CAPEX_MWP + capex_add_wp * 1e6
    raise_ = capex / (1 - s - upfront_extra)
    rev = REV[None, :] * gen * (1 - dflt)
    mg = g * rev
    navf = nav_fee * raise_ * (1 + IPCA) ** K[None, :]
    cash = rev * (1 - g - TAX_SPE - ops_in_plant) - FIXED[None, :] - navf
    perf = np.zeros_like(cash)
    if c > 0:
        h1 = ((1 + h_real) * (1 + IPCA) - 1) * raise_
        deficit = np.zeros(cash.shape[0])
        for k in range(NLIFE):
            hk = h1 * (1 + IPCA) ** k
            exc = cash[:, k] - hk - deficit
            perf[:, k] = c * np.maximum(0, exc)
            deficit = np.maximum(0, deficit + hk - cash[:, k])
    dist = cash - perf
    return dict(raise_=raise_, rev=rev, mgmt=mg, perf=perf, navfee=navf, dist=dist, struct=s * raise_,
                upfront=upfront_extra * raise_)

def investor_irr(**kw):
    gen = kw.pop("gen", 1.0) * kw.pop("gen_mult", 1.0); dflt = kw.pop("dflt", 0.0)
    v = plant_vectors(gen, dflt, **kw)
    return irr(np.r_[-v["raise_"], v["dist"][0]])

# =============================================================== 2. PREMISSAS DA PLATAFORMA
BASE = dict(
    # tabela de taxas (crowd)
    s=0.04, g=0.08, c=0.0, h_real=0.08, origination=0.0,
    # crescimento (MWp captados por ano no crowdfunding)
    m0=6.0, growth=0.25, stall_year=None, stall_mult=0.3,
    # custo de aquisicao e captacao
    cac=400.0, kyc=35.0, ticket=7000.0, repeat_share=0.35, repeat_cost=60.0, reinvest=0.15,
    reinvest_cost_pct=0.003, service_per_investor=15.0,
    # ofertas e SPE
    mwp_per_offer=3.0, per_offer=150_000.0, fail_rate=0.10, spe_ops=0.03, spe_fixed=36_000.0,
    # estrutura fixa
    fixed0=2_000_000.0, staff_step=400_000.0, step_mwp=50.0, free_mwp=30.0,
    # tributos da plataforma
    presumido=0.1953, real_turnover=0.12, ir_cs=0.34, tax_extra=0.0,
    # geracao/inadimplencia extra (sobre os 6 % ja no modelo)
    gen=0.97, dflt=0.02,
    # B) desenvolvimento proprio
    dev=False, dev_margin_wp=0.50, dev_pre_wp=0.06, dev_cost_wp=0.07, dev_tax=0.24, dev_share=(0.3, 0.5, 0.7),
    dev_cap=(5, 10, 18, 26, 35, 45, 55, 65, 75, 85), dev_team=800_000.0, dev_team_step=350_000.0,
    capex_add_wp=0.0,
    # C) veiculo de escala (fundo)
    fund=False, fund_start=2029, f0=12.0, fgrowth=0.20, fund_nav_fee=0.011, fund_acq=0.015,
    fund_dist=0.025, fund_ops=0.03, fund_offer_cost=800_000.0, fund_mwp_per_offer=25.0, gestora_fixed=1_200_000.0,
    # D) gestao de assinantes para terceiros
    gd3=False, gd3_m0=10.0, gd3_growth=0.40, gd3_fee=0.06, gd3_cost=0.035, gd3_team=400_000.0,
    # E) SaaS
    saas=False, saas_clients=(1, 3, 5, 7, 8, 9, 10, 11, 12, 12), saas_price=180_000.0, saas_setup=60_000.0,
    saas_cogs=0.25, saas_team=600_000.0,
    # F) coinvestimento
    coinv=0.0,
)
VARIANTS = {
    "A_site": dict(cac=150.0, ticket=10_000.0, fixed0=1_300_000.0, staff_step=600_000.0, repeat_share=0.0,
                   reinvest=0.0, service_per_investor=0.0, fail_rate=0.0, spe_fixed=30_000.0, mwp_per_offer=2.5,
                   m0=8.0, growth=0.25),
    "A": dict(),
    "A2": dict(s=0.05, c=0.15),
    "B": dict(dev=True),
    "C": dict(dev=True, fund=True),
    "D": dict(gd3=True),
    "E": dict(saas=True),
    "F": dict(coinv=0.05, c=0.20),
    "R": dict(s=0.05, c=0.15, dev=True, fund=True, coinv=0.03),
}
LABEL = {"A_site": "A (custos do site)", "A": "A marketplace atual", "A2": "A2 tabela rebalanceada",
         "B": "B + desenvolvedor", "C": "C + fundo de escala", "D": "D + gestao GD 3os",
         "E": "E + SaaS white-label", "F": "F + coinvest./promote", "R": "R recomendado", "A_cacsite": "A c/ CAC e ticket do site"}

def P(name, **over):
    p = dict(BASE); p.update(VARIANTS[name]); p.update(over); return p

# =============================================================== 3. MOTOR DA PLATAFORMA (vetorizado)
def as_col(x, N):
    a = np.asarray(x, float)
    return np.broadcast_to(a.reshape(-1) if a.ndim else a, (N,)).astype(float)

def simulate(p, N=1, new_mwp=None, fund_mwp=None):
    """Projeta a plataforma ano a ano. Coorte captada no ano t opera a partir de t+1 (1 ano de obra).
    Parametros podem ser escalares ou arrays (N,) (Monte Carlo)."""
    T = YEARS
    col = lambda k: as_col(p[k], N)
    infl = (1 + IPCA) ** np.arange(T)
    gen, dflt = col("gen"), col("dflt")
    if new_mwp is None:
        new_mwp = (col("m0")[:, None] * (1 + col("growth")[:, None]) ** np.arange(T)[None, :])
        if p["stall_year"] is not None:
            new_mwp[:, int(p["stall_year"]) - Y0:] *= p["stall_mult"]
    if fund_mwp is None:
        fund_mwp = np.zeros((N, T))
        if p["fund"]:
            fs = col("fund_start")
            for t in range(T):
                age = Y0 + t - fs
                on = age >= 0
                fund_mwp[:, t] = np.where(on, col("f0") * (1 + col("fgrowth")) ** np.maximum(age, 0), 0.0)
    v = plant_vectors(gen, dflt, s=p["s"], g=p["g"], c=p["c"], h_real=p["h_real"], capex_add_wp=p["capex_add_wp"])
    vf = plant_vectors(gen, dflt, s=p["fund_acq"], g=0.0, upfront_extra=p["fund_dist"], nav_fee=p["fund_nav_fee"],
                       ops_in_plant=p["fund_ops"], capex_add_wp=p["capex_add_wp"])
    Z = lambda: np.zeros((N, T))
    r = {k: Z() for k in ["struct", "orig", "mgmt", "perf", "fund_fee", "fund_acq", "gd3_rev", "saas_rev",
                          "c_offer", "c_acq", "c_service", "c_spe", "c_fixed", "c_fund", "c_gd3", "c_saas",
                          "tax", "dev_net", "dev_tax", "coinv_div", "coinv_out", "net", "cash", "aum", "raise",
                          "raise_fund", "op_rev_crowd", "investors", "dev_mw"]}
    cac, kyc, ticket = col("cac"), col("kyc"), col("ticket")
    def dev_mw(t):
        sh = p["dev_share"][min(t, len(p["dev_share"]) - 1)]
        return np.minimum(sh * (new_mwp[:, t] + fund_mwp[:, t]), p["dev_cap"][min(t, len(p["dev_cap"]) - 1)])
    dist_prev = np.zeros(N)
    investors_cum = np.zeros(N)
    loss_cf = np.zeros(N)
    aum = np.zeros(N)
    n_spe = np.zeros(N)
    for t in range(T):
        # ---------------- captacao do ano (crowd)
        m = new_mwp[:, t]
        R = m * v["raise_"] * infl[t]
        r["raise"][:, t] = R
        r["struct"][:, t] = p["s"] * R
        n_off = m / p["mwp_per_offer"]
        r["orig"][:, t] = p["origination"] * n_off * infl[t]
        reinv = np.minimum(R, col("reinvest") * dist_prev)
        rest = R - reinv
        rep = min(1.0, t / 3) * col("repeat_share") * rest
        new = rest - rep
        n_new = new / ticket
        investors_cum += n_new
        acq = n_new * (cac + kyc) + rep / ticket * p["repeat_cost"] + reinv * p["reinvest_cost_pct"]
        offer = n_off * p["per_offer"] * infl[t]
        fail = p["fail_rate"] / (1 - p["fail_rate"]) * n_off * (0.6 * p["per_offer"] * infl[t] + 0.3 * (acq / np.maximum(n_off, 1e-9)))
        r["c_acq"][:, t] = acq * infl[t] ** 0.5
        r["c_offer"][:, t] = offer + fail
        r["c_service"][:, t] = investors_cum * p["service_per_investor"] * infl[t]
        r["investors"][:, t] = investors_cum
        # ---------------- fundo (escala)
        fm = fund_mwp[:, t]
        RF = fm * vf["raise_"] * infl[t]
        r["raise_fund"][:, t] = RF
        r["fund_acq"][:, t] = p["fund_acq"] * RF
        n_foff = np.ceil(fm / p["fund_mwp_per_offer"] - 1e-9)
        # ---------------- coortes em operacao
        dist_now = np.zeros(N)
        for c in range(t):
            k = t - c - 1
            if k >= NLIFE: continue
            sc = new_mwp[:, c] * infl[c]
            r["mgmt"][:, t] += sc * v["mgmt"][:, k]
            r["perf"][:, t] += sc * v["perf"][:, k]
            r["op_rev_crowd"][:, t] += sc * v["rev"][:, k]
            dist_now += sc * v["dist"][:, k]
            scf = fund_mwp[:, c] * infl[c]
            r["fund_fee"][:, t] += scf * vf["navfee"][:, k]
            r["coinv_div"][:, t] += p["coinv"] * sc * v["dist"][:, k]
        dist_prev = dist_now * (1 - p["coinv"])
        r["coinv_out"][:, t] = p["coinv"] * R
        aum = aum + m + fm
        r["aum"][:, t] = aum
        n_spe += n_off
        op_spe = np.maximum(0, n_spe - n_off)
        r["c_spe"][:, t] = p["spe_ops"] * r["op_rev_crowd"][:, t] + p["spe_fixed"] * op_spe * infl[t]
        steps = np.maximum(0.0, aum - p["free_mwp"]) / p["step_mwp"]
        fixed = (col("fixed0") + p["staff_step"] * steps) * infl[t]
        if p["dev"]: fixed = fixed + p["dev_team"] * infl[t]
        r["c_fixed"][:, t] = fixed
        if p["fund"]:
            fs = col("fund_start")
            r["c_fund"][:, t] = np.where(Y0 + t >= fs - 1, p["gestora_fixed"] * infl[t], 0.0) + n_foff * p["fund_offer_cost"] * infl[t]
        # ---------------- D) gestao de assinantes de terceiros
        if p["gd3"] and t >= 1:
            mw3 = p["gd3_m0"] * (1 + p["gd3_growth"]) ** (t - 1)
            rev3 = mw3 * REV[2] * infl[t]
            r["gd3_rev"][:, t] = p["gd3_fee"] * rev3
            r["c_gd3"][:, t] = p["gd3_cost"] * rev3 + p["gd3_team"] * infl[t]
        # ---------------- E) SaaS
        if p["saas"]:
            ncl = p["saas_clients"][t]; prev = p["saas_clients"][t - 1] if t else 0
            r["saas_rev"][:, t] = (ncl * p["saas_price"] + max(0, ncl - prev) * p["saas_setup"]) * infl[t]
            r["c_saas"][:, t] = p["saas_cogs"] * r["saas_rev"][:, t] + p["saas_team"] * infl[t]
        # ---------------- B) margem de desenvolvimento (proprio pipeline; crowd + fundo)
        if p["dev"]:
            mw_dev = dev_mw(t)
            gross = mw_dev * col("dev_margin_wp") * 1e6 * infl[t]
            cost = mw_dev * p["dev_cost_wp"] * 1e6 * infl[t]
            # pre-desenvolvimento (estudos, pedidos de acesso, opcoes de terra, projetos que morrem) pago 1 ano antes
            nxt = dev_mw(t + 1) if t + 1 < T else mw_dev * (1 + col("growth"))
            pre_dev = (nxt + (mw_dev if t == 0 else 0)) * p["dev_pre_wp"] * 1e6 * infl[t]
            pre = gross - cost - pre_dev
            r["dev_tax"][:, t] = p["dev_tax"] * np.maximum(pre, 0)
            r["dev_net"][:, t] = pre - r["dev_tax"][:, t]
            r["dev_mw"][:, t] = mw_dev
            r["c_fixed"][:, t] += p["dev_team_step"] * np.maximum(0, mw_dev - 10) / 10 * infl[t]
        # ---------------- tributos sobre servicos (escolha anual Presumido x Real)
        serv = (r["struct"][:, t] + r["orig"][:, t] + r["mgmt"][:, t] + r["perf"][:, t] + r["fund_fee"][:, t]
                + r["fund_acq"][:, t] + r["gd3_rev"][:, t] + r["saas_rev"][:, t])
        costs = (r["c_offer"][:, t] + r["c_acq"][:, t] + r["c_service"][:, t] + r["c_spe"][:, t] + r["c_fixed"][:, t]
                 + r["c_fund"][:, t] + r["c_gd3"][:, t] + r["c_saas"][:, t])
        lc224 = 0.1088 * 0.10 * np.maximum(0, serv - 5e6)          # LC 224/2025: +10 % na presuncao acima de R$ 5 mi
        tax_pres = (p["presumido"] + p["tax_extra"]) * serv + lc224
        pre_ir = serv * (1 - p["real_turnover"] - p["tax_extra"]) - costs
        use = np.minimum(loss_cf, 0.30 * np.maximum(pre_ir, 0))
        tax_real = (p["real_turnover"] + p["tax_extra"]) * serv + p["ir_cs"] * np.maximum(0, pre_ir - use)
        choose_real = tax_real <= tax_pres
        r["tax"][:, t] = np.where(choose_real, tax_real, tax_pres)
        loss_cf = np.where(choose_real, loss_cf - use + np.maximum(0, -pre_ir), loss_cf)
        r["net"][:, t] = serv - costs - r["tax"][:, t] + r["dev_net"][:, t] + r["coinv_div"][:, t]
        r["cash"][:, t] = r["net"][:, t] - r["coinv_out"][:, t]
    r["serv"] = (r["struct"] + r["orig"] + r["mgmt"] + r["perf"] + r["fund_fee"] + r["fund_acq"] + r["gd3_rev"] + r["saas_rev"])
    r["costs"] = (r["c_offer"] + r["c_acq"] + r["c_service"] + r["c_spe"] + r["c_fixed"] + r["c_fund"] + r["c_gd3"] + r["c_saas"])
    r["cumcash"] = np.cumsum(r["cash"], axis=1)
    r["peak_burn"] = -np.minimum(0, r["cumcash"].min(axis=1))
    # participacao propria: valor da posicao no ano 10 (fluxos restantes descontados a 16 %)
    stake = np.zeros(N)
    for c in range(T):
        age = T - c - 1
        rest = v["dist"][:, max(age, 0):]
        dfac = 1.16 ** -np.arange(1, rest.shape[1] + 1)
        stake += p["coinv"] * new_mwp[:, c] * infl[c] * (rest * dfac).sum(axis=1)
    r["stake10"] = stake
    pos = r["net"] > 0
    be = np.full(N, np.nan)
    for i in range(T):
        ok = pos[:, i:].all(axis=1) & np.isnan(be)
        be[ok] = Y0 + i
    r["be_year"] = be
    r["new_mwp"] = new_mwp; r["fund_mwp"] = fund_mwp
    return r

def mi(x): return x / 1e6

# =============================================================== 4. MERCADO / COMPARATIVOS (fontes no .md)
SELIC_NOW = 13.75                       # Copom 09/12/2026 (fonte secundaria)
CDI_PATH = np.array([13.4, 12.0, 10.8, 10.4, 10.2] + [10.0] * 20) / 100  # ESTIMATIVA ancorada no Focus 21/12/2026
NTNB_REAL = 0.0746                      # Tesouro IPCA+ 2035 em 11/12/2026 (agregador)
IPCA_FOCUS_27 = 0.0538
def geo(a): return np.prod(1 + a) ** (1 / len(a)) - 1
CDI10, CDI25 = geo(CDI_PATH[:10]), geo(CDI_PATH)

def cdb_net_equiv(years):
    g = np.prod(1 + CDI_PATH[:years]); return (1 + (g - 1) * 0.85) ** (1 / years) - 1

# =============================================================== 5. SAIDAS
out("=" * 100)
out("AFERI CAPITAL - LUCRATIVIDADE DO MODELO DE NEGOCIO (projetado; premissas em lucratividade.md)")
out("=" * 100)
out(f"Base da usina (catalogo, {MWP_CAT:.2f} MWp): CAPEX R$ {CAPEX_MWP/1e6:.2f} mi/MWp (R$ {CAPEX_MWP/1e6:.2f}/Wp) | captacao R$ {RAISE_MWP/1e6:.3f} mi/MWp"
    f" | receita SPE ano1 R$ {REV[0]/1e3:.0f} mil/MWp ({REV[0]/RAISE_MWP*100:.1f} % da captacao)")
out(f"  OPEX+reposicao ano1 R$ {FIXED[0]/1e3:.0f} mil/MWp | tributos SPE {TAX_SPE*100:.2f} % | distribuicao ano1 R$ {DIST[0]/1e3:.0f} mil/MWp")

# ---- 5.1 TIR do cotista por variante
out("\n[1] TIR NOMINAL DO COTISTA (P50 e estresse P90 + 5 % inadimplencia extra), 25 anos")
inv_cases = [
    ("Tabela atual 4 % + 8 %", dict()),
    ("A2: 5 % + 8 % + 15 % acima de IPCA+8 %", dict(s=0.05, c=0.15)),
    ("Estruturacao 6 % + gestao 10 %", dict(s=0.06, g=0.10)),
    ("F: 4 % + 8 % + 20 % acima de IPCA+8 %", dict(c=0.20)),
    ("B: dev. proprio, mesmo preco da usina", dict()),
    ("B': dev. proprio repassando R$ 0,10/Wp ao cotista", dict(capex_add_wp=-0.10)),
    ("R (crowd): 5 % + 8 % + 15 %/IPCA+8 %", dict(s=0.05, c=0.15)),
    ("R (crowd) repassando R$ 0,10/Wp", dict(s=0.05, c=0.15, capex_add_wp=-0.10)),
    ("C (cotista do fundo): 1,5 % aquis. + 2,5 % distrib. + 1,1 % a.a. + ops 3 %",
     dict(s=0.015, g=0.0, upfront_extra=0.025, nav_fee=0.011, ops_in_plant=0.03)),
    ("Se o CAPEX subir +10 % (tabela atual)", dict(capex_add_wp=0.393)),
    ("Receita -10 % (tarifa ou valoracao ANEEL pos-2029 pior)", dict(gen_mult=0.90)),
    ("Desconto ao assinante 20 % -> 30 % (concorrencia do ACL)", dict(gen_mult=0.875)),
]
IRR_TAB = {}
for lab, kw in inv_cases:
    a = investor_irr(**kw); b = investor_irr(gen=0.91, dflt=0.05, **kw)
    IRR_TAB[lab] = (a, b)
    out(f"  {lab:62s} P50 {a*100:5.1f} % | P90+inad. {b*100:5.1f} % | real P50 {((1+a)/(1+IPCA)-1)*100:5.1f} %")
out(f"\n  Referencias: CDI medio projetado 10a {CDI10*100:.1f} % (25a {CDI25*100:.1f} %); CDB 100 % CDI liquido de IR (10a) "
    f"{cdb_net_equiv(10)*100:.1f} %; NTN-B 2035 IPCA+{NTNB_REAL*100:.2f} % -> nominal {((1+NTNB_REAL)*(1+IPCA)-1)*100:.1f} %"
    f" (liq. IR ~{((1+NTNB_REAL)*(1+IPCA)-1)*0.85*100:.1f} %); SNEL11 DY 12m ~14,4 % isento")
floor = CDI10 + 0.04
out(f"  Trava do site (TIR P50 >= CDI medio + 4 p.p.) = {floor*100:.1f} % | trava proposta: P50 >= 17,5 % e P90+inad. >= 14 %")

# superavit economico por MWp: quanto valor a usina cria acima do que o cotista exige
for req in [0.16, 0.175]:
    v0 = plant_vectors(1.0, 0.0, s=0.0, g=0.0, ops_in_plant=0.03)
    pv_cash = pv(v0["dist"][0], req)
    out(f"  Valor da usina (caixa antes das taxas da plataforma, ja com gestao de assinantes 3 %) descontado a {req*100:.1f} %: R$ {pv_cash/1e6:.2f} mi/MWp vs CAPEX R$ {CAPEX_MWP/1e6:.2f} mi"
        f" -> superavit R$ {(pv_cash-CAPEX_MWP)/1e6:.2f} mi/MWp a dividir entre cotista e plataforma")
v_now = plant_vectors(1.0, 0.0)
pv_fees = 0.04 * RAISE_MWP + pv(v_now["mgmt"][0], 0.16)
out(f"  Tabela atual captura (VP a 16 %, bruto de custos): estruturacao R$ {0.04*RAISE_MWP/1e3:.0f} mil + gestao R$ {pv(v_now['mgmt'][0],0.16)/1e3:.0f} mil"
    f" = R$ {pv_fees/1e6:.2f} mi/MWp")

# ---- 5.2 unit economics por MWp e por R$ 1 mi
out("\n[2] UNIT ECONOMICS - coorte de 1 MWp (tabela atual), valores do 1o ano de operacao; por R$ 1 mi captado entre parenteses")
def unit(p):
    v = plant_vectors(p["gen"], p["dflt"], s=p["s"], g=p["g"], c=p["c"], h_real=p["h_real"])
    R = v["raise_"]; n_inv = R / p["ticket"]
    lines = []
    lines.append(("Receita: estruturacao (sucesso)", p["s"] * R))
    lines.append(("Receita: originacao (patrocinador)", p["origination"] / p["mwp_per_offer"]))
    lines.append(("Custo: oferta (juridico, SPE, DD tecnica, lancamento)", -p["per_offer"] / p["mwp_per_offer"]))
    lines.append(("Custo: ofertas fracassadas (esperado)", -p["fail_rate"] / (1 - p["fail_rate"]) * 0.6 * p["per_offer"] / p["mwp_per_offer"]))
    lines.append((f"Custo: CAC (R$ {p['cac']:.0f}/investidor novo, ticket R$ {p['ticket']:.0f})", -n_inv * p["cac"]))
    lines.append((f"Custo: KYC/PLD (R$ {p['kyc']:.0f}/investidor)", -n_inv * p["kyc"]))
    up_tax = -p["presumido"] * (p["s"] * R + p["origination"] / p["mwp_per_offer"])
    lines.append(("Tributos s/ estruturacao (Presumido 19,5 %)", up_tax))
    up = sum(x for _, x in lines)
    rec = []
    mg = v["mgmt"][0, 2]; rv = v["rev"][0, 2]
    rec.append(("Receita: gestao (8 % da receita da usina)", mg))
    rec.append(("Receita: performance", v["perf"][0, 2]))
    rec.append(("Custo: gestao de assinantes/cobranca (3 % da receita)", -p["spe_ops"] * rv))
    rec.append(("Custo: contabilidade, auditoria e escrituracao da SPE", -p["spe_fixed"] / p["mwp_per_offer"]))
    rec.append(("Custo: atendimento ao investidor", -n_inv * p["service_per_investor"]))
    rec.append(("Tributos s/ gestao (Presumido 19,5 %)", -p["presumido"] * (mg + v["perf"][0, 2])))
    rc = sum(x for _, x in rec)
    return R, lines, up, rec, rc
UNIT = {}
for nm in ["A_site", "A"]:
    p = P(nm)
    R, lines, up, rec, rc = unit(p)
    UNIT[nm] = (R, up, rc, lines, rec)
    out(f"  --- {LABEL[nm]} | captacao R$ {R/1e6:.2f} mi/MWp, {R/p['ticket']:.0f} investidores novos/MWp")
    for l, x in lines: out(f"     {l:62s} R$ {x/1e3:8.1f} mil  ({x/R*1e6/1e3:7.1f} mil)")
    out(f"     {'= CONTRIBUICAO NA CAPTACAO (ano 0)':62s} R$ {up/1e3:8.1f} mil  ({up/R*1e6/1e3:7.1f} mil)")
    for l, x in rec: out(f"     {l:62s} R$ {x/1e3:8.1f} mil/ano ({x/R*1e6/1e3:7.1f} mil)")
    out(f"     {'= CONTRIBUICAO RECORRENTE (ano 3 de operacao)':62s} R$ {rc/1e3:8.1f} mil/ano ({rc/R*1e6/1e3:7.1f} mil)")
    out(f"     payback da coorte para a plataforma: {(-up/rc if up < 0 else 0):.1f} anos de operacao; take rate recorrente liquido {rc/R*100:.2f} % a.a.")
out(f"  CAC por R$ captado: R$ 150/R$ 10 mil = 1,5 %; R$ 400/R$ 7 mil = 5,7 %; R$ 800/R$ 5 mil = 16 % -> o CAC e a variavel que decide o modelo A")

# ---- 5.3 break-even estacionario
out("\n[3] BREAK-EVEN ESTACIONARIO do modelo A (tabela atual): MWp em operacao necessarios para cobrir a estrutura fixa")
out("     (lucro = MWp_op x contrib. recorrente + MWp_novos/ano x contrib. na captacao - fixo; fixo R$ 2,0 mi + R$ 0,4 mi a cada 50 MWp acima de 30)")
hdr = "     CAC/ticket          contrib.capt.  contrib.rec. |  novos/ano:   5 MWp     10 MWp     20 MWp     40 MWp"
out(hdr)
BE_TABLE = {}
for cac, tk in [(150, 10000), (400, 7000), (800, 5000)]:
    p = P("A", cac=cac, ticket=tk)
    R, lines, up, rec, rc = unit(p)
    row = []
    for nw in [5, 10, 20, 40]:
        # resolve AUM: AUM*rc + nw*up = fixed0 + step*max(0,AUM-30)/50
        a = (p["fixed0"] - nw * up - p["staff_step"] * 30 / 50) / (rc - p["staff_step"] / 50)
        a2 = (p["fixed0"] - nw * up) / rc
        A_ = a2 if a2 <= 30 else a
        row.append(A_ if A_ > 0 and rc > p["staff_step"] / 50 else np.inf)
    BE_TABLE[(cac, tk)] = (up, rc, row)
    out(f"     R$ {cac:4d} / R$ {tk:6d}   R$ {up/1e3:7.0f} mil   R$ {rc/1e3:5.1f} mil |  " + "  ".join(f"{x:7.0f} MWp" for x in row))
out("  CAC maximo (R$/investidor novo) para a estruturacao pagar a captacao (contribuicao no ano 0 >= 0):")
for tk in [5000, 7000, 10000]:
    row = []
    for sfee in [0.04, 0.05, 0.06, 0.07]:
        p = P("A", s=sfee, ticket=tk, cac=0.0)
        R, lines, up, rec, rc = unit(p)
        row.append(up / (R / tk))
    out(f"     ticket R$ {tk:6d}: " + " | ".join(f"estrut. {sf} % -> R$ {x:5.0f}" for sf, x in zip([4, 5, 6, 7], row)))
pA = P("A"); _, _, upA, _, rcA = unit(pA)
be10 = BE_TABLE[(400, 7000)][2][1]
out(f"  Leitura: cada MWp em operacao deixa so ~R$ {rcA/1e3:.0f} mil/ano (antes da equipe que cresce com a carteira, ~R$ 8 mil/MWp);"
    f" com CAC realista cada MWp NOVO custa R$ {-upA/1e3:.0f} mil -> crescer piora o caixa e, captando 10 MWp/ano, o break-even exige"
    f" ~{be10:.0f} MWp operando (R$ {be10*RAISE_MWP/1e9:.1f} bi captados)")

# ---- 5.4 cenarios deterministicos por variante
out("\n[4] VARIANTES - cenario base deterministico (6 MWp no 1o ano, +25 %/ano; fundo a partir de 2029 quando aplicavel)")
out("     variante                 MWp ano10  capt.acum.  receita10  lucro10  lucro acum.  pico de caixa neg.  break-even  capital proprio  TIR cotista P50")
DET = {}
inv_irr_var = {"A_site": IRR_TAB["Tabela atual 4 % + 8 %"][0], "A": IRR_TAB["Tabela atual 4 % + 8 %"][0],
               "A2": IRR_TAB["A2: 5 % + 8 % + 15 % acima de IPCA+8 %"][0], "B": IRR_TAB["B: dev. proprio, mesmo preco da usina"][0],
               "C": IRR_TAB["B: dev. proprio, mesmo preco da usina"][0], "D": IRR_TAB["Tabela atual 4 % + 8 %"][0],
               "E": IRR_TAB["Tabela atual 4 % + 8 %"][0], "F": IRR_TAB["F: 4 % + 8 % + 20 % acima de IPCA+8 %"][0],
               "R": IRR_TAB["R (crowd): 5 % + 8 % + 15 %/IPCA+8 %"][0]}
for nm in VARIANTS:
    r = simulate(P(nm))
    DET[nm] = r
    be = r["be_year"][0]
    out(f"     {LABEL[nm]:24s} {r['aum'][0,-1]:7.0f}   R$ {mi(r['raise'][0].sum()+r['raise_fund'][0].sum()):7.0f}   R$ {mi(r['serv'][0,-1]+r['dev_net'][0,-1]+r['dev_tax'][0,-1]):6.1f}"
        f"   R$ {mi(r['net'][0,-1]):6.2f}   R$ {mi(r['net'][0].sum()):7.2f}     R$ {mi(r['peak_burn'][0]):6.2f}        {('%d' % be) if be==be else 'nao':>5s}"
        f"      R$ {mi(r['coinv_out'][0].sum()):5.1f}       {inv_irr_var[nm]*100:5.1f} %")
rR = DET["R"]
out("\n     Detalhe R (recomendado), R$ mi:")
out("     ano    novosMWp fundoMWp  estrut. gestao perf. fundo dev.liq  coinv  custos  tribut.  lucro  caixa acum.")
for t in range(YEARS):
    out(f"     {CAL[t]}  {rR['new_mwp'][0,t]:7.1f} {rR['fund_mwp'][0,t]:7.1f}   {mi(rR['struct'][0,t]):5.2f}  {mi(rR['mgmt'][0,t]):5.2f} {mi(rR['perf'][0,t]):5.2f}"
        f" {mi(rR['fund_fee'][0,t]+rR['fund_acq'][0,t]):5.2f}  {mi(rR['dev_net'][0,t]):5.2f}  {mi(rR['coinv_div'][0,t]):5.2f}  {mi(rR['costs'][0,t]):6.2f}"
        f"  {mi(rR['tax'][0,t]+rR['dev_tax'][0,t]):5.2f}  {mi(rR['net'][0,t]):6.2f}  {mi(rR['cumcash'][0,t]):7.2f}")
rA = DET["A"]
out("\n     Detalhe A (marketplace atual, custos realistas), R$ mi:")
out("     ano    novosMWp  estrut. gestao  aquisicao  ofertas  SPE   fixo  tribut.  lucro  caixa acum.")
for t in range(YEARS):
    out(f"     {CAL[t]}  {rA['new_mwp'][0,t]:7.1f}   {mi(rA['struct'][0,t]):5.2f}  {mi(rA['mgmt'][0,t]):5.2f}   {mi(rA['c_acq'][0,t]):5.2f}    {mi(rA['c_offer'][0,t]):5.2f}  {mi(rA['c_spe'][0,t]):4.2f}  {mi(rA['c_fixed'][0,t]):4.2f}"
        f"   {mi(rA['tax'][0,t]):5.2f}  {mi(rA['net'][0,t]):6.2f}  {mi(rA['cumcash'][0,t]):7.2f}")

# ---- 5.5 unit economics por variante (ano 10, base)
out("\n[5] MARGEM E INTENSIDADE DE CAPITAL POR LINHA DE NEGOCIO (base, ano 10 / acumulado)")
rB, rC, rD, rE, rF = DET["B"], DET["C"], DET["D"], DET["E"], DET["F"]
dev_wp_net = (BASE["dev_margin_wp"] - BASE["dev_cost_wp"]) * (1 - BASE["dev_tax"])
out(f"  (b) desenvolvimento: margem bruta R$ {BASE['dev_margin_wp']:.2f}/Wp - custos R$ {BASE['dev_cost_wp']:.2f}/Wp - IR {BASE['dev_tax']*100:.0f} %"
    f" = R$ {dev_wp_net:.2f}/Wp liquido = R$ {dev_wp_net*1e3:.0f} mil/MWp vs estruturacao liquida R$ {0.04*RAISE_MWP*(1-0.1953)/1e3:.0f} mil/MWp")
out(f"      B - A: lucro acumulado 10a {mi(rB['net'][0].sum()-rA['net'][0].sum()):+.1f} mi; lucro ano10 {mi(rB['net'][0,-1]-rA['net'][0,-1]):+.2f} mi")
out(f"  (c) fundo: taxa 1,1 % a.a. do capital + 1,5 % de aquisicao; MWp no fundo ano10 {rC['fund_mwp'][0].sum():.0f};"
    f" receita do fundo ano10 R$ {mi(rC['fund_fee'][0,-1]+rC['fund_acq'][0,-1]):.2f} mi; C - B lucro ano10 {mi(rC['net'][0,-1]-rB['net'][0,-1]):+.2f} mi, acumulado {mi(rC['net'][0].sum()-rB['net'][0].sum()):+.1f} mi")
out(f"  (d) gestao GD de terceiros: margem {(BASE['gd3_fee']-BASE['gd3_cost'])*100:.1f} % da receita (~R$ {(BASE['gd3_fee']-BASE['gd3_cost'])*REV[2]/1e3:.0f} mil/MWp/ano) - equipe;"
    f" D - A lucro ano10 {mi(rD['net'][0,-1]-rA['net'][0,-1]):+.2f} mi, acumulado {mi(rD['net'][0].sum()-rA['net'][0].sum()):+.1f} mi")
out(f"  (e) SaaS: 12 clientes x R$ 180 mil no ano 10; E - A lucro ano10 {mi(rE['net'][0,-1]-rA['net'][0,-1]):+.2f} mi, acumulado {mi(rE['net'][0].sum()-rA['net'][0].sum()):+.1f} mi")
out(f"  (f) coinvest. 5 % + promote 20 %: capital proprio R$ {mi(rF['coinv_out'][0].sum()):.1f} mi; dividendos 10a R$ {mi(rF['coinv_div'][0].sum()):.1f} mi;"
    f" performance 10a R$ {mi(rF['perf'][0].sum()):.1f} mi; valor da participacao no ano 10 (16 %) R$ {mi(rF['stake10'][0]):.1f} mi")
out(f"      F - A lucro acumulado {mi(rF['net'][0].sum()-rA['net'][0].sum()):+.1f} mi; caixa acumulado {mi(rF['cumcash'][0,-1]-rA['cumcash'][0,-1]):+.1f} mi (o coinvestimento consome caixa)")
out("  (d') comercializacao no ACL (baixa tensao a partir de nov/2027 C&I e nov/2028 residencial): margem de varejo ESTIMADA R$ 10-25/MWh;"
    " 1 MWp ~ 1,6 GWh/ano -> R$ 16-40 mil/MWp-equivalente/ano, com garantias na CCEE e risco de preco (nao modelado no P&L)")

# ---- 5.6 Monte Carlo
out("\n[6] MONTE CARLO (10.000 trajetorias) - lucro da plataforma (R$ mi)")
N = 10_000
rng = np.random.default_rng(20261223)
z = rng.normal(0, 1, N)                                                # fator macro (juros/apetite de risco)
m0 = np.exp(rng.normal(np.log(6.0), 0.5, N)) * np.exp(-0.15 * z)
gr = np.clip(rng.normal(0.25, 0.15, N) - 0.05 * z, -0.15, 0.70)
gen = np.clip(rng.normal(0.97, 0.05, N), 0.80, 1.10)
dflt = rng.uniform(0.0, 0.06, N)
cac = np.exp(rng.normal(np.log(400), 0.5, N))
ticket = np.clip(np.exp(rng.normal(np.log(7000), 0.3, N)), 3000, 20000)
fixedm = np.clip(rng.normal(1.0, 0.15, N), 0.6, 1.6)
reinv = rng.uniform(0.05, 0.30, N)
noise = np.exp(rng.normal(0, 0.25, (N, YEARS)))
stall = rng.random(N) < 0.15
stall_from = rng.integers(2, 5, N)
nm_paths = m0[:, None] * (1 + gr[:, None]) ** np.arange(YEARS)[None, :] * noise
for i in np.where(stall)[0]: nm_paths[i, stall_from[i]:] *= 0.3
devm = np.clip(rng.normal(0.50, 0.12, N), 0.15, 0.85)
u = rng.random(N)
fstart = np.where(u < 0.6, 2029, np.where(u < 0.85, 2030, 9999)).astype(float)
fstart = np.where(stall & (fstart < 9999), fstart + 1, fstart)
f0 = np.exp(rng.normal(np.log(12), 0.5, N)) * np.exp(-0.15 * z)
fg = np.clip(rng.normal(0.20, 0.15, N) - 0.05 * z, -0.10, 0.70)
common = dict(gen=gen, dflt=dflt, cac=cac, ticket=ticket, fixed0=2_000_000.0 * fixedm, reinvest=reinv,
              dev_margin_wp=devm, fund_start=fstart, f0=f0, fgrowth=fg)
MC = {}
site_cac = dict(common, cac=cac * 150 / 400, ticket=ticket * 10 / 7)
MC["A_cacsite"] = simulate(P("A", **site_cac), N=N, new_mwp=nm_paths.copy())
for nm in ["A", "B", "C", "R"]:
    MC[nm] = simulate(P(nm, **common), N=N, new_mwp=nm_paths.copy())
q = lambda a: np.percentile(a, [10, 50, 90], axis=0)
out("     variante              lucro ano10 P10/P50/P90        lucro acum. 10a P10/P50/P90     P(acum<0)  pico de caixa neg. P50/P90   break-even P50   MWp ano10 P50")
for nm, r in MC.items():
    a = q(mi(r["net"][:, -1])); b = q(mi(r["net"].sum(1))); c = q(mi(r["peak_burn"]))
    be = r["be_year"]; be_med = np.nanmedian(be) if np.isfinite(be).any() else np.nan
    out(f"     {LABEL[nm]:22s} {a[0]:6.2f} / {a[1]:6.2f} / {a[2]:6.2f}     {b[0]:7.2f} / {b[1]:7.2f} / {b[2]:7.2f}      {np.mean(r['net'].sum(1)<0)*100:4.0f} %"
        f"      {c[1]:5.2f} / {c[2]:5.2f}          {be_med:.0f} ({np.mean(np.isnan(be))*100:.0f} % nunca)   {np.median(r['aum'][:,-1]):6.0f}")
out("  Valor do negocio no ano 10 (ESTIMATIVA: 8-12x o lucro liquido do ano 10 + participacao propria), R$ mi:")
for nm in ["A", "R"]:
    r = MC[nm]; val8 = 8 * np.maximum(r["net"][:, -1], 0) + r["stake10"]; val12 = 12 * np.maximum(r["net"][:, -1], 0) + r["stake10"]
    out(f"     {LABEL[nm]:22s} P10/P50/P90 a 8x: {np.percentile(mi(val8),10):6.1f} / {np.percentile(mi(val8),50):6.1f} / {np.percentile(mi(val8),90):6.1f}"
        f" | a 12x: {np.percentile(mi(val12),10):6.1f} / {np.percentile(mi(val12),50):6.1f} / {np.percentile(mi(val12),90):6.1f}")

# ---- 5.7 Tornado
out("\n[7] SENSIBILIDADE (tornado) - lucro liquido acumulado 10 anos, R$ mi (cenario base deterministico)")
TOR_SPEC = [
    ("CAC por investidor novo R$ 900 / R$ 200", "cac", 900.0, 200.0),
    ("Ticket medio R$ 4 mil / R$ 12 mil", "ticket", 4000.0, 12000.0),
    ("MWp no 1o ano 3 / 12", "m0", 3.0, 12.0),
    ("Crescimento da captacao 10 % / 40 %", "growth", 0.10, 0.40),
    ("Estrutura fixa R$ 2,8 mi / R$ 1,3 mi", "fixed0", 2_800_000.0, 1_300_000.0),
    ("Estruturacao 3 % / 6 %", "s", 0.03, 0.06),
    ("Gestao 6 % / 10 % da receita", "g", 0.06, 0.10),
    ("Gestao de assinantes 5 % / 2 % da receita", "spe_ops", 0.05, 0.02),
    ("Geracao 0,91 (P90) / 1,03", "gen", 0.91, 1.03),
    ("Reinvestimento das distribuicoes 0 % / 30 %", "reinvest", 0.0, 0.30),
    ("Tributo s/ servicos +3,5 p.p. (CBS/IBS) / base", "tax_extra", 0.035, 0.0),
]
TOR_R_EXTRA = [("Margem de desenvolvimento R$ 0,25 / R$ 0,75 por Wp", "dev_margin_wp", 0.25, 0.75),
               ("Fundo nunca sai / sai em 2028", "fund_start", 9999.0, 2028.0)]
TOR = {}
for nm, spec in [("A", TOR_SPEC), ("R", TOR_SPEC + TOR_R_EXTRA)]:
    base = mi(simulate(P(nm))["net"][0].sum())
    rows = []
    for lab, key, lo, hi in spec:
        rlo = mi(simulate(P(nm, **{key: lo}))["net"][0].sum()); rhi = mi(simulate(P(nm, **{key: hi}))["net"][0].sum())
        rows.append((lab, rlo, rhi))
    rows.sort(key=lambda x: abs(x[2] - x[1]), reverse=True)
    TOR[nm] = (base, rows)
    out(f"  {LABEL[nm]} (base R$ {base:.1f} mi):")
    for lab, a, b in rows: out(f"     {lab:52s} {a:8.1f} .. {b:8.1f}")

# ---- 5.8 Recomendado: break-even e capital
out("\n[8] RECOMENDADO (R) - o que precisa acontecer")
r = DET["R"]
out(f"  Base: break-even {int(r['be_year'][0]) if r['be_year'][0]==r['be_year'][0] else 'nao'}; pico de caixa negativo R$ {mi(r['peak_burn'][0]):.1f} mi"
    f" (capital a levantar com folga de 50 %: R$ {mi(r['peak_burn'][0])*1.5:.1f} mi); MWp acumulados ano10 {r['aum'][0,-1]:.0f}")
cumcash = r["cumcash"][0]
months = None
for t in range(YEARS):
    if r["net"][0, t] > 0:
        prev = r["net"][0, t - 1] if t else 0
        months = 12 * t + 12 * (-prev / (r['net'][0, t] - prev) if prev < 0 else 0); break
out(f"  Meses ate o 1o resultado mensal positivo (interpolado, a partir de jan/2027): ~{months:.0f}")
for nm in ["A", "R"]:
    rr = MC[nm]
    out(f"  {LABEL[nm]}: P(lucro ano10 > R$ 10 mi) = {np.mean(rr['net'][:,-1] > 10e6)*100:.0f} %; P(> R$ 30 mi) = {np.mean(rr['net'][:,-1] > 30e6)*100:.0f} %;"
        f" capital necessario P90 R$ {np.percentile(mi(rr['peak_burn']),90):.1f} mi")

# =============================================================== 6. GRAFICOS
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
plt.rcParams.update({"font.size": 10, "axes.spines.top": False, "axes.spines.right": False, "axes.edgecolor": "#888888",
                     "axes.labelcolor": "#333333", "xtick.color": "#555555", "ytick.color": "#555555", "axes.titleweight": "bold",
                     "axes.titlesize": 11, "font.family": "DejaVu Sans", "text.parse_math": False})
br = lambda x, d=1: f"{x:.{d}f}".replace(".", ",")
C1, C2, C3, GR, TX = "#257de0", "#f47230", "#00b894", "#9a9a9a", "#333333"

# fig1 - unit economics por MWp (ano 0 e recorrente), site x realista
fig, ax = plt.subplots(1, 2, figsize=(12.5, 4.8))
for j, nm in enumerate(["A_site", "A"]):
    R, up, rc, lines, rec = UNIT[nm]
    labs = [l.split(" (")[0].replace("Receita: ", "+ ").replace("Custo: ", "- ").replace("Tributos s/ estruturacao", "- tributos") for l, _ in lines]
    vals = [x / 1e3 for _, x in lines]
    y = np.arange(len(vals) + 1)
    allv = vals + [up / 1e3]
    cols = [C1 if v >= 0 else C2 for v in vals] + [C3 if up >= 0 else GR]
    ax[j].barh(y, allv, color=cols, height=0.62)
    ax[j].set_yticks(y, labs + ["= contribuicao no ano 0"]); ax[j].invert_yaxis()
    ax[j].axvline(0, color="#666666", lw=0.8)
    for yi, v in zip(y, allv):
        ax[j].text(v + (6 if v >= 0 else -6), yi, f"{v:.0f}", va="center", ha="left" if v >= 0 else "right", fontsize=8.5, color=TX)
    ax[j].set_xlabel("R$ mil por MWp captado (ano 0)")
    ax[j].set_title(f"{'Premissas do site' if nm=='A_site' else 'Premissas realistas (estimativa)'}\nrecorrente: R$ {rc/1e3:.0f} mil/MWp/ano")
    lim = max(abs(min(allv)), max(allv)) * 1.35
    ax[j].set_xlim(-lim, lim)
fig.suptitle("Modelo A (tabela atual 4 % + 8 %): o que sobra para a plataforma em cada MWp captado — valores projetados", fontsize=11)
fig.tight_layout(); f1 = os.path.join(HERE, "fig1_unit_economics.png"); fig.savefig(f1, dpi=150); plt.close(fig)

# fig2 - Monte Carlo: lucro anual e caixa acumulado, A x R
fig, ax = plt.subplots(1, 2, figsize=(12.5, 4.8))
for nm, col_, lab in [("A", C2, "A marketplace atual"), ("R", C1, "R recomendado")]:
    rr = MC[nm]
    for j, key in enumerate(["net", "cumcash"]):
        p10, p50, p90 = q(mi(rr[key]))
        ax[j].fill_between(CAL, p10, p90, color=col_, alpha=0.16, lw=0)
        ax[j].plot(CAL, p50, color=col_, lw=2, label=f"{lab} (P50; faixa P10–P90)")
for j, t_ in enumerate(["Lucro líquido anual da plataforma (R$ mi)", "Caixa acumulado (R$ mi) — o vale é o capital necessário"]):
    ax[j].axhline(0, color="#666666", lw=0.8); ax[j].set_title(t_); ax[j].set_xticks(CAL[::1]); ax[j].tick_params(axis="x", labelsize=8)
ax[0].legend(frameon=False, fontsize=8.5, loc="upper left")
fig.suptitle("Monte Carlo, 10.000 trajetórias, 2027–2036 — valores projetados, não garantidos", fontsize=11)
fig.tight_layout(); f2 = os.path.join(HERE, "fig2_monte_carlo.png"); fig.savefig(f2, dpi=150); plt.close(fig)

# fig3 - tornado A e R
fig, ax = plt.subplots(1, 2, figsize=(13, 5.4))
for j, nm in enumerate(["A", "R"]):
    base, rows = TOR[nm]
    rows = rows[:9]
    labs = [r_[0] for r_ in rows]; lo = np.array([r_[1] for r_ in rows]) - base; hi = np.array([r_[2] for r_ in rows]) - base
    y = np.arange(len(rows))
    ax[j].barh(y, lo, color=C2, height=0.6, label="1º valor do rótulo")
    ax[j].barh(y, hi, color=C1, height=0.6, label="2º valor do rótulo")
    ax[j].set_yticks(y, labs, fontsize=8); ax[j].invert_yaxis(); ax[j].axvline(0, color="#666666", lw=0.8)
    ax[j].set_xlabel(f"Δ lucro acumulado 10 anos (R$ mi; base = {br(base)})")
    ax[j].set_title(LABEL[nm].replace("A marketplace atual", "A — marketplace atual").replace("R recomendado", "R — recomendado"))
fig.legend(*ax[0].get_legend_handles_labels(), frameon=False, fontsize=8.5, loc="lower center", ncol=2)
fig.suptitle("O que mais mexe no resultado da plataforma (sensibilidade, uma premissa por vez)", fontsize=11)
fig.tight_layout(rect=(0, 0.05, 1, 1)); f3 = os.path.join(HERE, "fig3_tornado.png"); fig.savefig(f3, dpi=150); plt.close(fig)

# fig4 - variantes: lucro ano 10 (P50 deterministico) vs capital necessario, TIR anotada
fig, ax = plt.subplots(1, 2, figsize=(12.5, 4.8))
names = ["A", "A2", "B", "C", "D", "E", "F", "R"]
l10 = [mi(DET[n]["net"][0, -1]) for n in names]
cum = [mi(DET[n]["net"][0].sum()) for n in names]
y = np.arange(len(names))
ax[0].barh(y - 0.2, l10, height=0.38, color=C1, label="lucro no ano 10")
ax[0].barh(y + 0.2, cum, height=0.38, color=GR, label="lucro acumulado 10 anos")
ax[0].set_yticks(y, [LABEL[n] for n in names], fontsize=8.5); ax[0].invert_yaxis(); ax[0].axvline(0, color="#666666", lw=0.8)
for yi, a_, b_ in zip(y, l10, cum):
    ax[0].text(a_ + (1 if a_ >= 0 else -1), yi - 0.2, br(a_), va="center", ha="left" if a_ >= 0 else "right", fontsize=8, color=TX)
    ax[0].text(b_ + (1 if b_ >= 0 else -1), yi + 0.2, br(b_), va="center", ha="left" if b_ >= 0 else "right", fontsize=8, color=TX)
ax[0].set_xlabel("R$ mi (cenário base)"); ax[0].legend(frameon=False, fontsize=8, loc="upper right")
ax[0].set_xlim(min(cum + l10) * 1.25, max(cum + l10) * 1.2)
ax[0].set_title("Resultado por variante de modelo de negócio")
irr_v = [inv_irr_var[n] * 100 for n in names]
burn = [mi(DET[n]["peak_burn"][0]) for n in names]
ax[1].scatter(burn, irr_v, s=70, color=C1, edgecolor="white", linewidth=2, zorder=3)
for b_, i_, n in zip(burn, irr_v, names):
    ax[1].annotate(n, (b_, i_), textcoords="offset points", xytext=(7, 4), fontsize=9, color=TX)
ax[1].axhline(17.5, color=C2, lw=1.2, ls="--"); ax[1].text(min(burn), 17.6, "trava proposta: TIR P50 ≥ 17,5 %", fontsize=8, color=TX)
ax[1].axhline(floor * 100, color=GR, lw=1, ls=":"); ax[1].text(min(burn), floor * 100 + 0.1, f"CDI médio 10a + 4 p.p. = {br(floor*100)} %", fontsize=8, color=TX)
ax[1].set_xlabel("pico de caixa negativo da plataforma (R$ mi) = capital necessário")
ax[1].set_ylabel("TIR nominal projetada do cotista (P50, %)")
ax[1].set_title("Capital necessário x atratividade para o investidor")
fig.tight_layout(); f4 = os.path.join(HERE, "fig4_variantes.png"); fig.savefig(f4, dpi=150); plt.close(fig)

out(f"\nGraficos: {os.path.basename(f1)}, {os.path.basename(f2)}, {os.path.basename(f3)}, {os.path.basename(f4)} | tempo {time.time()-T0:.1f} s")
open(OUTTXT, "w").write("\n".join(_lines) + "\n")
