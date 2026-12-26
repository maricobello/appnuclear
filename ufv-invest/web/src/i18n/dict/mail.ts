/* Gerado por scripts/i18n/gerar.py a partir de scripts/i18n/textos_*.py — edite lá e rode npm run i18n. */
import type { Locale } from "../config";
import type { Dict } from "./pt";

export const mailTexts: Record<Locale, { mail: Dict["mail"]; status: Dict["status"]; ill: Dict["pd"]["ill"] }> = {
  "pt": {
    "mail": {
      "tipo": {
        "interesse": "Interesse",
        "suporte": "Fale conosco",
        "simulacao": "Simulação por e-mail"
      },
      "risk": "Aviso de risco: investir em cotas de usinas pode resultar na perda de todo o capital investido; as cotas têm baixa liquidez e não há garantia de retorno.",
      "essential": "Antes de investir, entenda as informações essenciais da oferta.",
      "noSeed": "A Aferi Capital nunca pede sua frase de recuperação (seed) nem sua chave privada.",
      "why": "Você recebeu esta mensagem porque este endereço foi informado num formulário de {site}.",
      "optout": "Excluir meus dados e parar de receber mensagens",
      "confirm": {
        "subject": "Confirme seu e-mail · Aferi Capital",
        "received": "Recebemos seu pedido (protocolo {p}).",
        "receivedPlant": "Recebemos seu pedido sobre a {usina} (protocolo {p}).",
        "ask": "Confirme que este e-mail é seu para receber o aviso de abertura das ofertas que você acompanha e as respostas da nossa equipe.",
        "button": "Confirmar meu e-mail",
        "ignore": "Não foi você? Ignore esta mensagem: sem a confirmação não enviamos avisos, e o cadastro é apagado automaticamente em 90 dias."
      },
      "sim": {
        "subject": "Sua simulação · Aferi Capital",
        "title": "Sua simulação: {n} cotas da {usina}.",
        "note": "Os valores estimados ficam no simulador e no relatório, junto com as premissas do cálculo.",
        "open": "Abrir a simulação",
        "report": "Relatório da usina (PDF)"
      },
      "offer": {
        "subject": "Oferta aberta: {usina}",
        "label": "Material publicitário",
        "intro": "Você pediu para ser avisado sobre a {usina}. A oferta pública de cotas desta usina está aberta na plataforma da Aferi Capital.",
        "typeL": "Valor mobiliário",
        "type": "Cotas digitais ({symbol}) com direito à distribuição da receita líquida da usina",
        "minL": "Meta mínima",
        "maxL": "Meta máxima",
        "ticketL": "Investimento mínimo",
        "issuerL": "Emissor",
        "issuer": "{emissor}: usina solar de {mwp} MWp em {local}, {status}.",
        "cta": "Ver as informações essenciais da oferta",
        "why": "Você recebeu este aviso porque confirmou seu interesse nesta usina em {site}."
      },
      "team": {
        "subject": "Novo contato ({tipo}) · {p}",
        "subjectAgain": "Novo pedido de contato já cadastrado ({tipo}) · {p}",
        "intro": "Chegou um pedido pelo formulário do site. Responda pelo e-mail do contato e não repasse dados pessoais por outros canais.",
        "tipoL": "Tipo",
        "usinaL": "Usina",
        "cotasL": "Cotas pretendidas",
        "origemL": "Origem",
        "idiomaL": "Idioma",
        "emailL": "E-mail",
        "nomeL": "Nome",
        "telefoneL": "Telefone",
        "mensagemL": "Mensagem",
        "atribuicaoL": "Primeiro toque",
        "confirmadoL": "E-mail confirmado",
        "pedidosL": "Pedidos deste e-mail",
        "yes": "Sim",
        "no": "Não",
        "open": "Abrir no painel de leads"
      }
    },
    "status": {
      "operacao": "Em operação",
      "implantacao": "Em implantação",
      "encerrada": "Oferta encerrada"
    },
    "ill": {
      "t": "Projeto ilustrativo",
      "d": "Local, regras regulatórias e recurso solar são reais; engenharia, CAPEX, subscrição e tokenização são hipóteses de mercado para demonstrar a plataforma."
    }
  },
  "en": {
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
    "status": {
      "operacao": "Operating",
      "implantacao": "Under construction",
      "encerrada": "Offer closed"
    },
    "ill": {
      "t": "Illustrative project",
      "d": "Location, regulatory rules and solar resource are real; engineering, CAPEX, subscription and tokenization are market assumptions to demonstrate the platform."
    }
  },
  "es": {
    "mail": {
      "tipo": {
        "interesse": "Interés",
        "suporte": "Contacto",
        "simulacao": "Simulación por correo"
      },
      "risk": "Aviso de riesgo: invertir en participaciones de plantas puede resultar en la pérdida de todo el capital invertido; las participaciones tienen baja liquidez y no hay garantía de retorno.",
      "essential": "Antes de invertir, entiende la información esencial de la oferta.",
      "noSeed": "Aferi Capital nunca pide tu frase de recuperación (seed) ni tu clave privada.",
      "why": "Recibiste este mensaje porque esta dirección se indicó en un formulario de {site}.",
      "optout": "Eliminar mis datos y dejar de recibir mensajes",
      "confirm": {
        "subject": "Confirma tu correo · Aferi Capital",
        "received": "Recibimos tu solicitud (protocolo {p}).",
        "receivedPlant": "Recibimos tu solicitud sobre {usina} (protocolo {p}).",
        "ask": "Confirma que este correo es tuyo para recibir el aviso de apertura de las ofertas que sigues y las respuestas de nuestro equipo.",
        "button": "Confirmar mi correo",
        "ignore": "¿No fuiste tú? Ignora este mensaje: sin la confirmación no enviamos avisos y el registro se elimina automáticamente en 90 días."
      },
      "sim": {
        "subject": "Tu simulación · Aferi Capital",
        "title": "Tu simulación: {n} participaciones de {usina}.",
        "note": "Los valores estimados están en el simulador y en el informe, junto con las premisas del cálculo.",
        "open": "Abrir la simulación",
        "report": "Informe de la planta (PDF)"
      },
      "offer": {
        "subject": "Oferta abierta: {usina}",
        "label": "Material publicitario",
        "intro": "Pediste que te avisáramos sobre {usina}. La oferta pública de participaciones de esta planta está abierta en la plataforma de Aferi Capital.",
        "typeL": "Valor mobiliario",
        "type": "Participaciones digitales ({symbol}) con derecho a la distribución del ingreso neto de la planta",
        "minL": "Meta mínima",
        "maxL": "Meta máxima",
        "ticketL": "Inversión mínima",
        "issuerL": "Emisor",
        "issuer": "{emissor}: planta solar de {mwp} MWp en {local}, {status}.",
        "cta": "Ver la información esencial de la oferta",
        "why": "Recibiste este aviso porque confirmaste tu interés en esta planta en {site}."
      },
      "team": {
        "subject": "Nuevo contacto ({tipo}) · {p}",
        "subjectAgain": "Nueva solicitud de un contacto ya registrado ({tipo}) · {p}",
        "intro": "Llegó una solicitud por el formulario del sitio. Responde al correo del contacto y no compartas datos personales por otros canales.",
        "tipoL": "Tipo",
        "usinaL": "Planta",
        "cotasL": "Participaciones previstas",
        "origemL": "Origen",
        "idiomaL": "Idioma",
        "emailL": "Correo",
        "nomeL": "Nombre",
        "telefoneL": "Teléfono",
        "mensagemL": "Mensaje",
        "atribuicaoL": "Primer contacto",
        "confirmadoL": "Correo confirmado",
        "pedidosL": "Solicitudes de este correo",
        "yes": "Sí",
        "no": "No",
        "open": "Abrir en el panel de leads"
      }
    },
    "status": {
      "operacao": "En operación",
      "implantacao": "En construcción",
      "encerrada": "Oferta cerrada"
    },
    "ill": {
      "t": "Proyecto ilustrativo",
      "d": "Ubicación, reglas regulatorias y recurso solar son reales; ingeniería, CAPEX, suscripción y tokenización son hipótesis de mercado para demostrar la plataforma."
    }
  },
  "fr": {
    "mail": {
      "tipo": {
        "interesse": "Intérêt",
        "suporte": "Contact",
        "simulacao": "Simulation par e-mail"
      },
      "risk": "Avertissement : investir dans des parts de centrales peut entraîner la perte de la totalité du capital investi ; les parts sont peu liquides et aucun rendement n’est garanti.",
      "essential": "Avant d’investir, prenez connaissance des informations essentielles de l’offre.",
      "noSeed": "Aferi Capital ne demande jamais votre phrase de récupération (seed) ni votre clé privée.",
      "why": "Vous recevez ce message car cette adresse a été saisie dans un formulaire de {site}.",
      "optout": "Supprimer mes données et ne plus recevoir de messages",
      "confirm": {
        "subject": "Confirmez votre e-mail · Aferi Capital",
        "received": "Nous avons bien reçu votre demande (référence {p}).",
        "receivedPlant": "Nous avons bien reçu votre demande concernant {usina} (référence {p}).",
        "ask": "Confirmez que cette adresse vous appartient pour recevoir l’avis d’ouverture des offres que vous suivez et les réponses de notre équipe.",
        "button": "Confirmer mon e-mail",
        "ignore": "Ce n’était pas vous ? Ignorez ce message : sans confirmation, nous n’envoyons aucun avis et l’inscription est supprimée automatiquement au bout de 90 jours."
      },
      "sim": {
        "subject": "Votre simulation · Aferi Capital",
        "title": "Votre simulation : {n} parts de {usina}.",
        "note": "Les montants estimés figurent dans le simulateur et le rapport, avec les hypothèses de calcul.",
        "open": "Ouvrir la simulation",
        "report": "Rapport de la centrale (PDF)"
      },
      "offer": {
        "subject": "Offre ouverte : {usina}",
        "label": "Communication à caractère promotionnel",
        "intro": "Vous avez demandé à être prévenu au sujet de {usina}. L’offre publique de parts de cette centrale est ouverte sur la plateforme Aferi Capital.",
        "typeL": "Valeur mobilière",
        "type": "Parts numériques ({symbol}) donnant droit à la distribution du revenu net de la centrale",
        "minL": "Objectif minimum",
        "maxL": "Objectif maximum",
        "ticketL": "Investissement minimum",
        "issuerL": "Émetteur",
        "issuer": "{emissor} : centrale solaire de {mwp} MWc à {local}, {status}.",
        "cta": "Voir les informations essentielles de l’offre",
        "why": "Vous recevez cet avis car vous avez confirmé votre intérêt pour cette centrale sur {site}."
      },
      "team": {
        "subject": "Nouveau contact ({tipo}) · {p}",
        "subjectAgain": "Nouvelle demande d’un contact existant ({tipo}) · {p}",
        "intro": "Une demande est arrivée via le formulaire du site. Répondez à l’e-mail du contact et ne transmettez pas de données personnelles par d’autres canaux.",
        "tipoL": "Type",
        "usinaL": "Centrale",
        "cotasL": "Parts envisagées",
        "origemL": "Origine",
        "idiomaL": "Langue",
        "emailL": "E-mail",
        "nomeL": "Nom",
        "telefoneL": "Téléphone",
        "mensagemL": "Message",
        "atribuicaoL": "Premier contact",
        "confirmadoL": "E-mail confirmé",
        "pedidosL": "Demandes de cet e-mail",
        "yes": "Oui",
        "no": "Non",
        "open": "Ouvrir dans le panneau des leads"
      }
    },
    "status": {
      "operacao": "En exploitation",
      "implantacao": "En construction",
      "encerrada": "Offre clôturée"
    },
    "ill": {
      "t": "Projet illustratif",
      "d": "Emplacement, règles réglementaires et ressource solaire sont réels ; ingénierie, CAPEX, souscription et tokenisation sont des hypothèses de marché pour démontrer la plateforme."
    }
  },
  "de": {
    "mail": {
      "tipo": {
        "interesse": "Interesse",
        "suporte": "Kontakt",
        "simulacao": "Simulation per E-Mail"
      },
      "risk": "Risikohinweis: Eine Investition in Anteile an Solarparks kann zum Verlust des gesamten eingesetzten Kapitals führen; die Anteile sind wenig liquide, und eine Rendite ist nicht garantiert.",
      "essential": "Machen Sie sich vor einer Investition mit den wesentlichen Informationen zum Angebot vertraut.",
      "noSeed": "Aferi Capital fragt nie nach Ihrer Wiederherstellungsphrase (Seed) oder Ihrem privaten Schlüssel.",
      "why": "Sie erhalten diese Nachricht, weil diese Adresse in einem Formular auf {site} angegeben wurde.",
      "optout": "Meine Daten löschen und keine Nachrichten mehr erhalten",
      "confirm": {
        "subject": "Bestätigen Sie Ihre E-Mail-Adresse · Aferi Capital",
        "received": "Wir haben Ihre Anfrage erhalten (Vorgangsnummer {p}).",
        "receivedPlant": "Wir haben Ihre Anfrage zu {usina} erhalten (Vorgangsnummer {p}).",
        "ask": "Bitte bestätigen Sie, dass diese Adresse Ihnen gehört, damit Sie Hinweise zur Eröffnung der Angebote, die Sie verfolgen, und Antworten unseres Teams erhalten.",
        "button": "E-Mail-Adresse bestätigen",
        "ignore": "Das waren nicht Sie? Ignorieren Sie diese Nachricht: Ohne Bestätigung senden wir keine Hinweise, und der Eintrag wird nach 90 Tagen automatisch gelöscht."
      },
      "sim": {
        "subject": "Ihre Simulation · Aferi Capital",
        "title": "Ihre Simulation: {n} Anteile an {usina}.",
        "note": "Die geschätzten Werte finden Sie im Rechner und im Bericht, zusammen mit den zugrunde liegenden Annahmen.",
        "open": "Simulation öffnen",
        "report": "Bericht des Solarparks (PDF)"
      },
      "offer": {
        "subject": "Angebot eröffnet: {usina}",
        "label": "Werbematerial",
        "intro": "Sie wollten über {usina} informiert werden. Das öffentliche Angebot von Anteilen an diesem Solarpark ist auf der Plattform von Aferi Capital eröffnet.",
        "typeL": "Wertpapier",
        "type": "Digitale Anteile ({symbol}) mit Anspruch auf Ausschüttung der Nettoerlöse des Solarparks",
        "minL": "Mindestziel",
        "maxL": "Höchstziel",
        "ticketL": "Mindestinvestition",
        "issuerL": "Emittent",
        "issuer": "{emissor}: Solarpark mit {mwp} MWp in {local}, {status}.",
        "cta": "Wesentliche Informationen zum Angebot ansehen",
        "why": "Sie erhalten diesen Hinweis, weil Sie Ihr Interesse an diesem Solarpark auf {site} bestätigt haben."
      },
      "team": {
        "subject": "Neuer Kontakt ({tipo}) · {p}",
        "subjectAgain": "Neue Anfrage eines bestehenden Kontakts ({tipo}) · {p}",
        "intro": "Über das Formular der Website ist eine Anfrage eingegangen. Antworten Sie an die E-Mail-Adresse des Kontakts und geben Sie personenbezogene Daten nicht über andere Kanäle weiter.",
        "tipoL": "Art",
        "usinaL": "Solarpark",
        "cotasL": "Geplante Anteile",
        "origemL": "Quelle",
        "idiomaL": "Sprache",
        "emailL": "E-Mail",
        "nomeL": "Name",
        "telefoneL": "Telefon",
        "mensagemL": "Nachricht",
        "atribuicaoL": "Erstkontakt",
        "confirmadoL": "E-Mail bestätigt",
        "pedidosL": "Anfragen von dieser E-Mail-Adresse",
        "yes": "Ja",
        "no": "Nein",
        "open": "Im Lead-Bereich öffnen"
      }
    },
    "status": {
      "operacao": "In Betrieb",
      "implantacao": "Im Bau",
      "encerrada": "Angebot geschlossen"
    },
    "ill": {
      "t": "Beispielprojekt",
      "d": "Standort, Regulierung und Solarressource sind real; Technik, CAPEX, Zeichnung und Tokenisierung sind Marktannahmen zur Demonstration der Plattform."
    }
  },
  "zh": {
    "mail": {
      "tipo": {
        "interesse": "投资意向",
        "suporte": "联系我们",
        "simulacao": "邮件模拟结果"
      },
      "risk": "风险提示：投资电站份额可能导致投入本金全部损失；份额流动性低，且不保证收益。",
      "essential": "投资前，请了解本次认购的关键信息。",
      "noSeed": "Aferi Capital 绝不会索取您的助记词或私钥。",
      "why": "您收到此邮件，是因为有人在 {site} 的表单中填写了此地址。",
      "optout": "删除我的数据并停止接收邮件",
      "confirm": {
        "subject": "请确认您的邮箱 · Aferi Capital",
        "received": "我们已收到您的请求（编号 {p}）。",
        "receivedPlant": "我们已收到您关于 {usina} 的请求（编号 {p}）。",
        "ask": "请确认此邮箱属于您本人，以便接收您关注的认购开放通知及我们团队的回复。",
        "button": "确认我的邮箱",
        "ignore": "不是您本人操作？请忽略此邮件：未经确认我们不会发送任何通知，相关登记将在 90 天后自动删除。"
      },
      "sim": {
        "subject": "您的模拟结果 · Aferi Capital",
        "title": "您的模拟：{usina} 的 {n} 份。",
        "note": "估算数值及其计算假设见模拟器和报告。",
        "open": "打开模拟",
        "report": "电站报告（PDF）"
      },
      "offer": {
        "subject": "认购已开放：{usina}",
        "label": "宣传材料",
        "intro": "您曾要求在 {usina} 开放时收到通知。该电站份额的公开认购现已在 Aferi Capital 平台开放。",
        "typeL": "证券类型",
        "type": "数字份额（{symbol}），享有电站净收入分配权",
        "minL": "最低目标",
        "maxL": "最高目标",
        "ticketL": "最低投资额",
        "issuerL": "发行人",
        "issuer": "{emissor}：位于 {local} 的 {mwp} MWp 太阳能电站，{status}。",
        "cta": "查看认购关键信息",
        "why": "您收到此通知，是因为您曾在 {site} 确认关注此电站。"
      },
      "team": {
        "subject": "新联系人（{tipo}）· {p}",
        "subjectAgain": "已登记联系人的新请求（{tipo}）· {p}",
        "intro": "网站表单收到一条请求。请回复联系人的邮箱，不要通过其他渠道转发个人数据。",
        "tipoL": "类型",
        "usinaL": "电站",
        "cotasL": "意向份额",
        "origemL": "来源",
        "idiomaL": "语言",
        "emailL": "邮箱",
        "nomeL": "姓名",
        "telefoneL": "电话",
        "mensagemL": "留言",
        "atribuicaoL": "首次接触来源",
        "confirmadoL": "邮箱已确认",
        "pedidosL": "该邮箱的请求数",
        "yes": "是",
        "no": "否",
        "open": "在线索面板中打开"
      }
    },
    "status": {
      "operacao": "运营中",
      "implantacao": "建设中",
      "encerrada": "认购已结束"
    },
    "ill": {
      "t": "示例项目",
      "d": "地点、监管规则和太阳能资源为真实数据；工程、CAPEX、认购与代币化为演示平台的市场假设。"
    }
  },
  "ja": {
    "mail": {
      "tipo": {
        "interesse": "関心登録",
        "suporte": "お問い合わせ",
        "simulacao": "試算のメール送付"
      },
      "risk": "リスクに関する注意：発電所の持分への投資では、投資元本のすべてを失う可能性があります。持分の流動性は低く、リターンは保証されません。",
      "essential": "投資の前に、募集の重要情報をご確認ください。",
      "noSeed": "Aferi Capital がリカバリーフレーズ（シード）や秘密鍵を求めることはありません。",
      "why": "このメールは、{site} のフォームにこのアドレスが入力されたためお送りしています。",
      "optout": "データを削除して配信を停止する",
      "confirm": {
        "subject": "メールアドレスの確認 · Aferi Capital",
        "received": "リクエストを受け付けました（受付番号 {p}）。",
        "receivedPlant": "{usina} に関するリクエストを受け付けました（受付番号 {p}）。",
        "ask": "ご本人のメールアドレスであることを確認いただくと、関心のある募集の開始のお知らせと当社チームからの回答をお受け取りいただけます。",
        "button": "メールアドレスを確認する",
        "ignore": "お心当たりがない場合は、このメールを無視してください。確認されない限りお知らせは送らず、登録は 90 日後に自動的に削除されます。"
      },
      "sim": {
        "subject": "試算結果 · Aferi Capital",
        "title": "試算内容：{usina} の {n} 口。",
        "note": "試算値とその前提条件は、シミュレーターとレポートでご確認いただけます。",
        "open": "試算を開く",
        "report": "発電所レポート（PDF）"
      },
      "offer": {
        "subject": "募集開始：{usina}",
        "label": "広告資料",
        "intro": "{usina} についてのお知らせをご希望いただきました。この発電所の持分の公募が Aferi Capital のプラットフォームで始まりました。",
        "typeL": "有価証券の種類",
        "type": "発電所の純収入の分配を受ける権利を持つデジタル持分（{symbol}）",
        "minL": "最低目標",
        "maxL": "最高目標",
        "ticketL": "最低投資額",
        "issuerL": "発行体",
        "issuer": "{emissor}：{local} の {mwp} MWp 太陽光発電所（{status}）。",
        "cta": "募集の重要情報を見る",
        "why": "このお知らせは、{site} でこの発電所への関心をご確認いただいたためお送りしています。"
      },
      "team": {
        "subject": "新しい問い合わせ（{tipo}）· {p}",
        "subjectAgain": "登録済みの連絡先からの新しいリクエスト（{tipo}）· {p}",
        "intro": "サイトのフォームからリクエストが届きました。連絡先のメールアドレスに返信し、個人データを他の経路で共有しないでください。",
        "tipoL": "種類",
        "usinaL": "発電所",
        "cotasL": "希望口数",
        "origemL": "流入元",
        "idiomaL": "言語",
        "emailL": "メール",
        "nomeL": "氏名",
        "telefoneL": "電話番号",
        "mensagemL": "メッセージ",
        "atribuicaoL": "初回流入",
        "confirmadoL": "メール確認済み",
        "pedidosL": "このメールからのリクエスト数",
        "yes": "はい",
        "no": "いいえ",
        "open": "リード管理画面で開く"
      }
    },
    "status": {
      "operacao": "稼働中",
      "implantacao": "建設中",
      "encerrada": "募集終了"
    },
    "ill": {
      "t": "例示プロジェクト",
      "d": "所在地・規制・日射資源は実データ。設計・CAPEX・申込・トークン化はプラットフォーム紹介のための市場仮定です。"
    }
  }
};
