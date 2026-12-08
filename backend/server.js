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

// معالجة المسارات غير الموجودة
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "API endpoint not found"
    });
});

// معالجة الأخطاء
app.use((err, req, res, next) => {
    console.error("System Error:", err.message);

    res.status(500).json({
        success: false,
        message: "Internal Server Error"
    });
});

// تشغيل الخادم
app.listen(PORT, () => {
    console.log("--------------------------------");
    console.log("NEXUS PAY AI");
    console.log("Central Backend Started");
    console.log("Port:", PORT);
    console.log("--------------------------------");
});
