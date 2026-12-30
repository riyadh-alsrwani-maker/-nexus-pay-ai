"use strict";

if (process.env.NODE_ENV !== "test" && process.env.NEXUS_CLOUD_STAGING !== "true") {
    require("dotenv").config({ path: require("path").join(__dirname, ".env") });
}

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");

const app = express();

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "127.0.0.1";

app.disable("x-powered-by");
// Enable only when a local reverse proxy replaces forwarded headers.
if (process.env.NEXUS_TRUST_LOOPBACK_PROXY === "true") app.set("trust proxy", "loopback");
// Railway's proxy is the only way in. It adds the visitor's address and then its own entry server's, so exactly those two hops are trusted
// and limits count each visitor alone. Anything a visitor writes in the header stands before them and is ignored.
else if (process.env.RAILWAY_ENVIRONMENT_ID) app.set("trust proxy", 2);

app.use(helmet());

app.use(cors({
    origin: process.env.FRONTEND_URL || false,
    credentials: true
}));

// Store webhooks need the raw body for signature checks; parsed here so the JSON parser skips them.
app.use("/api/webhooks", express.raw({ type: "application/json", limit: "512kb" }));
// The MT5 feed carries 300 candles (about 30 KB); every other route keeps the 20 KB limit below.
app.use("/api/mt5/read", express.json({ limit: "64kb" }));
app.use(express.json({
    limit: "20kb"
}));

app.use(express.urlencoded({
    extended: false,
    limit: "20kb"
}));

const portalCall = req => /^\/owner\/(?!login|setup|mfa)/.test(req.path) && /^Bearer [a-f0-9]{64}$/i.test(req.get("Authorization") ?? "");
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    // Behind a proxy that is not trusted every visitor shares one address, so public academy pages get their own, larger allowance.
    // The signed-in portal polls all day, so it has its own allowance below; owner sign-in keeps this limit and its own stricter ones.
    // The bot pass page has its own limits for each call, set in routes/botPasses.js.
    // Trading terminals sign every request and have their own limit; two of them share one home address.
    skip: req => (req.method === "GET" && req.path.startsWith("/academy/")) || (Boolean(process.env.NEXUS_MT5_DEMO_ACCOUNTS) && req.path.startsWith("/execution/ea/")) || req.path.startsWith("/bot-pass/") || portalCall(req),
    standardHeaders: "draft-7",
    legacyHeaders: false
});

app.use("/api", apiLimiter);
app.use("/api/owner", rateLimit({ windowMs: 15 * 60 * 1000, limit: 1500, standardHeaders: "draft-7", legacyHeaders: false, skip: req => !portalCall({ path: "/owner" + req.path, get: name => req.get(name) }) }));
app.use("/api/academy", rateLimit({ windowMs: 15 * 60 * 1000, limit: 3000, standardHeaders: "draft-7", legacyHeaders: false }));

// الصفحة الرئيسية
app.get("/", (req, res) => {
    res.vary("Accept");
    if (req.accepts(["json", "html"]) === "html") {
        return res.sendFile(require("node:path").join(__dirname, "public", "site", "index.html"));
    }
    res.status(200).json({
        project: "MIRACLE",
        version: "1.0.0",
        message: "Central Financial Intelligence System",
        status: "running"
    });
});
app.use("/site", express.static(require("node:path").join(__dirname, "public", "site")));

// فحص صحة النظام
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        system: "MIRACLE",
        status: "healthy",
        timestamp: new Date().toISOString()
    });
});

const queueMaintenance = process.env.NEXUS_LOCAL_QUEUE_MAINTENANCE === "true";
app.get("/api/ready", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (queueMaintenance) return res.status(503).json({ status: "queue_maintenance" });
    try {
        if (process.env.NODE_ENV === "production" && !/^[a-f0-9]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY ?? "")) {
            return res.status(503).json({ status: "unavailable" });
        }
        databaseReady.get();
        return res.status(200).json({ status: "ready" });
    } catch {
        return res.status(503).json({ status: "unavailable" });
    }
});

app.use("/owner", express.static(require("node:path").join(__dirname, "public", "owner")));

// Owner routes are mounted only after the security middleware and request limits.
const ownerSetup = require("./routes/ownerSetup");
app.use("/owner", ownerSetup);
app.use("/api/owner", ownerSetup);
app.use("/api/owner", require("./routes/ownerLogin"));
app.use("/api/owner/mfa", require("./routes/ownerMfa"));
app.use("/api/owner/dashboard", require("./routes/ownerDashboard"));
app.use("/api/owner/logout", require("./routes/ownerLogout"));
app.use("/api/owner/wallets", require("./routes/ownerWallets"));
const ownerRevenue = require("./routes/ownerRevenue");
app.use("/api/owner/revenue", ownerRevenue);
app.locals.closeRevenue = ownerRevenue.closeRevenue;
const ownerAgents = require("./routes/ownerAgents");
app.use("/api/owner/agents", ownerAgents);
const linkTracker = require("./services/linkTracker").createLinkTracker(require("./database/db"), {
    siteUrl: process.env.NEXUS_PUBLIC_ORIGIN || (process.env.RAILWAY_PUBLIC_DOMAIN && "https://" + process.env.RAILWAY_PUBLIC_DOMAIN) });
const storeStudio = require("./routes/storeStudio").createStoreStudio(require("./database/db"), { onOrder: linkTracker.matchOrder });
app.use("/api/owner/store-studio", storeStudio.owner);
app.use("/api/webhooks", storeStudio.webhook);
ownerRevenue.commerceEvidence = storeStudio.evidence;
const db = require("./database/db");
const publisher = require("./services/storePublisher").createPublisher(), supplier = require("./services/cjSupplier").createCjSupplier();
const autopilot = require("./services/autopilot").createAutopilot(db, { runtime: ownerAgents.autopilotRuntime, publisher, supplier });
app.use("/api/owner/system-check", require("./routes/systemCheck").createSystemCheckRouter(require("./services/systemCheck").createSystemCheck({
    agents: ownerAgents.checkRuntime, autopilot, publisher, supplier, database: () => db.prepare("SELECT 1").get() })));
const auditLinks = db.prepare("INSERT INTO audit_logs (user_id, action, resource_type, details) VALUES (?, ?, 'links', ?)");
const linkRouters = require("./routes/links").createLinkRouters(linkTracker, { audit: (ownerId, action, details) => auditLinks.run(ownerId, action, JSON.stringify(details)) });
app.use("/api/owner/links", linkRouters.owner);
app.use("/go", linkRouters.visitor);
const auditAutopilot = db.prepare("INSERT INTO audit_logs (user_id, action, resource_type, details) VALUES (?, ?, 'autopilot', ?)");
app.use("/api/owner/autopilot", require("./routes/autopilot").createAutopilotRouter(autopilot, {
    audit: (ownerId, action, details) => auditAutopilot.run(ownerId, action, JSON.stringify(details)) }));
const autoBuyer = require("./services/autoBuyer").createAutoBuyer(db, { supplier, publisher, selling: ownerId => autopilot.view(ownerId).settings,
    owner: () => db.prepare("SELECT owner_id FROM purchase_settings ORDER BY since IS NULL, owner_id LIMIT 1").get()?.owner_id });
app.use("/api/owner/purchases", require("./routes/purchases").createPurchasesRouter(autoBuyer, {
    audit: (ownerId, action, details) => auditAutopilot.run(ownerId, action, JSON.stringify(details)) }));
const academy = require("./services/academy").createAcademy(db, { runtime: ownerAgents.professorRuntime });
const { marketDataEnabled } = require("./services/binanceMarketData");
const okxDemo = require("./services/okxDemo").createOkxDemo(db);
const binanceDemo = require("./services/binanceDemo").createBinanceDemo(db);
const tradingRoom = require("./services/tradingRoom").createTradingRoom(db, { fetchCandles: require("./services/okxMarketData").fetchCandles, enabled: marketDataEnabled,
    // The auditor speaks first, so a stop applies to this hour's new trades.
    onHour: async decision => {
        try { honestAuditor.check(); } catch (error) { console.error("Honest auditor could not write its report:", error.message); }
        await Promise.all([okxDemo.follow(decision), binanceDemo.follow(decision)]);
    } });
const auditAcademy = db.prepare("INSERT INTO audit_logs (user_id, action, resource_type, details) VALUES (?, ?, 'academy', ?)");
const honestAuditor = require("./services/auditor").createAuditor(db, { room: () => tradingRoom.summary(), demos: [okxDemo, binanceDemo],
    audit: (action, details) => auditAcademy.run(null, action, JSON.stringify(details)) });
const adTeam = require("./services/adTeam").createAdTeam(db, { runtime: ownerAgents.adRuntime, publisher: require("./services/adPublisher").createAdPublisher(),
    siteUrl: process.env.NEXUS_PUBLIC_ORIGIN || (process.env.RAILWAY_PUBLIC_DOMAIN && "https://" + process.env.RAILWAY_PUBLIC_DOMAIN) });
const ceo = require("./services/ceo").createCeo(db, { runtime: ownerAgents.ceoRuntime, autopilot, adTeam, evidence: () => [...storeStudio.evidence(), ...linkTracker.evidence(), ...command.evidence()] });
const auditCeo = db.prepare("INSERT INTO audit_logs (user_id, action, resource_type, details) VALUES (?, ?, 'ceo', ?)");
app.use("/api/owner/ceo", require("./routes/ceo").createCeoRouter(ceo, { audit: (ownerId, action, details) => auditCeo.run(ownerId, action, JSON.stringify(details)) }));
// One memory for the AI trading agents: each sees what the others hold and last decided.
const { createTradingMind, arenaMemory } = require("./services/tradingMind");
const tradingMind = createTradingMind();
const arena = require("./services/arena").createArena(db, { market: require("./services/arenaMarket"), runtime: tradingMind.share(ownerAgents.arenaRuntime, "arena"), enabled: marketDataEnabled });
const command = require("./services/commandRoom").createCommandRoom(db, { market: require("./services/arenaMarket"), enabled: marketDataEnabled,
    // The chief executive is the one who proposes; the gate that judges him is plain code.
    runtime: tradingMind.share({ ...ownerAgents.ceoRuntime, submit: (ownerId, input) => ownerAgents.ceoRuntime.submit(ownerId, "CENTRAL_ORCHESTRATOR", input, { paperDecision: true }) }, "paper_room") });
tradingMind.add("paper_room", () => command.evidence()[0]);
tradingMind.add("arena", () => arenaMemory(db, require("./services/arena").PLAYERS.find(player => player.asks).id));
const solana = require("./services/solanaReader").createSolanaReader();
const paper = require("./services/paperDesk").createPaperDesk(db, { room: command, solana, licensed: require("./services/binanceMarketData").marketDisplayLicensed });
// The owner's Solana addresses come from the wallet registry; they are read, never signed for.
const ownerSolana = async () => {
    let wallets = []; try { wallets = require("./services/ownerWallets").listWallets().filter(w => w.asset === "SOL" && w.registrationStatus === "registered").slice(0, 3); } catch (error) { console.error("Wallet registry could not be read:", error.message); }
    return Promise.all(wallets.map(async w => ({ address: w.address, ...(await solana.read(w.address)) })));
};
const mt5Status = require("./routes/mt5Status").createMt5Status({ ledgerPath: db.name + ".mt5.sqlite" });
app.use("/api/mt5/read", mt5Status.router);
const { openExecutionBridge, loadLimits } = require("./services/executionBridge");
const demoMode = process.env.NEXUS_MT5_DEMO_EXECUTION_ENABLED === "true";
const executionSecret = process.env.NEXUS_EXECUTION_EA_SECRET;
const account = { mode: "demo", login: process.env.NEXUS_MT5_DEMO_ACCOUNT_ID, server: process.env.NEXUS_MT5_DEMO_SERVER };
// With a list of demo accounts, gold and bitcoin run on each of them without approvals. A bad list leaves execution off.
// Real accounts run only inside this desk, behind its readiness gate.
let demoDesk = null;
if (demoMode && process.env.NEXUS_MT5_DEMO_ACCOUNTS && executionSecret?.length >= 32 && executionSecret !== process.env.NEXUS_MT5_READ_TOKEN) {
    try {
        demoDesk = require("./services/mt5DemoDesk").createDemoDesk({ db, secret: executionSecret, runtime: ownerAgents.ceoRuntime, others: () => tradingMind.read("mt5_demo") });
        if (demoDesk) tradingMind.add("mt5_demo", demoDesk.mind);
        if (!demoDesk) console.error("MT5 demo accounts are off: set the spread and drift limits first");
    } catch (error) { console.error("MT5 demo accounts are off:", error.message); }
}
const execution = demoMode && !process.env.NEXUS_MT5_DEMO_ACCOUNTS && /^[1-9][0-9]{0,18}$/.test(account.login ?? "") &&
    /^[A-Za-z0-9][A-Za-z0-9 ._#-]{0,95}$/.test(account.server ?? "") &&
    executionSecret?.length >= 32 && executionSecret !== process.env.NEXUS_MT5_READ_TOKEN
    ? openExecutionBridge(db.name + ".mt5-demo.sqlite", {
        limits: { ...loadLimits({ ...process.env, NEXUS_EXECUTION_MODE: "demo" }), maxPending: 1 },
        eaSecret: executionSecret
    }) : null;
// Timed passes for customers' accounts. Real ones have their own locks in services/botPasses.js. Off until the owner switches them on; until then the page does not exist either.
let botPasses = null;
if (demoDesk && process.env.NEXUS_BOT_PASSES_ENABLED === "true") {
    try { botPasses = require("./services/botPasses").createBotPasses(db, { secret: executionSecret, desk: demoDesk }); }
    catch (error) { console.error("Bot passes are off:", error.message); }
}
if (botPasses) {
    const auditPasses = db.prepare("INSERT INTO audit_logs (user_id, action, resource_type, details) VALUES (?, ?, 'bot_passes', ?)");
    const passRouters = require("./routes/botPasses").createBotPassRouters(botPasses, {
        storeUrls: { trial: process.env.NEXUS_BOT_PASS_TRIAL_URL, day: process.env.NEXUS_BOT_PASS_DAY_URL, week: process.env.NEXUS_BOT_PASS_WEEK_URL },
        audit: (ownerId, action, details) => auditPasses.run(ownerId, action, JSON.stringify(details)) });
    app.use("/api/bot-pass", passRouters.visitor);
    app.use("/api/owner/bot-passes", passRouters.owner);
    app.use("/bot", express.static(require("node:path").join(__dirname, "public", "bot")));
}
app.use("/api/execution/ea", require("./routes/executionEa").createEaRouter(execution, { desks: demoDesk?.desks, account, find: line => botPasses?.find(line) ?? null }));
app.use("/api/owner/execution", require("./routes/ownerExecution").createOwnerExecutionRouter(execution, demoDesk));
const academyRouters = require("./routes/academy").createAcademyRouters(academy, { room: tradingRoom, demos: { okx: okxDemo, binance: binanceDemo }, auditor: honestAuditor, ads: adTeam, arena, command, paper, ownerSolana, mt5Status: mt5Status.view,
    audit: (ownerId, action, details) => auditAcademy.run(ownerId, action, JSON.stringify(details)) });
app.use("/api/owner/academy", academyRouters.owner);
app.use("/api/academy", academyRouters.visitor);
app.use("/academy", express.static(require("node:path").join(__dirname, "public", "academy")));
app.locals.closeAgentQueue = () => { botPasses?.close(); demoDesk?.close(); execution?.close(); ceo.close(); autoBuyer.close(); autopilot.close(); tradingRoom.close(); adTeam.close(); arena.close(); command.close(); mt5Status.close(); ownerAgents.closeAgentQueue(); };
app.locals.runOpportunityHunter = ownerAgents.runOpportunityHunter;
const { createGrowthRouter } = require("./routes/ownerGrowth");
const ownerGrowth = createGrowthRouter({ path: !queueMaintenance && process.env.NEXUS_GROWTH_ENABLED === "true" ? process.env.NEXUS_AI_QUEUE_PATH : undefined,
    runtime: ownerAgents.growthRuntime, snapshot: () => [...ownerRevenue.publicMarketEvidence(), ...storeStudio.evidence()] });
app.use("/api/owner/growth", ownerGrowth);
app.locals.closeGrowth = ownerGrowth.closeGrowth;
const databaseReady = require("./database/db").prepare("SELECT COUNT(*) FROM users WHERE id = 0");
const { openCustomerStore } = require("./services/customerStore");
const { createCustomerRouter, customerMail } = require("./routes/customers");
let customerDB;
const challenge = undefined;
if (process.env.NEXUS_CUSTOMER_DB_PATH) {
    try { customerDB = openCustomerStore(process.env.NEXUS_CUSTOMER_DB_PATH); }
    catch { console.error("Customer database unavailable"); }
}
app.locals.closeCustomers = () => customerDB?.close();
app.use("/customer", express.static(require("node:path").join(__dirname, "public", "customer")));
const customerMfaKey = process.env.NEXUS_CUSTOMER_MFA_KEY;
// The 30-day challenge was retired: its pages and endpoints are gone; existing customer tables are left untouched.
const { createEnterprise } = require("./routes/enterprise");
let enterprise;
try { enterprise = createEnterprise(customerDB); }
catch { console.error("Enterprise storage unavailable"); enterprise = createEnterprise(); }
app.use("/api/owner/enterprise", require("./security/ownerAuth"), (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");

    next();
}, enterprise.owner);
app.use("/api/customer", createCustomerRouter({ db: customerDB, sendMail: customerMail(), challenge, enterprise: enterprise.customer,
    mfaKey: /^[a-f0-9]{64}$/i.test(customerMfaKey ?? "") && customerMfaKey.toLowerCase() !== process.env.MFA_ENCRYPTION_KEY?.toLowerCase()
        ? Buffer.from(customerMfaKey, "hex") : undefined }));

// معالجة المسارات غير الموجودة
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "API endpoint not found"
    });
});

// معالجة الأخطاء
app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") {
        return res.status(400).json({ success: false, message: "Invalid JSON" });
    }
    if (err.type === "entity.too.large") {
        return res.status(413).json({ success: false, message: "Request too large" });
    }

    console.error("Unhandled backend request error");
    res.status(500).json({
        success: false,
        message: "Internal Server Error"
    });
});

// تشغيل الخادم
if (require.main === module) {
    app.listen(PORT, HOST, () => {
        console.log("MIRACLE backend listening on port", PORT);
    });
}

module.exports = app;
