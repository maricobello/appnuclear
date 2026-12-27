/* Gerado por scripts/i18n/gerar.py a partir de scripts/i18n/textos_*.py — edite lá e rode npm run i18n. */
import type { Dict } from "./pt";

export const en: Dict = {
  "card": {
    "irr": "Projected return",
    "perYear": "per year",
    "share": "Share",
    "payback": "Payback in",
    "ppa": "Active PPA"
  },
  "home": {
    "lead": "Digital shares in Brazilian solar plants, with open technical and financial analysis, rules in public contracts and verifiable reports.",
    "photo": "Illustrative image",
    "kpi": {
      "aria": "The catalog in numbers",
      "plants": "Plants listed",
      "mwp": "Combined capacity (MWp)",
      "states": "States",
      "minCota": "Shares from"
    },
    "featured": {
      "eyebrow": "Catalog",
      "title": "Featured plants",
      "sub": "Projected return, share price and payback for each plant, side by side.",
      "all": "See all plants"
    },
    "how": {
      "eyebrow": "Process"
    },
    "trust": {
      "eyebrow": "Governance",
      "title": "Safeguards you can check",
      "sub": "Every operational safeguard of the platform lives in a public contract or a hashed document. None depends on trusting us.",
      "custody": {
        "t": "You keep custody",
        "d": "Your investment goes from your wallet straight to the offering contract. We never ask for your recovery phrase (seed) or private key."
      },
      "chain": {
        "t": "Rules in public contracts",
        "d": "Fundraising, custody and distributions follow contracts on the blockchain, with no private key on the server."
      },
      "report": {
        "t": "Reports with SHA-256",
        "d": "Each PDF report carries the hash of the analysis data. Check the authenticity of any file under Verify."
      },
      "kyc": {
        "t": "Verified investors",
        "d": "Only KYC-approved wallets can invest and receive shares: shares only move between verified investors."
      },
      "withdraw": {
        "t": "Withdraw within 5 days",
        "d": "Each investment can be undone within 5 days with a full refund, following the CVM Resolution 88 model."
      },
      "refund": {
        "t": "Minimum target or refund",
        "d": "If the offering misses its minimum target, the contract refunds 100% to every investor."
      },
      "more": "Security and contracts",
      "verify": "Verify a report"
    },
    "risk": {
      "title": "Before you invest",
      "text": "Returns are model projections before taxes, not a guarantee. There is a risk of lower-than-expected generation, regulatory change and loss of the capital invested."
    },
    "final": {
      "title": "Start with a plant’s analysis.",
      "sub": "Returns, risks, documents and simulation in one dashboard, before any commitment."
    }
  },
  "mail": {
    "tipo": {
      "interesse": "Interest",
      "suporte": "Contact",
      "simulacao": "Simulation by email"
    },
    "risk": "Risk notice: investing in solar plant shares may result in the loss of all capital invested; the shares have low liquidity and returns are not guaranteed.",
    "essential": "Before investing, understand the offer’s essential information.",
    "noSeed": "Aferi Capital never asks for your recovery phrase (seed) or private key.",
    "why": "You received this message because this address was entered in a form on {site}.",
    "optout": "Delete my data and stop receiving messages",
    "confirm": {
      "subject": "Confirm your email · Aferi Capital",
      "received": "We received your request (reference {p}).",
      "receivedPlant": "We received your request about {usina} (reference {p}).",
      "ask": "Please confirm this email is yours to receive opening notices for the offers you follow and replies from our team.",
      "button": "Confirm my email",
      "ignore": "Wasn’t you? Ignore this message: without confirmation we send no notices, and the record is deleted automatically after 90 days."
    },
    "sim": {
      "subject": "Your simulation · Aferi Capital",
      "title": "Your simulation: {n} shares of {usina}.",
      "note": "The estimated figures are in the simulator and the report, together with the assumptions behind them.",
      "open": "Open the simulation",
      "report": "Plant report (PDF)"
    },
    "offer": {
      "subject": "Offer open: {usina}",
      "label": "Advertising material",
      "intro": "You asked to be notified about {usina}. The public offering of shares in this plant is open on the Aferi Capital platform.",
      "typeL": "Security",
      "type": "Digital shares ({symbol}) entitled to distributions of the plant’s net revenue",
      "minL": "Minimum target",
      "maxL": "Maximum target",
      "ticketL": "Minimum investment",
      "issuerL": "Issuer",
      "issuer": "{emissor}: {mwp} MWp solar plant in {local}, {status}.",
      "cta": "See the offer’s essential information",
      "why": "You received this notice because you confirmed your interest in this plant on {site}."
    },
    "team": {
      "subject": "New contact ({tipo}) · {p}",
      "subjectAgain": "New request from an existing contact ({tipo}) · {p}",
      "intro": "A request arrived through the website form. Reply to the contact’s email and don’t pass personal data on through other channels.",
      "tipoL": "Type",
      "usinaL": "Plant",
      "cotasL": "Intended shares",
      "origemL": "Source",
      "idiomaL": "Language",
      "emailL": "Email",
      "nomeL": "Name",
      "telefoneL": "Phone",
      "mensagemL": "Message",
      "atribuicaoL": "First touch",
      "confirmadoL": "Email confirmed",
      "pedidosL": "Requests from this email",
      "yes": "Yes",
      "no": "No",
      "open": "Open in the leads panel"
    }
  },
  "cap": {
    "inbox": "We sent a link to confirm your email. Without that confirmation, we don’t send offer notices.",
    "protocolOnly": "Reference {p}",
    "page": {
      "meta": "Email confirmation",
      "ok": {
        "title": "Email confirmed",
        "text": "Thank you. We’ll let you know when the offer you follow opens, and our team will reply by email. To leave the list, use the link at the bottom of our messages."
      },
      "expired": {
        "title": "Link expired",
        "text": "This confirmation link has expired. Submit the form again to get a new link."
      },
      "invalid": {
        "title": "Invalid link",
        "text": "We couldn’t read this link. Open the full address from the email or submit the form again."
      },
      "gone": {
        "title": "Record not found",
        "text": "This record no longer exists: it was deleted or expired. You can submit the form again if you wish."
      },
      "error": {
        "title": "We couldn’t confirm right now"
      },
      "plants": "See the plants"
    },
    "out": {
      "meta": "Delete my data",
      "text": "Once you confirm, we erase your email, name, phone number and requests from our database, and you stop receiving messages from Aferi Capital. This cannot be undone.",
      "button": "Delete my data",
      "working": "Deleting…",
      "done": {
        "title": "Data deleted",
        "text": "Done: your contact data was erased and you won’t receive our messages anymore."
      },
      "invalid": "This link is invalid or has expired. To request deletion another way, use the Contact us form on the website.",
      "failed": "We couldn’t finish right now. Please try again shortly.",
      "missing": "Open this page through the link in the email."
    },
    "privacy": "Privacy notice"
  },
  "footer": {
    "privacy": "Privacy",
    "tagline": "Monthly income from solar plants.",
    "platform": "Platform",
    "company": "Company",
    "myPortfolio": "My portfolio",
    "security": "Security and contracts",
    "verify": "Verify a report",
    "support": "Support",
    "disclaimer": "Demo. Returns are projections, not guarantees; you may lose money.",
    "risks": "Notices and risks"
  },
  "priv": {
    "metaDesc": "What data Aferi Capital uses, why, for how long and how to delete it.",
    "sub": "What data we use, why, and how to delete it.",
    "updated": "Updated on {data}",
    "k1": "To register interest, only your email is required.",
    "k2": "We don’t sell your data or use advertising cookies.",
    "k3": "The link at the bottom of our emails deletes your record.",
    "what": "Data",
    "why": "Purpose",
    "basis": "Legal basis",
    "time": "How long",
    "forms": {
      "title": "Interest and contact",
      "what": "Email and, if you fill them in, name, phone and message. Also the plant, shares, language, date of authorization and where you came from (campaign or referring site).",
      "why": "To answer your request and, once your email is confirmed, tell you when the offer opens.",
      "basis": "Your consent (Brazil’s LGPD, art. 7, I).",
      "time": "{dias} days if the email is not confirmed; {anos} years after the last contact if it is. The record is then deleted automatically."
    },
    "wallet": {
      "title": "Digital wallet",
      "what": "The wallet’s public address and the signature that proves it is yours. Never the recovery phrase or private key.",
      "why": "To sign you in, show your shares and record your investments.",
      "basis": "Contract and the steps before it, at your request (LGPD, art. 7, V).",
      "time": "The session lasts {horas} hours. What you record on the blockchain is public and permanent: no one can delete it, not even us."
    },
    "kyc": {
      "title": "Identity verification",
      "what": "Name, CPF or passport, country and email, linked to your wallet. Only the wallet address, country and expiry of the verification go on the blockchain.",
      "why": "To follow anti-money-laundering rules before any investment.",
      "basis": "Legal obligation (LGPD, art. 7, II; Brazilian Law 9,613/98).",
      "timeDemo": "In this demo, only in the server’s memory, with the document masked, until it restarts.",
      "time": "In a real offer, the law requires keeping it for at least 5 years."
    },
    "sec": {
      "title": "Security and visits",
      "what": "Your IP address, used only to block bots and abuse. Visits are counted without cookies and without identifying you.",
      "why": "To protect the site and learn which pages help.",
      "basis": "Legitimate interest in keeping the site secure (LGPD, art. 7, IX).",
      "time": "The IP stays in the server’s memory for at most {horas} hours and is not added to your record."
    },
    "ck": {
      "title": "Cookies and browser storage",
      "sub": "Only what the site needs to work.",
      "lang": "Remember your language",
      "login": "Sign in with your wallet",
      "wallet": "Remember the connected wallet",
      "flow": "Resume an investment (only shares and step)",
      "demo": "Remember the demo portfolio",
      "source": "Know where you came from",
      "browser": "Until you close the browser",
      "tab": "Until you close the tab",
      "off": "Until you leave it"
    },
    "share": {
      "title": "Who receives the data",
      "sub": "Only those the site needs to work. Some process data outside Brazil.",
      "cloudflare": "Hosts the site, stores contacts, blocks bots and counts visits.",
      "resend": "Sends our emails.",
      "upstash": "Counts requests to block abuse.",
      "walletconnect": "Connects the site to the wallet on your phone.",
      "crmName": "Customer service system",
      "crm": "Organizes replies to contacts.",
      "kycName": "Verification provider",
      "kyc": "Checks your name and document.",
      "chainName": "Blockchain network",
      "chain": "The network’s public servers receive your IP and, with a wallet connected, its address."
    },
    "rights": {
      "title": "Your rights",
      "text": "You can access, correct, export or delete your data and withdraw consent at any time (LGPD, art. 18). We reply within 15 days.",
      "how": "To delete form data, use the link at the bottom of our emails. For any other request, contact us.",
      "anpd": "If our reply doesn’t settle it, contact the ANPD, Brazil’s data protection authority."
    },
    "ctl": {
      "title": "Who is responsible for the data",
      "pending": "Aferi Capital is a demo with no open offer. The legal name, company number (CNPJ) and data protection officer’s contact will be listed here before the first offer.",
      "dpo": "Data protection officer"
    }
  },
  "rede": {
    "title": "Test money",
    "lead": "Get test gas and USDT to try the purchase from start to finish. Nothing here is worth real money.",
    "how": {
      "t": "How this network works",
      "a": "It is Aferi’s own network, for testing only, with the same contracts planned for launch.",
      "b": "Time runs faster: each day stands for about a month of plant operation.",
      "c": "A robot simulates buyers and energy sales. Those movements are not from people.",
      "d": "Every three or four weeks the network restarts and balances go back to the start.",
      "e": "After a restart, MetaMask may reject transactions. To fix it: Settings, Advanced, Clear activity tab data."
    },
    "since": "This network has been running since {d}.",
    "net": {
      "t": "Network details",
      "d": "Using MetaMask, Rabby or another wallet? When you connect, the site asks to add the network. To add it by hand:",
      "name": "Network name",
      "rpc": "RPC URL",
      "id": "Chain ID",
      "symbol": "Gas coin",
      "explorer": "Explorer"
    },
    "token": "Open the token demo"
  },
  "fau": {
    "get": "Get test money",
    "getting": "Sending…",
    "gives": "In one click, your wallet gets:",
    "done": "Done. Your wallet received:",
    "item": {
      "gas": "{g} for network fees",
      "tusdt": "10,000 test USDT",
      "cadastro": "Wallet registration, with no personal data"
    },
    "balance": "Balance of this wallet",
    "registered": "Wallet registered",
    "notRegistered": "Wallet not registered yet",
    "tx": "view transaction",
    "err": {
      "wallet": "This wallet already received test money. It can ask again on {d}.",
      "ip": "Too many requests from your connection. Try again on {d}.",
      "day": "Today’s test money has run out. It returns on {d}.",
      "down": "The test network did not respond. Try again shortly."
    },
    "plants": "Choose a plant",
    "explorer": "Open the network explorer",
    "connect": "Connect a wallet to start. If you don’t have one, create a test wallet on the spot.",
    "wallet": {
      "t": "Test wallet",
      "d": "Created on the spot in this browser, nothing to install.",
      "warn": "The test wallet signs without asking for confirmation and only works on this network. Never send real money to it."
    }
  },
  "ix": {
    "s": {
      "faucet": {
        "t": "Test money",
        "d": "Get test gas and USDT. The wallet registration comes with it.",
        "why": "It replaces the identity check, which will be mandatory at launch. No one needs to send documents here."
      },
      "connect": {
        "t": "Connect wallet",
        "d": "Pick your wallet (Binance Wallet, MetaMask, Rabby…). The site only reads your public address.",
        "why": "Your shares stay in your wallet: Aferi never has access to your keys."
      },
      "network": {
        "t": "Wallet network",
        "d": "Your wallet must be on {c}. We switch it in one click.",
        "why": "The contracts only exist on this network: signing elsewhere would fail or send funds to the wrong place."
      },
      "siwe": {
        "t": "Sign-in by signature",
        "d": "Sign a text message (SIWE). It is not a transaction and moves no funds.",
        "why": "It proves the wallet is yours before you send personal data."
      },
      "kyc": {
        "t": "Identity check",
        "d": "Name, ID and email. Once approved, your wallet joins the investor registry.",
        "why": "Legal requirement (anti-money laundering): only verified wallets receive shares."
      },
      "amount": {
        "t": "Investment amount",
        "d": "Choose how many shares you want and see the projected return.",
        "why": "You see the USDT total and the BRL equivalent before signing anything."
      },
      "approve": {
        "t": "Authorize USDT",
        "d": "Lets the offering contract use exactly the investment amount.",
        "why": "The token standard (ERC-20) requires this authorization; we never ask for unlimited approval."
      },
      "commit": {
        "t": "Confirm investment",
        "d": "Sends the USDT into the contract’s custody and reserves your shares.",
        "why": "The money stays in the contract until closing; you have 5 days to withdraw."
      },
      "receipt": {
        "t": "Receipt",
        "d": "On-chain proof and next steps.",
        "why": "Every investment is publicly recorded and can be checked in the network explorer."
      }
    },
    "cost": {
      "free": "Free",
      "noGas": "Free · no gas",
      "platform": "Free · Aferi pays the gas",
      "gas": "Gas ≈ {v}",
      "testGas": "test {g}, no real value"
    },
    "progress": "Step {n} of {t}",
    "progressAria": "Investment progress",
    "allSteps": "See all steps and costs",
    "stepsTitle": "How investing works",
    "why": "Why?",
    "doneAria": "done",
    "demo": {
      "badge": "Demo mode",
      "title": "Offering being prepared on {c}",
      "text": "This plant’s contracts are not published yet. You can already simulate your investment and be notified when the offering opens — no commitment, no cost.",
      "cta": "Notify me when it opens",
      "after": "At launch, investing follows these steps, straight from your wallet."
    },
    "amt": {
      "quick": "Quick amounts",
      "one": "1 share",
      "many": "{n} shares",
      "projTitle": "Projected return for this amount",
      "monthly": "Projected monthly income",
      "year": "Per year (projected average)",
      "irr": "Projected yield",
      "irrV": "{r} p.a.",
      "cvm": "Projection from the plant’s generation model, before taxes. Not a promise or guarantee of returns.",
      "issue": {
        "zero": "Enter how many shares you want.",
        "belowMin": "Minimum of {n} shares per investment.",
        "aboveCap": "Limit of {n} shares per investor (all your investments combined).",
        "soldOut": "{n} shares left in this offering.",
        "balance": "Not enough USDT for this amount."
      },
      "gasFaucet": "No test BNB for gas? Get some at the official BNB Chain faucet"
    },
    "pv": {
      "title1": "Transaction preview 1 of 2 · Authorization",
      "title2": "Transaction preview 2 of 2 · Investment",
      "contract": "Contract",
      "action": "Action",
      "approveAction": "Allow the offering to use exactly {v}",
      "pay": "You pay",
      "get": "You receive",
      "getV": "{n} {s} shares when the offering closes",
      "gas": "Network fee",
      "verified": "verified",
      "usdt": "USDT token",
      "offering": "Plant offering",
      "check": "Your wallet must show exactly this contract and this amount. If anything differs, reject it."
    },
    "sec": {
      "title": "Your security",
      "domain": "Official domain: {h}. Check your address bar.",
      "domainBad": "Warning: this address ({h}) is not the official domain ({o}). Do not connect your wallet.",
      "seed": "We never ask for your recovery phrase (seed) or private key.",
      "sim": "Every transaction is simulated before your wallet opens, and approval is always for the exact amount.",
      "contracts": "Contracts checked against the official list",
      "checking": "Checking the contracts on-chain…",
      "registry": "Investor registry (KYC)",
      "more": "How we protect you",
      "blockedTitle": "Blocked for your security",
      "blockedText": "The offering contract on-chain does not match this platform’s official address list. No transaction will be requested. Contact the team before continuing."
    },
    "loadingKyc": "Checking your registration on-chain…",
    "resume": "Welcome back: we picked up your {n} investment where you left off.",
    "resumeReset": "Start over",
    "proof": "{n} investors · {p}% raised",
    "proof1": "1 investor · {p}% raised",
    "siweBtn": "Sign in with signature (free)",
    "siweNote": "Your wallet will show a text message from Aferi Capital. Signing authorizes no transaction and moves no funds.",
    "connectNote": "No wallet yet? The connect window lists the recommended ones — install only from the official site.",
    "rc": {
      "title": "Investment confirmed",
      "sub": "Your shares are reserved and the money is held in the contract.",
      "cotas": "Shares reserved",
      "paid": "Amount sent",
      "tx": "Transaction",
      "block": "Block",
      "withdraw": "You can withdraw until",
      "next": "Next steps",
      "n1": "Follow the offering and your reservation in your portfolio.",
      "n2": "When the offering closes, the shares arrive in your wallet and income is distributed in USDT.",
      "portfolio": "View in my portfolio",
      "report": "Download plant report (PDF)",
      "more": "Invest more"
    },
    "err": {
      "rejected": "You cancelled in your wallet. Nothing was sent and no funds left your account.",
      "gas": "Not enough balance to pay the network gas. Add a little of the network’s coin to your wallet and try again.",
      "balance": "Not enough USDT for this investment. Lower the amount or add USDT.",
      "allowance": "The USDT authorization is below the investment. Authorize the exact amount and try again.",
      "nonce": "Another transaction is pending in your wallet. Wait for it to confirm (or cancel it in the wallet) and try again.",
      "wrongChain": "Your wallet is on another network. Switch networks and try again.",
      "network": "Network connection failed. Check your internet and try again shortly.",
      "guard": "Blocked: the contract or amount does not match the official list. Nothing was sent.",
      "unknown": "The operation could not be completed. Try again; if it persists, contact the team."
    },
    "box": {
      "year": "Per year (projected average)*",
      "soon": "Contracts being published: simulate now and get notified at launch.",
      "safe": "Paid straight from your wallet · exact-amount approval"
    },
    "mb": {
      "from": "From {v}"
    },
    "banner": {
      "seed": "We never ask for your seed or private key"
    }
  },
  "common": {
    "close": "Close",
    "send": "Send",
    "optional": "(optional)",
    "all": "All",
    "any": "Any",
    "decrease": "Decrease",
    "increase": "Increase",
    "investor": "Investor",
    "wallet": "wallet",
    "skip": "Skip to content",
    "testnet": "Testnet",
    "testnetTitle": "Demo on a test network: illustrative projects, tokens with no real value",
    "language": "Language",
    "loading": "Loading…",
    "ptOnly": "This page is currently available in Portuguese only."
  },
  "status": {
    "operacao": "Operating",
    "implantacao": "Under construction",
    "encerrada": "Offer closed"
  },
  "nav": {
    "usinas": "Solar plants",
    "simulador": "Simulator",
    "portfolio": "Portfolio",
    "como": "How it works",
    "sobre": "About us",
    "main": "Main",
    "mainMobile": "Main (mobile)",
    "search": "Search plants",
    "searchLabel": "Search a plant by name or city",
    "searchPh": "Search plant or city…",
    "searchBtn": "Search",
    "openMenu": "Open menu"
  },
  "lp": {
    "title": "Aferi Capital — The sun, as an asset",
    "enter": "Sign in",
    "eyebrow": "Solar infrastructure · Brazil",
    "h1": "The sun, as an asset.",
    "cta": "Invest now",
    "disclaimer": "Illustrative image. Projections are not a guarantee of returns. Demo environment.",
    "desc": "Solar plant shares with monthly income."
  },
  "meta": {
    "default": "Aferi Capital — invest in solar plants",
    "description": "Invest in solar plants simply, safely and transparently: digital shares on the blockchain, P50/P90 analysis with open data, verifiable report and monthly revenue distribution."
  },
  "vit": {
    "title": "Our solar plants",
    "eyebrow": "Open offers",
    "h1": "Solar plants",
    "sub": "Choose where to invest. Income every month.",
    "count": "{n} plants · shares from {v}",
    "metaDesc": "Explore the available solar plants and find the right opportunity for your investor profile."
  },
  "banner": {
    "title": "Connect your wallet to invest",
    "sub": "Binance Wallet, MetaMask, Rabby or Trust · no password"
  },
  "sold": {
    "label": "{p}% sold",
    "aria": "{p}% of shares acquired",
    "soon": "Funding opens at launch",
    "closed": "Offering closed"
  },
  "exp": {
    "searchLabel": "Search plant or city",
    "filters": "Filters",
    "sortBy": "Sort by",
    "sort": {
      "relevantes": "Most relevant",
      "roi": "Highest ROI",
      "rentabilidade": "Highest return (IRR)",
      "cota": "Lowest share price",
      "payback": "Shortest payback",
      "potencia": "Largest capacity"
    },
    "ppaLabel": "Power purchase agreement (PPA)",
    "ppa": {
      "ativo": "Active PPA",
      "inativo": "No active PPA"
    },
    "roiLabel": "Return on investment (ROI)",
    "roi": {
      "any": "Any period",
      "ate5": "Payback within 5 years",
      "5a7": "Payback in 5 to 7 years",
      "acima7": "Payback over 7 years"
    },
    "state": "State",
    "sizeLabel": "Size",
    "size": {
      "ate15": "Up to 1.5 MWp",
      "15a3": "1.5 to 3 MWp",
      "acima3": "Over 3 MWp"
    },
    "minIrr": "Minimum return (% per year)",
    "maxCota": "Share price up to (R$)",
    "example": "e.g. {v}",
    "fioB": "Exempt from grid fee (Fio B)",
    "tracker": "With solar tracker",
    "clear": "Clear filters",
    "statusAria": "Plant status",
    "tab": {
      "todas": "All"
    },
    "one": "plant",
    "many": "plants",
    "results": "Results",
    "empty": "No plants match these filters."
  },
  "box": {
    "closed": "Offer closed",
    "closedSub": "All shares have been sold.",
    "others": "See other plants",
    "howMany": "How many shares?",
    "youInvest": "You invest",
    "monthly": "Monthly income*",
    "invest": "Invest",
    "talk": "Talk to our team",
    "note": "*Estimated average, before taxes. Not guaranteed."
  },
  "int": {
    "titleInterest": "Express interest",
    "titleSupport": "Contact us",
    "received": "We received your message",
    "protocol": "Reference {p}. Our team will contact you by email.",
    "name": "Full name",
    "email": "Email",
    "phone": "Phone",
    "cotas": "Intended number of shares",
    "message": "Message",
    "consent": "I authorize Aferi Capital to contact me about this request and have read the privacy notice. Sending creates no purchase commitment.",
    "tooMany": "Too many attempts. Please wait a minute.",
    "failed": "Could not send.",
    "button": "I’m interested"
  },
  "gal": {
    "soon": "Plant photos coming soon",
    "alt": "{name} — photo {i} of {n}",
    "zoomMain": "Enlarge main photo",
    "zoom": "Enlarge photo {i}",
    "all": "See all ({n})",
    "photosOf": "Photos of {name}",
    "prev": "Previous photo",
    "next": "Next photo"
  },
  "gen": {
    "title": "Energy generation",
    "period": "Period",
    "history": "History",
    "projection": "Projection",
    "historyYear": "History {y}",
    "projP50": "Projection (P50)",
    "aria": "Monthly generation in MWh — {m}",
    "histEst": "estimated history",
    "projLower": "P50 projection",
    "totalHist": "Total {v} MWh in {y}.",
    "totalProj": "Year-1 P50 projection: {v} MWh.",
    "noteNasa": "Estimate based on satellite-measured irradiance (NASA POWER) each month — the plant’s meter readings replace it once integrated.",
    "noteBuilding": "Plant under construction (commissioning expected {d}): no generation history yet.",
    "noteNoData": "Last year’s irradiance series is unavailable right now (NASA POWER); showing the projection.",
    "noteFirstYear": "Operating since {d}: history appears after the first full year."
  },
  "flow": {
    "0": {
      "t": "Choose the asset",
      "d": "Select the plant and the number of shares."
    },
    "1": {
      "t": "Order summary",
      "d": "Review the amounts and the offer terms."
    },
    "2": {
      "t": "Registration",
      "d": "Sign in with your wallet and submit your details (KYC)."
    },
    "3": {
      "t": "Documents",
      "d": "Read the report and the offer terms."
    },
    "4": {
      "t": "Confirmation",
      "d": "Approve the exact amount and confirm the investment."
    },
    "5": {
      "t": "Tracking",
      "d": "Track shares and distributions in your portfolio."
    }
  },
  "wal": {
    "connect": "Connect wallet",
    "connectShort": "Connect",
    "wrongNet": "wrong network",
    "signedOk": "Access confirmed by signature",
    "signedNo": "Access not confirmed",
    "switchTo": "Switch to {c}",
    "signing": "Sign in your wallet…",
    "confirmAccess": "Confirm access (signature)",
    "myPortfolio": "My portfolio",
    "transactions": "Transactions",
    "documents": "Documents",
    "profile": "Profile",
    "admin": "Administration",
    "logout": "Sign out",
    "via": "Connected via {w} · {c}",
    "copied": "Copied",
    "copy": "Copy address",
    "explorer": "View in explorer",
    "siweIn": "Sign in with signature (SIWE)",
    "session": "Session authenticated by signature",
    "sessionAria": "authenticated session",
    "disconnect": "Disconnect",
    "cancelled": "Connection cancelled in the wallet.",
    "failed": "Could not connect. Unlock your wallet and try again.",
    "recommended": "recommended",
    "opening": "opening…",
    "none": "No browser-extension wallet was detected.",
    "useBrowser": "Use the browser wallet",
    "installOfficial": "Install a wallet only from its official website:",
    "wcNote": "Binance app, Trust Wallet and other mobile wallets, or Ledger Live — via QR code",
    "securityTitle": "Security:",
    "securityText": "Aferi Capital will never ask for your recovery phrase (seed) or private key. For large amounts, use a hardware wallet (Ledger/Trezor) connected to Rabby or MetaMask. Always check the contract address before signing.",
    "sigCancelled": "Signature cancelled in the wallet.",
    "sigFailed": "Could not verify the signature.",
    "note": {
      "io_rabby": "Simulates every transaction before signing and flags suspicious contracts. Works with Ledger/Trezor.",
      "io_metamask": "Industry standard; connect a Ledger/Trezor for maximum security.",
      "com_binance_wallet": "Binance’s Web3 wallet (self-custody, MPC). Native to BNB Chain.",
      "com_trustwallet_app": "Supports BNB Chain natively.",
      "com_okex_wallet": "Supports BNB Chain.",
      "app_phantom": "Solana-focused; for BNB Chain prefer Rabby, MetaMask or Binance Wallet."
    },
    "siweStatement": "Sign in to Aferi Capital. This signature does not authorize any transaction or move any funds."
  },
  "pg": {
    "crumb": "Breadcrumb",
    "illustrative": "Illustrative project",
    "kpiIrr": "per year (estimated)",
    "kpiMonthly": "per share, per month",
    "kpiPayback": "to recover the investment",
    "kpiShare": "per share",
    "about": "About the plant",
    "aboutTpl": "{name} is a {p} MWp photovoltaic plant in {city} ({uf}), Brazil, connected to the {dist} grid.",
    "aboutOp": "In operation since {d}.",
    "aboutBuild": "Commercial operation expected {d}; the raise funds construction.",
    "aboutPpa": "Energy is sold under a long-term power purchase agreement (PPA){cp}.",
    "aboutPpaWith": " with {c}",
    "f": {
      "local": "Location",
      "power": "Capacity",
      "ppa": "Power contract",
      "ppaOn": "Active PPA",
      "ppaOff": "No active PPA",
      "price": "Asset price",
      "equip": "Equipment",
      "equipTpl": "{n} modules {wp} Wp · {m}",
      "fixed": "fixed-tilt structure",
      "tracker": "solar tracker",
      "start": "Start of operation"
    },
    "scale": {
      "micro": "Micro-generation",
      "mini": "Mini-generation (distributed)",
      "large": "Utility-scale"
    },
    "genAria": "Energy generation",
    "docs": "Documents",
    "doc1": "Investor report",
    "doc1m": "PDF · 4 pages · investment vs Selic rate · in Portuguese",
    "doc1mPt": "PDF · 4 pages · investment vs Selic rate",
    "doc2": "Full audit report",
    "doc2m": "PDF · generation, economics, risks and sources",
    "doc3": "Analysis data (JSON)",
    "download": "Download",
    "full": "See full analysis",
    "fullPtNote": "The detailed technical analysis is available in Portuguese.",
    "tab": {
      "desempenho": "Returns and generation",
      "riscos": "Risks and terms",
      "tecnico": "Technical data",
      "transparencia": "Transparency"
    }
  },
  "inv": {
    "meta": "Invest — {name}",
    "crumb": "Invest",
    "h1": "Invest in {name}",
    "sub": "Share price {c} · average distribution {m}/share/month · estimated return {r} p.a.",
    "flow": "How to invest",
    "before": "Before you invest",
    "reportPdf": "Investor report (PDF)",
    "risks": "Offer risks and terms",
    "period": "Offer from {a} to {b} · minimum target {n} shares.",
    "periodTbd": "Offer period to be defined · minimum target {n} shares.",
    "closed": "Offer closed",
    "closedText": "All shares in this plant have been sold. See the other",
    "closedLink": "available plants",
    "card": "Invest with your wallet",
    "cardSub": "{s} · {c} · paid in USDT",
    "talk": "Prefer to talk to our team first?",
    "talkSub": "Register your interest and ask questions with no commitment."
  },
  "ip": {
    "state": {
      "0": "Scheduled",
      "1": "Open",
      "2": "Target reached",
      "3": "Target not reached",
      "4": "Closed",
      "5": "Cancelled"
    },
    "loading": "loading…",
    "notDeployed": "Offer not yet deployed on {c}",
    "notDeployedText": "This plant’s contracts have not been published on this network yet.",
    "sharePrice": "Share price",
    "estIncome": "Estimated income",
    "perShareMonth": "{v}/share/month",
    "perMonth": "≈ {v}/month",
    "soldOf": "{a} of {b} shares",
    "soldAria": "Shares sold",
    "softCap": "minimum target",
    "softCapN": "minimum target {n}",
    "reserve": "Your reservation",
    "reserveV": "{n} shares · {v}",
    "inWallet": "Shares in wallet",
    "withdrawText": "Cooling-off right: {n} shares from investments in the last 5 days ({v}) can be returned until {d}.",
    "withdrawOlder": " Older investments are already locked in custody.",
    "withdrawNoRe": " If you withdraw, this wallet cannot invest in this offer again.",
    "withdrawBtn": "Withdraw and receive {v}",
    "claimBtn": "Claim my {n} shares",
    "refundBtn": "Claim refund of {v}",
    "opensAt": "The offer opens on {d}.",
    "withdrew": "You withdrew from this offer",
    "withdrewText": "To prevent the raise cap from being blocked by last-minute withdrawals, a wallet that has withdrawn cannot invest in this offer again.",
    "kycTitle": "Identity verification required",
    "kycText": "Only wallets with approved KYC can invest.",
    "cotasLabel": "Shares (min. {min}{max})",
    "cotasMax": ", max. {n} per investor",
    "total": "Total",
    "equiv": "Equivalent",
    "balance": "Your balance",
    "faucet": "Get test USDT (faucet)",
    "step1": "Step 1 of 2: approve exactly {v} for the offer contract",
    "noUnlimited": ". We never ask for unlimited approval.",
    "approve": "Approve {v}",
    "step2": "Step 2 of 2: ",
    "investN": "Invest in {n} shares",
    "custody": "Funds are held in custody by the contract. Each investment has its own 5-day cooling-off period (a new one doesn’t reopen earlier ones); if the minimum target isn’t reached, everything is refunded.",
    "reached": "Target reached! The offer will close after the cooling-off period and shares will be delivered.",
    "closedIn": "Offer closed. Shares and income in",
    "yourWallet": "your wallet",
    "failed": "The offer was not completed (minimum target not reached or not closed in time).",
    "cancelled": "The offer was cancelled.",
    "refundAll": " Investors can reclaim 100% of the amount.",
    "viewTx": "view transaction {h}",
    "lbl": {
      "withdraw": "Withdrawal",
      "claim": "Share delivery",
      "refund": "Refund",
      "faucet": "Test USDT faucet",
      "approve": "USDT approval",
      "invest": "Investment"
    }
  },
  "tx": {
    "switching": "Switching network in your wallet…",
    "simulating": "Simulating the transaction…",
    "signing": "Confirm in your wallet…",
    "pending": "Waiting for network confirmation…",
    "explorer": "explorer",
    "done": "Done",
    "cancelled": "You cancelled the signature in your wallet.",
    "reverted": "The transaction was reverted on the network.",
    "refused": "The contract rejected the operation ({n}).",
    "gas": "Not enough balance to pay the network gas.",
    "generic": "The operation could not be completed.",
    "e": {
      "NotVerified": "Wallet has no valid KYC in the investor registry.",
      "InvalidState": "The offer is not in the right phase for this operation.",
      "BelowMinimum": "Amount below the minimum per investment.",
      "ExceedsInvestorCap": "Above the per-investor share limit.",
      "ExceedsHardCap": "Not enough shares available in the offer.",
      "TransferAmountMismatch": "Incompatible payment token (transfer fee).",
      "NoCommitment": "You have no investment in this offer.",
      "RecommitAfterWithdrawal": "You withdrew from this offer and cannot invest in it again.",
      "WithdrawalWindowClosed": "The 5-day cooling-off period has ended.",
      "WithdrawalPeriodOpen": "A cooling-off period is still open; closing happens only after it.",
      "NothingToRefund": "There is nothing to refund.",
      "NotFinalized": "The offer has not been closed yet.",
      "AlreadySettled": "Your shares have already been delivered.",
      "MaxSupplyExceeded": "The plant’s share limit has been reached.",
      "MintingNotFinished": "Distributions start only after all shares are delivered.",
      "NothingToClaim": "No income available to claim.",
      "FaucetCooldown": "Faucet already used today — try again later.",
      "FaucetCapReached": "Test faucet limit reached for this wallet.",
      "EnforcedPause": "Operation temporarily paused by the administrator.",
      "ERC20InsufficientBalance": "Insufficient USDT balance.",
      "ERC20InsufficientAllowance": "Insufficient USDT approval — approve the amount first.",
      "AccessControlUnauthorizedAccount": "This wallet is not allowed to perform this operation."
    }
  },
  "sim": {
    "title": "Investment simulator",
    "sub": "Estimate how much you could receive based on the number of shares you choose.",
    "plant": "Plant",
    "pricePerShare": "Price per share",
    "monthlyPerShare": "Monthly distribution (per share)",
    "qty": "Number of shares",
    "total": "Total investment",
    "monthlyEst": "Estimated monthly distribution",
    "annual": "Annual return (estimated)",
    "pa": "{v} p.a.",
    "selic": "Brazil’s Selic rate today",
    "run": "Simulate",
    "scenarios": "Scenarios (estimates)",
    "sc": {
      "conservador": "Conservative",
      "base": "Base",
      "otimista": "Optimistic"
    },
    "hint": {
      "conservador": "P90 generation",
      "base": "P50 generation",
      "otimista": "above-P50 generation"
    },
    "perMonth": "{v}/month",
    "disclaimer": "Scenarios are estimates and do not guarantee returns. Monthly averages over the full term, before investor taxes.",
    "chartTitle": "Cumulative income vs amount invested",
    "chartMeta": "{n} shares · {v} over {y} years",
    "chartAria": "Cumulative income per year compared with the amount invested",
    "cumulative": "Cumulative income",
    "invested": "Amount invested",
    "interest": "Express interest →",
    "withWallet": "Invest with wallet"
  },
  "pf": {
    "meta": "My portfolio",
    "area": "Investor area",
    "nav": {
      "portfolio": "My portfolio",
      "tx": "Transactions",
      "docs": "Documents",
      "profile": "Profile",
      "support": "Support",
      "report": "Report"
    },
    "logout": "Sign out",
    "demoName": "Investor (demo)",
    "demoTitle": "Demo:",
    "demoText": "sample data to explore the portfolio. Nothing here is a real position.",
    "demoExit": "Exit demo",
    "signInTitle": "Sign in with your wallet",
    "signInText": "Your shares, distributions and documents are recorded on the blockchain and appear here when you connect your wallet.",
    "seeDemo": "View a demo portfolio",
    "title": "My portfolio",
    "sub": "Track your investments and portfolio performance.",
    "empty": "You don’t have any shares yet",
    "loading": "Reading your data on the blockchain…",
    "emptyText": "When you invest in a plant, your shares, distributions and documents will appear here.",
    "explore": "Explore plants",
    "demo": "View demo",
    "kpi": {
      "invested": "Total invested",
      "cotas": "Shares",
      "received": "Distributions received",
      "monthly": "Estimated monthly distribution"
    },
    "byPlant": "Allocation by plant",
    "byPlantAria": "Invested amount by plant",
    "distributions": "distributions",
    "evolution": "Portfolio value over time",
    "evolutionSub": "Face value of shares + distributions received",
    "evolutionAria": "Portfolio value over the last 12 months",
    "equity": "Portfolio value",
    "positions": "Your positions",
    "claimable": "Available to claim: {v}",
    "col": {
      "plant": "Plant",
      "cotas": "Shares",
      "invested": "Amount invested",
      "received": "Distributions received",
      "irr": "Return (p.a.)",
      "status": "Status"
    },
    "custody": " · {n} in custody",
    "claimLbl": "Claim {name}",
    "claimBtn": "Claim {v}",
    "details": "View details →",
    "series": {
      "note1": "Statement of the most recent blocks; the full history is in the explorer.",
      "note2": "Couldn’t read the statement right now. Check the history in the explorer."
    }
  },
  "txp": {
    "title": "Transactions",
    "sub": "Investments, distributions and claims from your wallet.",
    "all": "All",
    "k": {
      "aporte": "Investment",
      "distribuicao": "Distribution",
      "resgate": "Income claim",
      "desistencia": "Withdrawal (refund)",
      "reembolso": "Refund",
      "entrega": "Share delivery"
    },
    "loading": "Reading events on the blockchain…",
    "none": "No transactions found.",
    "col": {
      "date": "Date",
      "type": "Type",
      "plant": "Plant",
      "cotas": "Shares",
      "amount": "Amount",
      "receipt": "Receipt"
    },
    "demo": "demo"
  },
  "docp": {
    "title": "Documents",
    "sub": "Reports for the plants in your portfolio, offer terms and receipts.",
    "empty": "No documents yet. Plant reports are also available on",
    "emptyLink": "each plant page",
    "cotasLine": "{n} shares · {city} - {uf}",
    "report": "Investor report (PDF, in Portuguese)",
    "reportPt": "Investor report (PDF)",
    "audit": "Full audit report (PDF)",
    "risks": "Offer risks and terms",
    "verify": "To check that a report is authentic, use",
    "verifyLink": "Verify a report"
  },
  "prof": {
    "title": "Profile",
    "sub": "Your wallet, session and identity verification (KYC).",
    "wallet": "Wallet",
    "address": "Address",
    "network": "Network",
    "session": "Session",
    "sessionOk": "Confirmed by signature",
    "sessionNo": "Not confirmed",
    "confirm": "Confirm access",
    "kyc": "On-chain KYC",
    "kycNoReg": "registry not deployed on this network",
    "kycOk": "verified",
    "kycPending": "pending",
    "explorer": "View wallet in explorer",
    "safety": "We never ask for your recovery phrase. Every transaction is simulated first and you check the exact amount in your wallet.",
    "kycTitle": "Identity verification (KYC)",
    "kycSub": "Required to invest and receive shares."
  },
  "kyc": {
    "verified": "Identity verified",
    "verifiedText": "Your wallet is enabled in the contract’s investor registry (IdentityRegistry).",
    "signFirst": "To submit your KYC data, first prove this wallet is yours by signing a message (free, no transaction).",
    "confirming": "Confirm in your wallet…",
    "signIn": "Sign in with signature",
    "pending": "KYC under review",
    "pendingText": "Request sent on {d} ({name}, {doc}). Once approved, your wallet is registered on-chain and this screen updates automatically.",
    "name": "Full name",
    "country": "Country of tax residence",
    "cpf": "CPF (Brazilian tax ID)",
    "passport": "Passport number",
    "passportLbl": "Passport",
    "email": "Email",
    "consent": "I authorize the processing of my data for identity verification and anti-money-laundering purposes (Brazil’s LGPD art. 7, II and Law 9,613/98) and acknowledge the investment risks.",
    "sending": "Sending…",
    "submit": "Submit for verification",
    "prodNote": "In production, this step includes document validation and liveness check by a KYC provider.",
    "failed": "Could not submit.",
    "badCpf": "Invalid CPF.",
    "foreignNote": "Investors not resident in Brazil undergo an additional compliance review before approval.",
    "approved": "Identity approved",
    "approvedText": "Your wallet was registered in the contract’s investor registry. You can invest now.",
    "approving": "Registering on the blockchain…",
    "testnetAuto": "Testnet: approval is automatic for demonstration. On mainnet, verification is done by a KYC provider.",
    "retry": "Try again"
  },
  "sup": {
    "title": "Support",
    "sub": "FAQ and contact with our team.",
    "q1": "How do I receive distributions?",
    "a1": "The plant’s net revenue is distributed in USDT pro rata to your shares. It stays available in the contract and you claim it whenever you like, in My portfolio.",
    "q2": "Can I withdraw my investment?",
    "a2": "Yes: up to 5 days after each investment, with a full refund by the contract. If the offer misses its minimum target, everyone is refunded.",
    "q3": "Which wallet should I use?",
    "a3": "Any BNB Chain–compatible wallet (Binance Wallet, MetaMask, Rabby, Trust). We recommend a hardware wallet for large amounts.",
    "q4": "Are returns guaranteed?",
    "a4": "No. Returns are model projections based on open data and depend on generation, tariffs and subscriber payments.",
    "q5": "How do I know the report is genuine?",
    "a5": "Each PDF carries its data attached and a SHA-256 hash recorded in the plant’s contract. Check it on Verify a report.",
    "questions": "Questions?",
    "team": "Our team is ready to help.",
    "security": "Security and contracts"
  },
  "como": {
    "meta": "How it works",
    "metaDesc": "A simple, safe and transparent way to invest in solar plants.",
    "h1": "How it works",
    "sub": "Four steps.",
    "s1": "Choose a plant",
    "s1d": "Compare returns, share price and payback.",
    "s1c": "See plants",
    "s2": "Simulate",
    "s2d": "See how much you invest and receive each month.",
    "s2c": "Simulate",
    "s3": "Invest",
    "s3d": "Sign in with your wallet and confirm the investment.",
    "s3c": "Get started",
    "s4": "Get paid every month",
    "s4d": "Track everything in your portfolio.",
    "s4c": "My portfolio",
    "faq": "Frequently asked questions",
    "q1": "What do I buy when I invest?",
    "a1": "Digital shares (tokens) of a special purpose vehicle (SPV) that owns the plant. Net energy revenue is distributed in USDT pro rata to your shares.",
    "q2": "Where does the income come from?",
    "a2": "The plant generates energy credits assigned to subscribers who get a discount on their power bill (shared generation, Brazil’s Law 14,300/2022). After operations, insurance, taxes and management fees, the rest goes to shareholders.",
    "q3": "How do returns compare with Brazil’s Selic rate?",
    "a3": "Each plant shows its estimated return next to Brazil’s Selic, CDI, inflation-linked Treasury (IPCA+) and savings rates over the same horizon. The PDF report includes this comparison.",
    "q4": "What if the offer misses its target?",
    "a4": "The contract refunds every investor in full. You can also withdraw up to 5 days after each investment.",
    "q5": "Do I need a crypto wallet?",
    "a5": "Yes. Sign-in and investments use a BNB Chain wallet (Binance Wallet, MetaMask, Rabby or Trust). We never ask for your recovery phrase.",
    "more": "Contract details and protections in",
    "moreLink": "Security"
  },
  "about": {
    "meta": "About us",
    "metaDesc": "Aferi Capital connects people to real clean-energy generation projects.",
    "h1": "About Aferi Capital",
    "tag": "Solar energy that creates value.",
    "p1": "Aferi Capital is an investment platform for solar plants, connecting people to real clean and renewable energy projects.",
    "p2": "Our purpose is to make solar investing more accessible, transparent and safe, with a specialist team across the whole process: from technical due diligence to distribution tracking.",
    "p3": "Every number on the platform comes from an open model fed by public satellite data (NASA POWER, PVGIS), Brazil’s Central Bank and IBGE — and anyone can verify every report.",
    "boxTitle": "Real solar assets, analyzed with open data and closely monitored.",
    "boxText": "Every listed plant goes through technical, economic and regulatory due diligence before reaching the platform.",
    "values": "Our values",
    "v1": "Transparency",
    "v1d": "Clear, up-to-date information: open data, assumptions and sources for every number.",
    "v2": "Security",
    "v2d": "Contracts tested and reviewed in-house, with an external audit planned before mainnet; funds stay in the contract until the offer closes.",
    "v3": "Sustainability",
    "v3d": "Clean energy for a better future, with avoided CO₂ measured per plant.",
    "v4": "Innovation",
    "v4d": "Technology working for your investment: digital shares and verifiable reports.",
    "cta": "Join us in the energy transition.",
    "ctaBtn": "Explore plants"
  },
  "nf": {
    "title": "Page not found",
    "text": "The plant or page you’re looking for doesn’t exist.",
    "cta": "See plants"
  },
  "err": {
    "title": "Something went wrong",
    "text": "This page couldn’t load right now. Please try again shortly.",
    "retry": "Try again"
  },
  "rel": {
    "meta": "Performance report",
    "title": "Performance report",
    "sub": "Your advisor explains how your portfolio is doing and suggests next steps.",
    "download": "Download PDF report",
    "downloading": "Generating PDF…",
    "downloaded": "Report downloaded.",
    "signIn": "Confirm session and download PDF",
    "signInHint": "For security, the portfolio PDF is only generated after you sign the login message (SIWE), with no gas fee.",
    "demoPdf": "The demo PDF uses sample data and is marked as such on every page.",
    "errAuth": "Session expired. Confirm the session with your wallet and try again.",
    "errRate": "Too many requests. Please wait a minute.",
    "errGeneric": "Could not generate the PDF right now. Please try again shortly.",
    "loading": "Reading your wallet…"
  },
  "cv": {
    "lp": {
      "cta": "Invest now",
      "simulate": "Simulate returns"
    },
    "proof": {
      "aria": "Verifiable platform facts",
      "plants": "{n} plants listed",
      "illustrative": "illustrative projects",
      "mwp": "{v} MWp of capacity",
      "open": "{n} open offerings",
      "contracts": "Contracts verifiable on the blockchain",
      "contractsSoon": "Contracts on the blockchain, addresses published at launch",
      "audit": "Auditable report with SHA-256",
      "cvm": "Notices and rules under CVM Resolution 88"
    },
    "vit": {
      "simulate": "Simulate an investment"
    },
    "sticky": {
      "aria": "Invest in this plant",
      "price": "Share at {v}",
      "monthly": "≈ {v}/month per share",
      "invest": "Invest",
      "simulate": "Simulate"
    },
    "trust": {
      "title": "Transparency and security",
      "contract": "Token contract verifiable in the explorer",
      "contractSoon": "Contract addresses published here at deployment",
      "report": "Audit report with SHA-256 hash",
      "verify": "Check authenticity on Verify",
      "cvm": "Withdrawal within 5 days, modelled on CVM Resolution 88"
    },
    "lm": {
      "title": "Get this simulation by email",
      "text": "We send the simulation summary with the plant’s audit report. No commitment, no spam.",
      "email": "Your email",
      "consent": "I authorize Aferi Capital to send me this simulation and contact me about it. I can ask for my data to be deleted at any time.",
      "submit": "Send it to me",
      "done": "Done! The simulation will be sent to {email}.",
      "download": "Download the plant report now (PDF)"
    },
    "form": {
      "errEmail": "Enter a valid email, such as name@example.com.",
      "errName": "Use at least 2 letters or leave it blank.",
      "errPhone": "Use only digits, spaces and ( ) + -.",
      "errCotas": "Enter a whole number from 1.",
      "errConsent": "Tick the authorization so we can reply.",
      "required": "Only email and authorization are required.",
      "nameOpt": "What should we call you?",
      "more": "Add phone and message",
      "sending": "Sending…",
      "next": "Meanwhile, you can:",
      "nextSim": "Simulate returns",
      "nextReport": "Download the plant report",
      "nextPlants": "See open plants"
    }
  },
  "sec": {
    "botFailed": "We couldn’t confirm you’re not a robot. Please try sending again."
  },
  "pd": {
    "nav": {
      "aria": "Plant dashboard sections",
      "sobre": "Overview",
      "performance": "Performance",
      "retorno": "Returns",
      "riscos": "Risks",
      "protecao": "Protection",
      "tecnico": "Technical data",
      "documentos": "Documents"
    },
    "hero": {
      "since": "operating since {d}",
      "cod": "operation expected {d}"
    },
    "seal": {
      "aria": "Verification seals",
      "data": "Auditable data (SHA-256)",
      "onchain": "Contract verifiable on-chain",
      "onchainSoon": "On-chain contract published at launch",
      "kyc": "KYC required",
      "escrow": "Escrow held by the contract",
      "escrowSoon": "Contract escrow at launch"
    },
    "art": "Illustration of {name} (not a real photo)",
    "asideAria": "Invest in this plant",
    "sum": {
      "title": "Decision summary",
      "irr": "Projected return (IRR)",
      "irrUnit": "per year · nominal · estimated, before taxes",
      "rangeAria": "Likely IRR range from {lo} to {hi}; CDI at {cdi}",
      "range": "Likely range (P10–P90): {lo} to {hi}",
      "cdi": "CDI today {v}",
      "belowCdi": "In {n} Monte Carlo simulations, {p} of scenarios fell below the CDI rate.",
      "monthly": "Estimated income per share",
      "monthlyHint": "per month, term average",
      "payback": "Payback",
      "paybackHint": "estimated (base case)",
      "price": "Share price",
      "min": "minimum investment {v}",
      "term": "Income term",
      "termHint": "monthly distributions",
      "invest": "Invest now",
      "simulate": "Simulate income",
      "report": "Download report (PDF)",
      "note": "All figures are model projections and estimates, before investor taxes — not a guarantee of returns. There is a risk of lower-than-expected generation, regulatory change and loss of capital."
    },
    "win": {
      "open": "Closes in {n} days · {d}",
      "openToday": "Last chance: closes today",
      "openNoEnd": "Offer open",
      "upcoming": "Opens in {n} days · {d}",
      "closed": "Period ended on {d}",
      "tbd": "Offer period to be announced",
      "prep": "Offer in preparation"
    },
    "fund": {
      "title": "Funding",
      "onchain": "read from the contract",
      "demo": "illustrative figure",
      "target": "Target {v} ({t} shares) · minimum {n} shares",
      "preLaunch": "Live funding, read from the contract, appears here once the offer is published on the blockchain.",
      "closedNoData": "Offer closed; final figures are in the plant report.",
      "of": "of a {v} target",
      "cotas": "{s} of {t} shares ({p}%)",
      "softOk": "minimum target reached",
      "softLeft": "{n} shares to the minimum target",
      "investors": "{n} investors"
    },
    "ch": {
      "p50": "P50 (most likely)",
      "p90": "P90 (conservative)",
      "genAria": "Estimated monthly generation P50 and P90 in MWh",
      "ghi": "Global horizontal irradiance",
      "ghiAria": "Average daily global horizontal irradiance by month",
      "inv": "Inv.",
      "cfNet": "Net cash flow",
      "cfCum": "Cumulative cash flow",
      "cfView": "Cash flow view",
      "annual": "Annual",
      "cumulative": "Cumulative",
      "cfAria": "Projected investor cash flow ({m}), in reais",
      "irrNominal": "Nominal IRR",
      "runs": "simulations",
      "scenarios": "Scenarios",
      "ofRuns": "{v} of {n}",
      "mcAria": "IRR distribution from Monte Carlo simulation; red bars are below the CDI",
      "unfavorable": "Unfavorable case",
      "favorable": "Favorable case",
      "irr": "IRR",
      "base": "Base",
      "tornadoAria": "IRR sensitivity by variable, in percentage points (tornado)",
      "final1000": "Final value of R$ 1,000",
      "bmAria": "Comparison of the estimated final value of R$ 1,000 across investments",
      "forecastEnergy": "Forecast energy",
      "forecastTip": "Energy {e} MWh · irradiance {g} kWh/m² · clouds {c}% · max {t} °C",
      "forecastAria": "Generation forecast for the coming days"
    },
    "sens": {
      "generation": "Energy generation",
      "tariff": "Energy tariff",
      "capex": "CAPEX (build cost)",
      "opex": "OPEX (O&M, insurance, land)",
      "discount": "Discount rate",
      "clientDiscount": "Subscriber discount",
      "fioB": "Grid fee “Fio B” (Law 14,300/2022)"
    },
    "bm": {
      "ufv": "This plant (income only)",
      "ufvCdi": "This plant + income in CDI",
      "cdi": "CDI (100% CDB)",
      "ipca": "Treasury IPCA+ bond",
      "poup": "Savings account"
    },
    "gen": {
      "p90": "P90 (conservative)",
      "compare": "History vs projection",
      "ariaCompare": "estimated history compared with the P50 projection",
      "totalP50": "P50 projection · year 1",
      "totalP90": "Conservative P90 · year 1",
      "vsP50": "{v} vs P50",
      "noHistory": "not available yet",
      "cmpNote": "Compared over the {n} months of {y} with history."
    },
    "live": {
      "title": "Right now at the plant",
      "sub": "Real-time estimate and forecast for the coming days",
      "unavailable": "Live conditions are unavailable right now (Open-Meteo did not respond). The analysis uses historical data.",
      "where": "{c} · {h} (Brasília time)",
      "power": "Estimated power",
      "load": "{p} of AC capacity",
      "poa": "on the modules",
      "clouds": "{p}% cloud cover",
      "forecast": "Generation forecast — next {n} days",
      "note": "Estimated by the plant model from Open-Meteo hourly forecasts (not an inverter reading)."
    },
    "sim": {
      "qty": "Number of shares",
      "min": "minimum {n}",
      "valueText": "{n} shares, {v}",
      "qtyNum": "Number of shares (numeric)",
      "invest": "Investment",
      "share": "{p} stake in the plant",
      "monthly": "Average monthly income*",
      "y1": "Year-1 income*",
      "total": "Total over {n} years*",
      "multiple": "{v}× the amount invested",
      "payback": "Payback*",
      "cmp": "Over the same term: reinvesting the income in CDI, {inv} would reach {ufv}; putting it all straight into CDI (after income tax), {cdi}.",
      "cta": "Invest with {n} shares",
      "note": "*Base-case (P50) projection in nominal reais, before investor taxes. Not a guarantee of income."
    },
    "perf": {
      "lead": "How much the plant should generate, with what confidence, and how the projection compares with satellite-measured weather.",
      "p50": "Annual generation P50",
      "p50Hint": "most likely · year 1",
      "p90": "Annual generation P90",
      "p90Hint": "90% chance of exceeding",
      "yield": "Specific yield",
      "yieldHint": "kWh per kWp per year",
      "pr": "Performance ratio",
      "prHint": "system efficiency",
      "cf": "Capacity factor",
      "cfHint": "energy ÷ maximum output",
      "co2": "CO₂ avoided",
      "co2Hint": "per year (Brazilian grid factor)",
      "excTitle": "Exceedance probability",
      "excSub": "Chance that the plant generates at least this much in a year.",
      "chance": "{p}% chance",
      "unc": "Total uncertainty {t} (weather variability {i}, solar data {r}, model {m}).",
      "cross": "Cross-checked with {s}: {v} MWh/year ({dev})."
    },
    "exc": {
      "p50": "P50 · most likely",
      "p75": "P75",
      "p90y10": "P90 · 10-year average",
      "p90": "P90 · single year",
      "p99": "P99 · extreme case"
    },
    "ret": {
      "lead": "Scenarios, metrics, simulation and comparison with fixed income — all model estimates, before taxes.",
      "energy": "generation at {p} of P50",
      "irrYear": "projected IRR per year",
      "monthly": "{v} per month per share",
      "scenNote": "Conservative uses P90 generation; optimistic mirrors it around P50. Same costs and tariffs as the base case.",
      "npv": "NPV",
      "npvHint": "discount rate {v} p.a.",
      "irrReal": "Real IRR",
      "irrRealHint": "above inflation (IPCA)",
      "moic": "Capital multiple",
      "moicHint": "distributions ÷ investment over {n} years",
      "y1": "Year-1 yield",
      "y1Hint": "term average {v}",
      "simTitle": "Simulate your investment",
      "simSub": "Choose the number of shares and see the estimated base-case income.",
      "bmTitle": "What R$ 1,000 becomes in {n} years",
      "bmSub": "Estimated final values, compared with CDI, Treasury IPCA+ and savings.",
      "bmHow": "How each value was calculated",
      "bmNote": "This plant’s value is gross (token taxation should be checked with an accountant); CDI and Treasury are net of 15% income tax.",
      "cfTitle": "Projected investor cash flow",
      "cfMeta": "raise {c} · capital back in {p}",
      "cfSub": "Cumulative: when the curve crosses zero, the invested capital is back (base-case estimate)."
    },
    "scen": {
      "conservador": "Conservative (P90)",
      "base": "Base (P50)",
      "otimista": "Optimistic"
    },
    "risk": {
      "lead": "What could go wrong, how much it weighs on the projected return and what reduces each risk.",
      "stress": "Stress test: IRR {v} ({pp} pp)",
      "gen": {
        "t": "Lower-than-expected generation",
        "d": "Less sun, dirtier modules or more downtime than planned reduce the energy sold.",
        "m": "P50 projection with a stated {u} uncertainty; the conservative (P90) case is also shown.",
        "mCross": "Model cross-checked with {s} ({dev})."
      },
      "reg": {
        "t": "Regulatory or tariff change",
        "d": "New distributed-generation rules or lower-than-expected tariff adjustments change revenue.",
        "m": "The “Fio B” transition set by Law 14,300/2022 is already in the cash flow; the stress test shows the effect of full early charging."
      },
      "demand": {
        "t": "Defaults and demand",
        "d": "Subscribers who don’t pay, uncompensated energy or larger discounts to attract customers reduce revenue.",
        "m": "A {p} revenue loss is already deducted in the model.",
        "mPpa": "The energy has an active purchase agreement (PPA)."
      },
      "cost": {
        "t": "Higher-than-expected costs",
        "d": "More expensive maintenance, insurance, land or inverter replacement lowers the income distributed.",
        "m": "O&M, insurance, land lease and inverter replacement are already in the cash flow.",
        "mBuild": "Plant under construction: if the minimum target is not reached, the contract refunds the money; O&M, insurance and inverter replacement are already in the flow."
      },
      "liq": {
        "t": "Liquidity",
        "d": "Shares only move between KYC-approved wallets; there is no guaranteed market or buyback.",
        "m": "Income is paid monthly for {n} years: the projected return does not depend on reselling the share."
      },
      "tech": {
        "t": "Smart contract and wallet",
        "d": "A code bug or losing your wallet key could affect access to the shares.",
        "m": "Immutable contracts, internal audit with no critical, high or medium findings and invariant tests; a compromised wallet can be recovered by compliance. An external audit is recommended before mainnet."
      },
      "pay": {
        "t": "Payment currency (USDT)",
        "d": "You invest in USDT (BEP-20), issued by a third party; the USDT/BRL rate varies.",
        "m": "The share price is fixed in the offering contract and funds stay in escrow until closing; approvals only for the exact purchase amount."
      },
      "p10": "Pessimistic IRR (P10)",
      "p10Hint": "9 in 10 scenarios above",
      "p50": "Median IRR (P50)",
      "p50Hint": "half of scenarios above",
      "p90": "Optimistic IRR (P90)",
      "p90Hint": "1 in 10 scenarios above",
      "belowCdi": "Chance IRR < CDI",
      "npvNeg": "negative NPV in {p}",
      "listTitle": "Main risks and how they are mitigated",
      "mitLabel": "Mitigation",
      "mcTitle": "Return distribution · {n} scenarios",
      "mcSub": "Monte Carlo draws weather, costs, tariff and inflation; red bars fall below the CDI rate.",
      "tornadoTitle": "What moves the IRR most",
      "tornadoSub": "Change in percentage points from the {v} base."
    },
    "cond": {
      "title": "Offer terms",
      "softL": "Minimum target",
      "soft": "{n} shares ({v}). If not reached, the contract refunds the full amount.",
      "withdrawL": "Withdrawal",
      "withdraw": "Up to 5 days after each investment, with a full refund.",
      "custodyL": "Custody",
      "custody": "Payment (USDT) stays in the offering contract until closing; shares are delivered afterwards.",
      "termL": "Term",
      "term": "{n} years of monthly net revenue distributions.",
      "periodL": "Period",
      "period": "{a} to {b}.",
      "periodTbd": "To be announced.",
      "liqL": "Liquidity",
      "liq": "Shares only move between KYC-approved wallets; no buyback is guaranteed."
    },
    "ill": {
      "t": "Illustrative project",
      "d": "Location, regulatory rules and solar resource are real; engineering, CAPEX, subscription and tokenization are market assumptions to demonstrate the platform."
    },
    "op": {
      "t": "Operating since {d}",
      "d": "Metrics consider cash flows since the shares were issued ({y}). The return for new investors depends on the price paid per share."
    },
    "ng": {
      "t": "Returns are not guaranteed",
      "d": "Model projections, before investor taxes. There is a risk of lower generation, regulatory change, subscriber defaults and loss of capital."
    },
    "prot": {
      "title": "How your money is protected",
      "lead": "Rules written in public contracts on the blockchain, explained in plain language. Protection is not a guarantee of returns.",
      "planned": "This offer’s contracts are not yet published on the blockchain. The protections below describe the rules of the code to be published at launch and apply only from then on.",
      "flowTitle": "Where your money goes",
      "step": "Step {n}",
      "s1": {
        "t": "You invest from your wallet",
        "d": "USDT leaves your wallet directly; nothing goes through a company account."
      },
      "s2": {
        "t": "Held in escrow by the contract",
        "d": "Funds wait in the offering contract until closing, with withdrawal within 5 days."
      },
      "s3": {
        "t": "Shares in your wallet",
        "d": "Once the target is met, you receive tokens restricted to KYC wallets."
      },
      "s4": {
        "t": "Income paid on-chain",
        "d": "The plant’s net revenue is shared monthly, in proportion to your shares."
      },
      "refundT": "What if the offer doesn’t close?",
      "refundD": "Minimum not reached, offer cancelled or not closed in time: each investor withdraws 100% of the amount directly from the contract.",
      "c1": {
        "t": "Contract escrow",
        "d": "During the raise the money stays in a public contract, not a company account."
      },
      "c2": {
        "t": "Refund if the target fails",
        "d": "If the minimum of {n} shares is not reached, each investor withdraws the full amount."
      },
      "c3": {
        "t": "KYC-restricted token",
        "d": "Shares only transfer between wallets verified in the on-chain identity registry."
      },
      "c4": {
        "t": "Your key, your assets",
        "d": "Non-custodial platform: USDT approvals only for the exact amount, and every transaction is simulated before you sign."
      },
      "c5": {
        "t": "No-proxy contracts, internally reviewed",
        "d": "The published code is what runs, with no later upgrade. Replacing the administrator has a 2-day delay; pause and compliance functions take effect immediately. External audit before mainnet."
      },
      "c6": {
        "t": "Auditable data",
        "d": "Each analysis has a SHA-256 fingerprint ({h}…) printed on the PDF and verifiable by anyone."
      },
      "onchainTitle": "On-chain transparency",
      "onchainSub": "Contracts and documents recorded on the blockchain.",
      "explorer": "View the token contract in the explorer",
      "auditTitle": "Contract audit",
      "auditD": "Internal audit no. 2 (Dec 2026) found no critical, high or medium issues; low findings were fixed or mitigated, with property-based tests and static analysis.",
      "auditNote": "An internal review does not replace an external audit, which is recommended before raising on mainnet.",
      "more": "Security and contracts in detail"
    },
    "tec": {
      "lead": "Equipment, site, data sources and model assumptions — for those who want to check every number."
    },
    "doc": {
      "lead": "Reports made from this analysis, with a verifiable fingerprint.",
      "hashTitle": "This analysis’s fingerprint",
      "hashD": "The canonical JSON is attached to the PDFs and reproduces this SHA-256: if any number changes, the hash changes.",
      "hashDate": "Analysis dated {d}. The page, the data file and the PDFs all use it.",
      "verify": "Verify a report’s authenticity →"
    }
  },
  "oc": {
    "notDeployed": "Contracts not yet deployed on {c}.",
    "soon": "Addresses will be published here and can be checked in the network explorer.",
    "hash": "Fingerprint of this analysis (SHA-256):",
    "issued": "Shares issued",
    "issuedV": "{a} of {b}",
    "distributed": "Income distributed",
    "custody": "Held in the offering",
    "investors": "Investors",
    "token": "Token",
    "offering": "Offering",
    "registry": "KYC registry",
    "docs": "Documents registered in the contract",
    "noDocs": "No documents registered yet.",
    "registered": "registered on {d}",
    "verify": "Verify a PDF report →",
    "wiringOk": "Contracts checked against the official list",
    "wiringBad": "Warning: the on-chain offering does not match the official address list."
  }
};
