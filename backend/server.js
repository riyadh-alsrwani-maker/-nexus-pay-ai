"use strict";

require("dotenv").config({
    path: require("path").join(__dirname, ".env")
});

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");

const app = express();

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "127.0.0.1";

app.disable("x-powered-by");

app.use(helmet());

app.use(cors({
    origin: process.env.FRONTEND_URL || false,
    credentials: true
}));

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
    res.status(200).json({
        project: "NEXUS PAY AI",
        version: "1.0.0",
        message: "Central Financial Intelligence System",
        status: "running"
    });
});

// فحص صحة النظام
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        system: "NEXUS PAY AI",
        status: "healthy",
        timestamp: new Date().toISOString()
    });
});

app.use("/owner", express.static(require("node:path").join(__dirname, "public", "owner")));

// Owner routes are mounted only after the security middleware and request limits.
app.use("/api/owner", require("./routes/ownerSetup"));
app.use("/api/owner", require("./routes/ownerLogin"));
app.use("/api/owner/mfa", require("./routes/ownerMfa"));
app.use("/api/owner/dashboard", require("./routes/ownerDashboard"));
app.use("/api/owner/logout", require("./routes/ownerLogout"));
app.use("/api/owner/wallets", require("./routes/ownerWallets"));
app.use("/api/owner/revenue", require("./routes/ownerRevenue"));
const ownerAgents = require("./routes/ownerAgents");
app.use("/api/owner/agents", ownerAgents);
app.locals.closeAgentQueue = ownerAgents.closeAgentQueue;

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
