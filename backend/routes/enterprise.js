"use strict";

const express = require("express");
const { randomUUID } = require("node:crypto");
const { verifyEnterpriseSchema } = require("../services/enterpriseMigration");

const plans = Object.freeze(["STARTER", "BUSINESS", "PROFESSIONAL", "ENTERPRISE", "GLOBAL"]);
const valid = (value, limit) => typeof value === "string" && value.trim().length > 0 && value.length <= limit;
const invalid = res => res.status(400).json({ message: "invalid_input" });

// Company registration and owner verification back the university network.
// The AI request-analysis service was retired; its stored rows stay in the database untouched.
function createEnterprise(db) {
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
    customer.use("/university", require("./universityNetwork").createUniversityNetwork(db, company, record));
    customer.get("/", (req, res) => {
        res.json({ company: company.get(req.customerId) ?? null, plans, billingAvailable: false });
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
