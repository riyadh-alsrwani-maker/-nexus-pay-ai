"use strict";
// Full NexusGridAI Pro localization for every market in 12 languages:
// product page, description, risk warning, install guide, support.
// Draft for native-speaker review before real publication. No profit promises.
// Price: 500 USD equivalent in local currency (indicative FX, verify live).
const { LANGUAGES } = require("./languages");

// Indicative units per 1 USD for draft pricing; verify live FX/fees/VAT.
const USD_RATES = { USD:1, SAR:3.75, AED:3.6725, KWD:0.308, QAR:3.64, EGP:48.5,
  GBP:0.79, CAD:1.36, AUD:1.52, EUR:0.92, MXN:17.2, CNY:7.24, SGD:1.34,
  MYR:4.7, CHF:0.88, BRL:5.45, INR:84, JPY:156, KRW:1370, TRY:34.5, IDR:16100 };
const PRICE_USD = 500;

const T = {
ar:{title:"NexusGridAI Pro — بوت تداول ذكاء اصطناعي لـ MetaTrader 5",
 desc:"خبير آلي يجمع وكلاء فيزياء ورياضيات وقراءة شارت وخبير شموع مع شبكة ذكية ووقف خسارة متحرك وإدارة مخاطر ولوحة متابعة، بإعدادات للبيتكوين والذهب. أداة برمجية تعليمية/تشغيلية، ليست نصيحة مالية.",
 features:["وكلاء فيزياء ورياضيات وشارت وشموع","شبكة ذكية ووقف متحرك","حدود مخاطرة وإيقاف أمان","لوحة متابعة وإغلاق الكل","ترخيص فريد لحساب وجهاز واحد"],
 risk:"تحذير مخاطر: التداول ينطوي على مخاطر عالية وقد تخسر رأس مالك كله. لا ضمان للربح، والأداء السابق لا يضمن النتائج المستقبلية. اختبر على حساب تجريبي أولاً ولا تتداول بمال لا تتحمل خسارته.",
 install:["ثبّت MetaTrader 5 وسجّل دخول حسابك","انسخ ملف NexusGridAI_Pro.ex5 إلى MQL5/Experts","أعد تشغيل المنصة واسحب الخبير إلى رسم BTCUSD أو XAUUSD M1","حمّل ملف الإعدادات المناسب وفعّل Allow Algo Trading","أدخل كود الترخيص الفريد وتحقق من لوحة TRACKING","ابدأ بلوت 0.01 على تجريبي قبل أي حساب حقيقي"],
 support:"الدعم: راسلنا برقم الطلب ورسالة الخطأ ولقطة اللوحة. نقل الترخيص لجهاز آخر بموافقة الدعم حتى مرتين سنوياً. لا نشارك كلمات المرور أبداً.",
 faq:[["هل يضمن الربح؟","لا، لا ضمان إطلاقاً."],["كم رأس المال؟","تجريبي 10,000$ للاختبار، وحقيقي بهامش واسع ولوت 0.01 فقط."],["هل يعمل والجهاز مغلق؟","يحتاج VPS أو جهازاً يعمل دائماً."]]},
en:{title:"NexusGridAI Pro — AI Trading Bot for MetaTrader 5",
 desc:"An Expert Advisor combining physics, mathematics, chart-reading and candle-expert agents with a smart grid, trailing stop, risk management and a tracking panel, with BTC and gold presets. A software tool, not financial advice.",
 features:["Physics, math, chart and candle agents","Smart grid and trailing stop","Risk limits and safety kill switch","Tracking panel with Close All","Unique license for one account and device"],
 risk:"Risk warning: Trading carries high risk and you may lose all your capital. No profit is guaranteed and past performance does not guarantee future results. Test on a demo account first and never trade money you cannot afford to lose.",
 install:["Install MetaTrader 5 and log in to your account","Copy NexusGridAI_Pro.ex5 into MQL5/Experts","Restart the terminal and attach the EA to a BTCUSD or XAUUSD M1 chart","Load the matching preset and enable Allow Algo Trading","Enter your unique license code and check the TRACKING panel","Start with 0.01 lot on demo before any live account"],
 support:"Support: send your order number, error message and panel screenshot. License device transfer needs support approval, up to twice a year. Never share passwords.",
 faq:[["Does it guarantee profit?","No, never."],["How much capital?","$10,000 demo for testing; live only with wide margin and 0.01 lot."],["Does it run with PC off?","It needs a VPS or an always-on computer."]]},
es:{title:"NexusGridAI Pro — Bot de trading con IA para MetaTrader 5",
 desc:"Asesor experto que combina agentes de física, matemáticas, lectura de gráficos y velas con una rejilla inteligente, trailing stop, gestión de riesgo y panel de seguimiento, con ajustes para BTC y oro. Herramienta de software, no asesoramiento financiero.",
 features:["Agentes de física, matemáticas, gráfico y velas","Rejilla inteligente y trailing stop","Límites de riesgo e interruptor de seguridad","Panel de seguimiento con Cerrar todo","Licencia única para una cuenta y un dispositivo"],
 risk:"Advertencia de riesgo: operar conlleva un riesgo alto y puede perder todo su capital. No se garantiza ninguna ganancia y el rendimiento pasado no garantiza resultados futuros. Pruebe primero en demo y no opere con dinero que no pueda perder.",
 install:["Instale MetaTrader 5 e inicie sesión","Copie NexusGridAI_Pro.ex5 en MQL5/Experts","Reinicie la plataforma y adjunte el EA a BTCUSD o XAUUSD M1","Cargue el ajuste adecuado y active Allow Algo Trading","Introduzca su código de licencia único y verifique el panel TRACKING","Empiece con lote 0.01 en demo antes de una cuenta real"],
 support:"Soporte: envíe número de pedido, mensaje de error y captura del panel. El cambio de dispositivo requiere aprobación, hasta dos veces al año. Nunca comparta contraseñas.",
 faq:[["¿Garantiza ganancias?","No, nunca."],["¿Cuánto capital?","Demo de 10.000 $ para probar; real solo con margen amplio y lote 0.01."],["¿Funciona con el PC apagado?","Necesita un VPS o un ordenador siempre encendido."]]},
zh:{title:"NexusGridAI Pro — MetaTrader 5 AI 交易机器人",
 desc:"一款专家顾问，结合物理、数学、图表阅读和蜡烛专家智能体，具备智能网格、移动止损、风险管理和跟踪面板，并提供 BTC 与黄金预设。仅为软件工具，并非财务建议。",
 features:["物理、数学、图表与蜡烛智能体","智能网格与移动止损","风险限额与安全熔断","跟踪面板与一键平仓","单一账户与设备的唯一许可证"],
 risk:"风险警告：交易风险很高，您可能损失全部资金。不保证盈利，过去表现不保证未来结果。请先在模拟账户测试，切勿使用无法承受损失的资金交易。",
 install:["安装 MetaTrader 5 并登录账户","将 NexusGridAI_Pro.ex5 复制到 MQL5/Experts","重启终端并将 EA 加载到 BTCUSD 或 XAUUSD M1 图表","加载对应预设并启用 Allow Algo Trading","输入唯一许可证代码并检查 TRACKING 面板","在真实账户前先用模拟账户 0.01 手开始"],
 support:"支持：请发送订单号、错误信息和面板截图。许可证更换设备需支持批准，每年最多两次。切勿分享密码。",
 faq:[["保证盈利吗？","不，绝不保证。"],["需要多少资金？","模拟 10,000 美元测试；真实账户需充足保证金且仅 0.01 手。"],["关机能运行吗？","需要 VPS 或常开电脑。"]]},
fr:{title:"NexusGridAI Pro — Bot de trading IA pour MetaTrader 5",
 desc:"Expert Advisor combinant des agents de physique, mathématiques, lecture de graphique et bougies, avec grille intelligente, stop suiveur, gestion du risque et panneau de suivi, préréglages BTC et or. Outil logiciel, pas un conseil financier.",
 features:["Agents physique, maths, graphique et bougies","Grille intelligente et stop suiveur","Limites de risque et arrêt de sécurité","Panneau de suivi avec Tout fermer","Licence unique pour un compte et un appareil"],
 risk:"Avertissement : le trading comporte un risque élevé et vous pouvez perdre tout votre capital. Aucun profit n'est garanti et les performances passées ne garantissent pas les résultats futurs. Testez d'abord en démo et ne tradez jamais de l'argent que vous ne pouvez pas perdre.",
 install:["Installez MetaTrader 5 et connectez-vous","Copiez NexusGridAI_Pro.ex5 dans MQL5/Experts","Redémarrez la plateforme et attachez l'EA à BTCUSD ou XAUUSD M1","Chargez le préréglage adapté et activez Allow Algo Trading","Saisissez votre code de licence unique et vérifiez le panneau TRACKING","Commencez à 0.01 lot en démo avant tout compte réel"],
 support:"Support : envoyez numéro de commande, message d'erreur et capture du panneau. Transfert d'appareil avec approbation, deux fois par an maximum. Ne partagez jamais vos mots de passe.",
 faq:[["Garantit-il un profit ?","Non, jamais."],["Quel capital ?","Démo 10 000 $ pour tester ; réel uniquement avec large marge et 0.01 lot."],["Fonctionne-t-il PC éteint ?","Il faut un VPS ou un ordinateur toujours allumé."]]},
de:{title:"NexusGridAI Pro — KI-Trading-Bot für MetaTrader 5",
 desc:"Expert Advisor mit Physik-, Mathematik-, Chart- und Kerzen-Agenten, intelligentem Grid, Trailing Stop, Risikomanagement und Tracking-Panel, mit BTC- und Gold-Presets. Software-Tool, keine Finanzberatung.",
 features:["Physik-, Mathe-, Chart- und Kerzen-Agenten","Intelligentes Grid und Trailing Stop","Risikolimits und Sicherheits-Stopp","Tracking-Panel mit Alle schließen","Einzigartige Lizenz für ein Konto und Gerät"],
 risk:"Risikohinweis: Trading birgt hohes Risiko, Sie können Ihr gesamtes Kapital verlieren. Kein Gewinn ist garantiert, vergangene Ergebnisse garantieren keine zukünftigen. Testen Sie zuerst auf einem Demokonto und handeln Sie nie mit Geld, dessen Verlust Sie sich nicht leisten können.",
 install:["MetaTrader 5 installieren und einloggen","NexusGridAI_Pro.ex5 nach MQL5/Experts kopieren","Terminal neu starten und EA an BTCUSD- oder XAUUSD-M1-Chart hängen","Passendes Preset laden und Allow Algo Trading aktivieren","Einzigartigen Lizenzcode eingeben und TRACKING-Panel prüfen","Vor Live-Konto mit 0.01 Lot auf Demo beginnen"],
 support:"Support: Bestellnummer, Fehlermeldung und Panel-Screenshot senden. Gerätewechsel nur mit Support-Freigabe, max. zweimal pro Jahr. Niemals Passwörter teilen.",
 faq:[["Garantiert er Gewinn?","Nein, niemals."],["Wie viel Kapital?","10.000 $ Demo zum Testen; live nur mit breiter Margin und 0.01 Lot."],["Läuft er bei PC aus?","Er braucht einen VPS oder einen dauerhaft laufenden Computer."]]},
pt:{title:"NexusGridAI Pro — Robô de trading com IA para MetaTrader 5",
 desc:"Expert Advisor que combina agentes de física, matemática, leitura de gráfico e velas, com grade inteligente, trailing stop, gestão de risco e painel de acompanhamento, com predefinições para BTC e ouro. Ferramenta de software, não é aconselhamento financeiro.",
 features:["Agentes de física, matemática, gráfico e velas","Grade inteligente e trailing stop","Limites de risco e desligamento de segurança","Painel de acompanhamento com Fechar tudo","Licença única para uma conta e um dispositivo"],
 risk:"Aviso de risco: negociar envolve risco elevado e você pode perder todo o capital. Nenhum lucro é garantido e o desempenho passado não garante resultados futuros. Teste primeiro em conta demo e nunca negocie dinheiro que não pode perder.",
 install:["Instale o MetaTrader 5 e faça login","Copie NexusGridAI_Pro.ex5 para MQL5/Experts","Reinicie a plataforma e anexe o EA ao gráfico BTCUSD ou XAUUSD M1","Carregue a predefinição adequada e ative Allow Algo Trading","Insira seu código de licença único e verifique o painel TRACKING","Comece com lote 0.01 em demo antes de conta real"],
 support:"Suporte: envie número do pedido, mensagem de erro e captura do painel. Troca de dispositivo com aprovação, até duas vezes ao ano. Nunca compartilhe senhas.",
 faq:[["Garante lucro?","Não, nunca."],["Quanto capital?","Demo de US$ 10.000 para testar; real só com margem ampla e lote 0.01."],["Funciona com PC desligado?","Precisa de VPS ou computador sempre ligado."]]},
hi:{title:"NexusGridAI Pro — MetaTrader 5 के लिए AI ट्रेडिंग बॉट",
 desc:"एक एक्सपर्ट एडवाइज़र जो भौतिकी, गणित, चार्ट-रीडिंग और कैंडल-विशेषज्ञ एजेंटों को स्मार्ट ग्रिड, ट्रेलिंग स्टॉप, जोखिम प्रबंधन और ट्रैकिंग पैनल के साथ जोड़ता है, BTC और गोल्ड प्रीसेट सहित। यह सॉफ़्टवेयर टूल है, वित्तीय सलाह नहीं।",
 features:["भौतिकी, गणित, चार्ट और कैंडल एजेंट","स्मार्ट ग्रिड और ट्रेलिंग स्टॉप","जोखिम सीमाएँ और सुरक्षा किल स्विच","क्लोज़ ऑल सहित ट्रैकिंग पैनल","एक खाते और डिवाइस के लिए अद्वितीय लाइसेंस"],
 risk:"जोखिम चेतावनी: ट्रेडिंग में उच्च जोखिम होता है और आप अपनी पूरी पूंजी खो सकते हैं। लाभ की कोई गारंटी नहीं है और पिछला प्रदर्शन भविष्य के परिणामों की गारंटी नहीं देता। पहले डेमो खाते पर परीक्षण करें और वह पैसा कभी न लगाएँ जिसे खोना आप सहन नहीं कर सकते।",
 install:["MetaTrader 5 इंस्टॉल करें और लॉगिन करें","NexusGridAI_Pro.ex5 को MQL5/Experts में कॉपी करें","टर्मिनल पुनरारंभ करें और EA को BTCUSD या XAUUSD M1 चार्ट पर लगाएँ","उचित प्रीसेट लोड करें और Allow Algo Trading सक्षम करें","अपना अद्वितीय लाइसेंस कोड डालें और TRACKING पैनल जाँचें","असली खाते से पहले डेमो पर 0.01 लॉट से शुरू करें"],
 support:"सहायता: ऑर्डर नंबर, त्रुटि संदेश और पैनल स्क्रीनशॉट भेजें। डिवाइस परिवर्तन सहायता अनुमोदन से, साल में अधिकतम दो बार। पासवर्ड कभी साझा न करें।",
 faq:[["क्या यह लाभ की गारंटी देता है?","नहीं, कभी नहीं।"],["कितनी पूंजी?","परीक्षण के लिए $10,000 डेमो; असली केवल व्यापक मार्जिन और 0.01 लॉट के साथ।"],["PC बंद होने पर चलता है?","इसे VPS या हमेशा चालू कंप्यूटर चाहिए।"]]},
ja:{title:"NexusGridAI Pro — MetaTrader 5向けAI取引ボット",
 desc:"物理・数学・チャート読解・ローソク足エキスパートのエージェントを、スマートグリッド、トレーリングストップ、リスク管理、追跡パネルと組み合わせたエキスパートアドバイザー。BTCとゴールドのプリセット付き。ソフトウェアツールであり、金融アドバイスではありません。",
 features:["物理・数学・チャート・ローソク足エージェント","スマートグリッドとトレーリングストップ","リスク上限と安全キルスイッチ","全決済付き追跡パネル","1口座・1デバイス専用ライセンス"],
 risk:"リスク警告：取引には高いリスクがあり、資金全額を失う可能性があります。利益は保証されず、過去の実績は将来の結果を保証しません。まずデモ口座でテストし、失えない資金で取引しないでください。",
 install:["MetaTrader 5をインストールしてログイン","NexusGridAI_Pro.ex5をMQL5/Expertsにコピー","ターミナルを再起動し、EAをBTCUSDまたはXAUUSD M1チャートに付ける","対応プリセットを読み込み、Allow Algo Tradingを有効化","固有ライセンスコードを入力し、TRACKINGパネルを確認","リアル口座の前にデモで0.01ロットから開始"],
 support:"サポート：注文番号、エラーメッセージ、パネルのスクリーンショットをお送りください。デバイス移行はサポート承認制で年2回まで。パスワードは共有しないでください。",
 faq:[["利益は保証されますか？","いいえ、決して保証されません。"],["資金はいくら必要ですか？","テスト用デモ10,000ドル、リアルは十分な証拠金と0.01ロットのみ。"],["PCを切っても動きますか？","VPSまたは常時稼働のPCが必要です。"]]},
ko:{title:"NexusGridAI Pro — MetaTrader 5용 AI 트레이딩 봇",
 desc:"물리, 수학, 차트 분석, 캔들 전문가 에이전트를 스마트 그리드, 트레일링 스톱, 리스크 관리, 추적 패널과 결합한 엑스퍼트 어드바이저입니다. BTC 및 금 프리셋 포함. 소프트웨어 도구이며 금융 조언이 아닙니다.",
 features:["물리·수학·차트·캔들 에이전트","스마트 그리드와 트레일링 스톱","리스크 한도와 안전 킬 스위치","전체 청산 포함 추적 패널","계정 1개·기기 1개 전용 라이선스"],
 risk:"위험 경고: 거래에는 높은 위험이 있으며 자본 전액을 잃을 수 있습니다. 수익은 보장되지 않으며 과거 성과가 미래 결과를 보장하지 않습니다. 먼저 데모 계정에서 테스트하고, 잃을 수 없는 돈으로는 거래하지 마십시오.",
 install:["MetaTrader 5를 설치하고 로그인","NexusGridAI_Pro.ex5를 MQL5/Experts에 복사","터미널을 재시작하고 EA를 BTCUSD 또는 XAUUSD M1 차트에 부착","맞는 프리셋을 불러오고 Allow Algo Trading 활성화","고유 라이선스 코드를 입력하고 TRACKING 패널 확인","실계좌 전에 데모에서 0.01랏으로 시작"],
 support:"지원: 주문 번호, 오류 메시지, 패널 스크린샷을 보내 주세요. 기기 이전은 지원 승인 후 연 2회까지 가능합니다. 비밀번호를 공유하지 마십시오.",
 faq:[["수익을 보장하나요?","아니요, 절대 보장하지 않습니다."],["자본은 얼마가 필요한가요?","테스트용 데모 10,000달러, 실계좌는 넉넉한 증거금과 0.01랏만."],["PC가 꺼져도 작동하나요?","VPS나 항상 켜진 컴퓨터가 필요합니다."]]},
tr:{title:"NexusGridAI Pro — MetaTrader 5 için Yapay Zekâ Trading Botu",
 desc:"Fizik, matematik, grafik okuma ve mum uzmanı ajanlarını akıllı ızgara, trailing stop, risk yönetimi ve takip paneliyle birleştiren Expert Advisor; BTC ve altın hazır ayarlarıyla. Yazılım aracıdır, finansal tavsiye değildir.",
 features:["Fizik, matematik, grafik ve mum ajanları","Akıllı ızgara ve trailing stop","Risk limitleri ve güvenlik durdurma","Tümünü Kapat özellikli takip paneli","Bir hesap ve bir cihaz için benzersiz lisans"],
 risk:"Risk uyarısı: Alım satım yüksek risk taşır ve sermayenizin tamamını kaybedebilirsiniz. Kâr garanti edilmez, geçmiş performans gelecek sonuçları garanti etmez. Önce demo hesapta test edin ve kaybetmeyi göze alamayacağınız parayla işlem yapmayın.",
 install:["MetaTrader 5'i kurun ve hesabınıza giriş yapın","NexusGridAI_Pro.ex5 dosyasını MQL5/Experts klasörüne kopyalayın","Terminali yeniden başlatın ve EA'yı BTCUSD veya XAUUSD M1 grafiğine ekleyin","Uygun hazır ayarı yükleyin ve Allow Algo Trading'i etkinleştirin","Benzersiz lisans kodunuzu girin ve TRACKING panelini kontrol edin","Gerçek hesaptan önce demoda 0.01 lot ile başlayın"],
 support:"Destek: sipariş numarası, hata mesajı ve panel ekran görüntüsünü gönderin. Cihaz değişimi destek onayıyla yılda en fazla iki kez. Şifrelerinizi asla paylaşmayın.",
 faq:[["Kârı garanti eder mi?","Hayır, asla."],["Ne kadar sermaye?","Test için 10.000 $ demo; gerçekte yalnızca geniş marj ve 0.01 lot."],["PC kapalıyken çalışır mı?","VPS veya sürekli açık bilgisayar gerekir."]]},
id:{title:"NexusGridAI Pro — Bot Trading AI untuk MetaTrader 5",
 desc:"Expert Advisor yang menggabungkan agen fisika, matematika, pembaca grafik, dan ahli candle dengan grid cerdas, trailing stop, manajemen risiko, dan panel pelacakan, dengan preset BTC dan emas. Alat perangkat lunak, bukan nasihat keuangan.",
 features:["Agen fisika, matematika, grafik, dan candle","Grid cerdas dan trailing stop","Batas risiko dan sakelar pengaman","Panel pelacakan dengan Tutup Semua","Lisensi unik untuk satu akun dan satu perangkat"],
 risk:"Peringatan risiko: Perdagangan mengandung risiko tinggi dan Anda dapat kehilangan seluruh modal. Tidak ada keuntungan yang dijamin dan kinerja masa lalu tidak menjamin hasil di masa depan. Uji dulu di akun demo dan jangan berdagang dengan uang yang tidak mampu Anda hilangkan.",
 install:["Instal MetaTrader 5 dan masuk ke akun Anda","Salin NexusGridAI_Pro.ex5 ke MQL5/Experts","Mulai ulang terminal dan pasang EA ke grafik BTCUSD atau XAUUSD M1","Muat preset yang sesuai dan aktifkan Allow Algo Trading","Masukkan kode lisensi unik Anda dan periksa panel TRACKING","Mulai dengan lot 0.01 di demo sebelum akun live"],
 support:"Dukungan: kirim nomor pesanan, pesan kesalahan, dan tangkapan layar panel. Pindah perangkat perlu persetujuan dukungan, maks dua kali setahun. Jangan pernah membagikan kata sandi.",
 faq:[["Apakah menjamin keuntungan?","Tidak, tidak pernah."],["Berapa modalnya?","Demo $10.000 untuk pengujian; live hanya dengan margin luas dan lot 0.01."],["Berjalan saat PC mati?","Membutuhkan VPS atau komputer yang selalu menyala."]]},
};

function localPrice(currency) {
  const rate = USD_RATES[currency];
  if (!rate) return null;
  const raw = PRICE_USD * rate;
  const amount = ["JPY","KRW","IDR","EGP","INR","TRY"].includes(currency)
    ? Math.round(raw) : Math.round(raw * 100) / 100;
  return { amount, currency, equivalentUsd: PRICE_USD, note: "indicative_draft_verify_live_fx_vat_fees" };
}

function botPage({ market } = {}) {
  for (const l of LANGUAGES) {
    const i = l.markets.indexOf(market);
    if (i >= 0) {
      const currency = l.currencies[i] || l.currencies[0];
      return { ok:true, status:"draft_requires_native_review", market,
        language:l.code, languageName:l.nameAr, dir:l.dir, phase:l.phase,
        price: localPrice(currency), ...T[l.code],
        gates:["native_speaker_review","owner_approval_before_publish",
          "license_server_live_and_delivery_ready","platform_rules","no_profit_promises"],
        publishingEnabled:false };
    }
  }
  return { ok:false, reason:"unknown_or_excluded_market" };
}
function allBotPages() {
  const out=[];
  for (const l of LANGUAGES) for (const m of l.markets) out.push(botPage({market:m}));
  return out;
}
module.exports = { T, USD_RATES, PRICE_USD, localPrice, botPage, allBotPages };
