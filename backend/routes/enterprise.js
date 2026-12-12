"use strict";

const express = require("express");
const { randomUUID } = require("node:crypto");
const { agentById } = require("../agents/registry");
const { verifyEnterpriseSchema } = require("../services/enterpriseMigration");

const specialties = Object.freeze({
    operations: "BUSINESS_DISCOVERY", software: "PROBLEM_SOLVER", market: "MARKET_INTELLIGENCE",
    analytics: "FINANCIAL_ANALYSIS", security: "SECURITY", marketing: "MARKETING"
});
const plans = Object.freeze(["STARTER", "BUSINESS", "PROFESSIONAL", "ENTERPRISE", "GLOBAL"]);
const valid = (value, limit) => typeof value === "string" && value.trim().length > 0 && value.length <= limit;
const invalid = res => res.status(400).json({ message: "invalid_input" });

function createEnterprise(db, provider) {
    const customer = express.Router();
    const owner = express.Router();
    if (!db || ![3, 4].includes(db.pragma("user_version", { simple: true }))) {
        const disabled = (_req, res) => res.status(503).json({ message: "enterprise_unavailable" });
        customer.use(disabled);
        owner.use(disabled);
        return { customer, owner };
    }
    verifyEnterpriseSchema(db);
    const company = db.prepare("SELECT id,name,industry,region,status,created FROM enterprises WHERE founder=?");
    const audit = db.prepare("INSERT INTO enterprise_audit(enterprise_id,actor,action,resource,created) VALUES(?,?,?,?,?)");
    const record = (companyId, actor, action, resource) => audit.run(companyId, actor, action, resource, Date.now());
    require("./enterpriseAnalysis").mountEnterpriseAnalysis(customer, { db, company, record, provider });
    customer.use("/university", require("./universityNetwork").createUniversityNetwork(db, company, record));
    customer.get("/", (req, res) => {
        const tenant = company.get(req.customerId);
        const requests = tenant ? db.prepare(`SELECT id,specialty,description,plan,status,created
            FROM enterprise_requests WHERE enterprise_id=? ORDER BY created DESC LIMIT 50`).all(tenant.id)
            .map(row => ({ ...row, plan: JSON.parse(row.plan) })) : [];
        res.json({ company: tenant ?? null, requests, plans, analysisAvailable: Boolean(provider?.authenticated), specialties: Object.keys(specialties), billingAvailable: false });
    });
    customer.post("/register", (req, res) => {
        const { name, industry, region } = req.body ?? {};
        if (!valid(name, 120) || !valid(industry, 100) || !valid(region, 100)) return invalid(res);
        const id = randomUUID();
        const result = db.transaction(() => {
            if (company.get(req.customerId)) return null;
            db.prepare("INSERT INTO enterprises(id,founder,name,industry,region,status,created) VALUES(?,?,?,?,?,'pending',?)")
                .run(id, req.customerId, name.trim(), industry.trim(), region.trim(), Date.now());
            record(id, "customer:" + req.customerId, "company_registered", id);
            return company.get(req.customerId);
        }).immediate();
        return result ? res.status(201).json(result) : res.sendStatus(409);
    });
    customer.post("/requests", (req, res) => {
        const { specialty, description } = req.body ?? {};
        if (typeof specialty !== "string" || !Object.hasOwn(specialties, specialty) || !valid(description, 1600)) return invalid(res);
        const result = db.transaction(() => {
            const tenant = company.get(req.customerId);
            if (tenant?.status !== "verified") return null;
            const agent = specialties[specialty];
            const highRisk = ["analytics", "security"].includes(specialty);
            const id = randomUUID();
            const status = highRisk ? "approval_required" : "quality_review";
            const plan = { mode: "rules_based", suggestedAgent: agentById.has(agent) ? agent : null, humanReview: highRisk,
                steps: ["confirm_scope", "collect_authorized_evidence", "evaluate_options", "review_deliverable"] };
            db.prepare("INSERT INTO enterprise_requests VALUES(?,?,?,?,?,?,?)")
                .run(id, tenant.id, specialty, description.trim(), JSON.stringify(plan), status, Date.now());
            record(tenant.id, "customer:" + req.customerId, "request_planned", id);
            return { id, specialty, status, plan };
        }).immediate();
        return result ? res.status(201).json(result) : res.sendStatus(403);
    });
    owner.get("/verification", (_req, res) => res.json(db.prepare(`SELECT id,name,industry,region,created
        FROM enterprises WHERE status='pending' ORDER BY created LIMIT 100`).all()));
    owner.post("/verification/:id", (req, res) => {
        const { decision, reference } = req.body ?? {};
        if (!["verified", "rejected"].includes(decision) || !valid(reference, 120)) return invalid(res);
        const id = req.params.id;
        const changed = db.transaction(() => {
            if (!db.prepare("UPDATE enterprises SET status=?,verification_ref=? WHERE id=? AND status='pending'")
                .run(decision, reference.trim(), id).changes) return false;
            record(id, "owner:" + req.owner.id, "company_" + decision, id);
            return true;
        }).immediate();
        return changed ? res.json({ id, status: decision }) : res.sendStatus(404);
    });
    return { customer, owner };
}

module.exports = { createEnterprise };
