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

app.use(helmet());

app.use(cors({
    origin: process.env.FRONTEND_URL || false,
    credentials: true
}));

// Order queue for the MT5 Expert Advisor. The EA router is signed (HMAC) and has its own
// rate limit, so it is mounted before the shared limiter that would block regular polling.
const { openExecutionBridge, loadLimits } = require("./services/executionBridge");
const execution = process.env.NEXUS_EXECUTION_LEDGER_PATH
    ? openExecutionBridge(process.env.NEXUS_EXECUTION_LEDGER_PATH, { limits: loadLimits(), eaSecret: process.env.NEXUS_EXECUTION_EA_SECRET })
    : undefined;
const { openMarketStore } = require("./services/marketStore");
const marketPath = process.env.NEXUS_MARKET_DATA_PATH
    || (process.env.NEXUS_EXECUTION_LEDGER_PATH ? require("node:path").join(require("node:path").dirname(process.env.NEXUS_EXECUTION_LEDGER_PATH), "market.sqlite") : undefined);
const market = marketPath ? openMarketStore(marketPath) : undefined;
app.use("/api/execution/ea", require("./routes/executionEa").createEaRouter(execution, market));
app.locals.closeMarket = () => market?.close();
app.locals.closeExecution = () => execution?.close();
app.use("/api/owner/execution", express.json({ limit: "192kb" }));
app.use("/api/owner/agents/control/market-lab", express.json({ limit: "192kb" }));
app.use("/api/owner/trading", express.json({ limit: "192kb" }));
app.use(express.json({
    limit: "20kb"
}));

app.use(express.urlencoded({
    extended: false,
    limit: "20kb"
}));

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

app.use("/api", apiLimiter);

// الصفحة الرئيسية
app.get("/", (req, res) => {
    res.vary("Accept");
    if (req.accepts(["json", "html"]) === "html") {
        return res.sendFile(require("node:path").join(__dirname, "public", "site", "index.html"));
    }
    res.status(200).json({
        project: "NEXUS PAY AI",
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
        system: "NEXUS PAY AI",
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
app.locals.closeAgentQueue = ownerAgents.closeAgentQueue;
const { createGrowthRouter } = require("./routes/ownerGrowth");
const ownerGrowth = createGrowthRouter({ path: !queueMaintenance && process.env.NEXUS_GROWTH_ENABLED === "true" ? process.env.NEXUS_AI_QUEUE_PATH : undefined,
    runtime: ownerAgents.growthRuntime, snapshot: ownerRevenue.publicMarketEvidence });
app.use("/api/owner/growth", ownerGrowth);
app.locals.closeGrowth = ownerGrowth.closeGrowth;
const { createUniversityRouter } = require("./routes/ownerUniversity");
const university = createUniversityRouter({ path: !queueMaintenance && process.env.NEXUS_UNIVERSITY_ENABLED === "true" ? process.env.NEXUS_AI_QUEUE_PATH : undefined,
    runtime: ownerAgents.universityRuntime });
app.use("/api/owner/university", university);
app.locals.closeUniversity = university.closeUniversity;
const { createTradingRouter } = require("./routes/ownerTrading");
const trading = createTradingRouter({ path: process.env.NEXUS_TRADING_LEDGER_PATH });
app.use("/api/owner/trading", trading);
app.locals.closeTrading = trading.closeTrading;
app.use("/api/owner/execution", require("./routes/ownerExecution").createOwnerExecutionRouter(execution));
app.use("/api/owner/market", require("./routes/ownerMarket").createOwnerMarketRouter(market));
const { evaluatePaperCopy } = require("./services/paperCopy");
app.post("/api/owner/paper-copy", require("./security/ownerAuth"), (req, res) => {
    try { return res.json(evaluatePaperCopy(req.body)); }
    catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return res.status(400).json({ message: error.message });
    }
});
const databaseReady = require("./database/db").prepare("SELECT COUNT(*) FROM users WHERE id = 0");
const { openCustomerStore } = require("./services/customerStore");
const { createCustomerRouter, customerMail } = require("./routes/customers");
let customerDB;
let challenge;
if (process.env.NEXUS_CUSTOMER_DB_PATH) {
    try { customerDB = openCustomerStore(process.env.NEXUS_CUSTOMER_DB_PATH); }
    catch { console.error("Customer database unavailable"); }
}
app.locals.closeCustomers = () => customerDB?.close();
app.use("/customer", express.static(require("node:path").join(__dirname, "public", "customer")));
const customerMfaKey = process.env.NEXUS_CUSTOMER_MFA_KEY;
if ([2, 3, 4].includes(customerDB?.pragma("user_version", { simple: true }))) {
    try {
        require("./services/challengeMigration").verifyChallengeSchema(customerDB);
        challenge = require("./services/challenge").createChallenge(customerDB);
    } catch { console.error("Challenge storage unavailable"); }
}
app.use("/challenge", express.static(require("node:path").join(__dirname, "public", "challenge")));
app.get("/api/challenge/plans", (_req, res) => res.json(require("./services/subscriptionCatalog").subscriptionCatalog()));
app.get("/api/owner/challenge", require("./security/ownerAuth"), (_req, res) => challenge
    ? res.json(challenge.summary()) : res.status(503).json({ message: "Challenge storage unavailable" }));
const { createEnterprise } = require("./routes/enterprise");
let enterprise;
try { enterprise = createEnterprise(customerDB, ownerAgents.enterpriseLocalProvider); }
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
        console.log("NEXUS PAY AI backend listening on port", PORT);
    });
}

module.exports = app;
