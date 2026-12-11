"use strict";

const express = require("express");
const rateLimit = require("express-rate-limit");
const { randomBytes, scryptSync } = require("node:crypto");
const { hashPassword, verifyPassword } = require("../security/password");
const { hashToken } = require("../security/ownerSessions");
const { createMfaSetup, decryptSecret } = require("../security/mfa");
const { matchingStep } = require("../security/ownerTotp");
const { subscriptionCatalog } = require("../services/subscriptionCatalog");

const emailAddress = value => typeof value === "string" && value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) ? value.toLowerCase() : null;
const passwordValid = value => typeof value === "string" && value.length >= 12 && value.length <= 128;
const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const dummy = `scrypt$16384$8$1$${"00".repeat(16)}$${scryptSync("fixture-neutral-password", Buffer.alloc(16), 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex")}`;
const safeAsync = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

function customerMail(env = process.env) {
    const key = env.NEXUS_CUSTOMER_RESEND_KEY;
    const from = emailAddress(env.NEXUS_CUSTOMER_EMAIL_FROM);
    if (!from || !/^[!-~]{16,256}$/.test(key ?? "")) return undefined;
    return async ({ email, purpose, token, language }) => {
        const subject = language === "ar" ? "رمز حساب العميل في NEXUS PAY AI" : "NEXUS PAY AI customer account code";
        const action = purpose === "enroll" ? "confirm registration" : "recover the account";
        const response = await fetch("https://api.resend.com/emails", { method: "POST", redirect: "error",
            signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify({ from, to: [email], subject, text: language === "ar"
                ? `استخدم هذا الرمز في نموذج حساب العميل. صالح لمدة 15 دقيقة.\n${token}`
                : `Use this code to ${action}. It expires in 15 minutes.\n${token}` }) });
        await response.body?.cancel().catch(() => {});
        if (!response.ok) throw Error("Customer mail unavailable");
    };
}

function createCustomerRouter({ db, sendMail, mfaKey, challenge, enterprise }) {
    const router = express.Router();
    router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
    router.get("/availability", (_req, res) => res.json({ accounts: Boolean(db), email: Boolean(db && sendMail), mfa: Boolean(db && mfaKey) }));
    if (!db) {
        router.use((_req, res) => res.status(503).json({ message: "customer_unavailable" }));
        return router;
    }
    const authenticationRate = rateLimit({ windowMs: 15 * 60_000, limit: 35, standardHeaders: "draft-7", legacyHeaders: false });
    const visitRate = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false });
    const byEmail = db.prepare("SELECT * FROM customers WHERE email=?");
    const byId = db.prepare("SELECT * FROM customers WHERE id=?");
    const event = db.prepare("INSERT INTO customer_events(customer_id, action, occurred) VALUES (?, ?, ?)");
    const revokeAll = db.prepare("DELETE FROM customer_sessions WHERE customer_id=?");
    const readCode = db.prepare("SELECT * FROM customer_codes WHERE hash=? AND purpose=? AND expires>?");
    const matchCode = (code, purpose) => typeof code === "string" && /^[a-f0-9]{64}$/.test(code) ? readCode.get(hashToken(code), purpose, Date.now()) : undefined;
    const deleteCode = db.prepare("DELETE FROM customer_codes WHERE hash=?");
    const profile = row => ({ id: row.id, email: row.email, name: row.name, language: row.language, role: "customer",
        mfa: Boolean(row.secret), marketingConsent: Boolean(row.marketing_consent) });
    const invalid = res => res.status(400).json({ message: "invalid_input" });
    const denied = res => res.status(401).json({ message: "verification_required" });
    const issueCode = db.prepare(`INSERT INTO customer_codes VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(customer_id,purpose) DO UPDATE SET hash=excluded.hash, expires=excluded.expires, requested=excluded.requested
        WHERE customer_codes.requested <= excluded.requested-60000`);
    async function deliver(customer, purpose) {
        const now = Date.now();
        const token = randomBytes(32).toString("hex");
        const digest = hashToken(token);
        if (!issueCode.run(customer.id, purpose, digest, now + 900_000, now).changes) return;
        try { await sendMail({ email: customer.email, language: customer.language, purpose, token }); }
        catch { deleteCode.run(digest); }
    }
    router.post("/register", authenticationRate, safeAsync(async (req, res) => {
        const { email: raw, name, password, language, campaign, referral } = req.body ?? {};
        const email = emailAddress(raw);
        if (!email || !text(name, 100) || !passwordValid(password) || !["ar", "en"].includes(language)) return invalid(res);
        if (!sendMail) return res.status(503).json({ message: "mail_unavailable" });
        const hash = await hashPassword(password);
        db.transaction(() => {
            const inserted = db.prepare("INSERT OR IGNORE INTO customers(email,password_hash,name,language) VALUES (?,?,?,?)")
                .run(email, hash, name.trim(), language);
            if (inserted.changes && campaign === true) challenge?.registration(inserted.lastInsertRowid, referral);
        }).immediate();
        const customer = byEmail.get(email);
        if (await verifyPassword(password, customer.password_hash) && !customer.verified) {
            void deliver(customer, "enroll").catch(() => {});
        }
        return res.status(202).json({ accepted: true });
    }));
    router.post("/verify", authenticationRate, safeAsync(async (req, res) => {
        const { code, password } = req.body ?? {};
        if (!passwordValid(password)) return invalid(res);
        const challenge = matchCode(code, "enroll");
        const customer = challenge && byId.get(challenge.customer_id);
        if (!await verifyPassword(password, customer?.password_hash ?? dummy) || !customer || customer.verified) return denied(res);
        const verified = db.transaction(() => {
            if (!matchCode(code, "enroll") || byId.get(customer.id)?.password_hash !== customer.password_hash) return false;
            deleteCode.run(challenge.hash);
            db.prepare("UPDATE customers SET verified=1 WHERE id=?").run(customer.id);
            event.run(customer.id, "email_verified", Date.now());
            return true;
        }).immediate();
        return verified ? res.sendStatus(204) : denied(res);
    }));
    function validStep(customer, code) {
        if (!customer.secret || !mfaKey) return null;
        const step = matchingStep(decryptSecret(customer.secret, mfaKey), code);
        return step !== null && (customer.last_step === null || step > customer.last_step) ? step : null;
    }
    router.post("/login", authenticationRate, safeAsync(async (req, res) => {
        const { email: raw, password, code } = req.body ?? {};
        const email = emailAddress(raw);
        if (!email || !passwordValid(password)) return invalid(res);
        const row = byEmail.get(email);
        if (!await verifyPassword(password, row?.password_hash ?? dummy) || !row?.verified) return denied(res);
        const token = "cust_" + randomBytes(32).toString("hex");
        const expiresAt = Date.now() + 8 * 3600_000;
        const session = db.transaction(() => {
            const current = byId.get(row.id);
            if (!current?.verified || current.password_hash !== row.password_hash) return false;
            const step = validStep(current, code);
            if (current.secret && step === null) return false;
            if (step !== null) db.prepare("UPDATE customers SET last_step=? WHERE id=?").run(step, row.id);
            db.prepare("DELETE FROM customer_sessions WHERE customer_id=? AND expires<=?").run(row.id, Date.now());
            db.prepare("INSERT INTO customer_sessions VALUES (?,?,?)").run(hashToken(token), row.id, expiresAt);
            event.run(row.id, "login", Date.now());
            return true;
        }).immediate();
        return session ? res.json({ token, expiresAt }) : denied(res);
    }));
    router.post("/recover", authenticationRate, safeAsync(async (req, res) => {
        const email = emailAddress(req.body?.email);
        if (!email) return invalid(res);
        if (!sendMail) return res.status(503).json({ message: "mail_unavailable" });
        const customer = byEmail.get(email);
        if (customer) void deliver(customer, "recover").catch(() => {});
        return res.status(202).json({ accepted: true });
    }));
    router.post("/recover/complete", authenticationRate, safeAsync(async (req, res) => {
        const { code, password, mfa } = req.body ?? {};
        if (!passwordValid(password)) return invalid(res);
        const hash = await hashPassword(password);
        const changed = db.transaction(() => {
            const challenge = matchCode(code, "recover");
            if (!challenge) return false;
            const current = byId.get(challenge.customer_id);
            const step = validStep(current, mfa);
            if (current.secret && step === null) return false;
            db.prepare("UPDATE customers SET password_hash=?,verified=1,last_step=?,pending_secret=NULL,pending_until=NULL WHERE id=?")
                .run(hash, step, current.id);
            db.prepare("DELETE FROM customer_codes WHERE customer_id=?").run(current.id);
            revokeAll.run(current.id);
            event.run(current.id, "password_recovered", Date.now());
            return true;
        }).immediate();
        return changed ? res.sendStatus(204) : denied(res);
    }));
    router.post("/challenge/visit", visitRate, (req, res) => {
        if (!challenge) return res.sendStatus(503);
        return challenge.visit(req.body?.id, req.body?.source) ? res.sendStatus(204) : invalid(res);
    });

    router.use((req, res, next) => {
        const token = /^Bearer (cust_[a-f0-9]{64})$/.exec(req.get("Authorization") ?? "")?.[1];
        const digest = token && hashToken(token);
        const row = digest && db.prepare("SELECT customer_id FROM customer_sessions WHERE hash=? AND expires>?").get(digest, Date.now());
        if (!row) return denied(res);
        req.customerId = row.customer_id;
        req.customerSession = digest;
        return next();
    });
    if (enterprise) router.use("/enterprise", enterprise);
    router.get("/profile", (req, res) => res.json(profile(byId.get(req.customerId))));
    router.get("/subscription-interest", (req, res) => {
        const latest = db.prepare(`SELECT action FROM customer_events WHERE customer_id=? AND action LIKE 'subscription-interest:%'
            ORDER BY id DESC LIMIT 1`).get(req.customerId);
        return res.json({ plan: latest?.action.split(":")[1] ?? null, checkoutAvailable: false });
    });
    router.post("/subscription-interest", (req, res) => {
        const planId = req.body?.plan;
        if (Object.keys(req.body ?? {}).length !== 1 || !subscriptionCatalog().plans.some(plan => plan.id === planId && plan.status === "proposed")) return invalid(res);
        db.transaction(() => {
            const latest = db.prepare(`SELECT action FROM customer_events WHERE customer_id=? AND action LIKE 'subscription-interest:%'
                ORDER BY id DESC LIMIT 1`).get(req.customerId);
            const action = `subscription-interest:${planId}`;
            if (latest?.action !== action) event.run(req.customerId, action, Date.now());
        }).immediate();
        return res.status(202).json({ plan: planId, status: "interest_recorded", checkoutAvailable: false });
    });
    router.get("/challenge", (req, res) => challenge ? res.json(challenge.status(req.customerId)) : res.sendStatus(503));
    router.post("/challenge/enroll", (req, res) => challenge ? res.json(challenge.enroll(req.customerId)) : res.sendStatus(503));
    router.post("/challenge/complete", (req, res) => {
        if (!challenge) return res.sendStatus(503);
        const result = challenge.complete(req.customerId, req.body?.day, req.body?.answer);
        return result.state ? res.json(result.state) : res.sendStatus(result.code);
    });
    router.patch("/profile", (req, res) => {
        const { name, language, marketingConsent } = req.body ?? {};
        if (!text(name, 100) || !["ar", "en"].includes(language) ||
            (marketingConsent !== undefined && typeof marketingConsent !== "boolean")) return invalid(res);
        db.transaction(() => {
            db.prepare("UPDATE customers SET name=?,language=? WHERE id=?").run(name.trim(), language, req.customerId);
            if (marketingConsent !== undefined && db.prepare("UPDATE customers SET marketing_consent=? WHERE id=? AND marketing_consent<>?")
                .run(Number(marketingConsent), req.customerId, Number(marketingConsent)).changes) {
                event.run(req.customerId, marketingConsent ? "marketing_opt_in" : "marketing_opt_out", Date.now());
            }
            event.run(req.customerId, "profile_updated", Date.now());
        }).immediate();
        return res.json(profile(byId.get(req.customerId)));
    });
    router.post("/logout", (req, res) => {
        db.transaction(() => {
            db.prepare("DELETE FROM customer_sessions WHERE hash=?").run(req.customerSession);
            event.run(req.customerId, "logout", Date.now());
        }).immediate();
        return res.sendStatus(204);
    });
    router.post("/mfa/setup", authenticationRate, safeAsync(async (req, res) => {
        if (!mfaKey) return res.status(503).json({ message: "mfa_unavailable" });
        const row = byId.get(req.customerId);
        if (row.secret || !passwordValid(req.body?.password) || !await verifyPassword(req.body.password, row.password_hash)) return denied(res);
        const setup = createMfaSetup(row.email, mfaKey);
        const update = db.prepare(`UPDATE customers SET pending_secret=?,pending_until=? WHERE id=? AND secret IS NULL
            AND password_hash=? AND EXISTS (SELECT 1 FROM customer_sessions WHERE hash=? AND expires>?)`)
            .run(setup.encryptedSecret, Date.now() + 600_000, row.id, row.password_hash, req.customerSession, Date.now());
        return update.changes ? res.json({ secret: setup.secret, url: setup.otpauthUrl }) : denied(res);
    }));
    router.post("/mfa/confirm", authenticationRate, (req, res) => {
        if (!mfaKey) return res.status(503).json({ message: "mfa_unavailable" });
        const enrolled = db.transaction(() => {
            const row = byId.get(req.customerId);
            if (row.secret || !row.pending_secret || row.pending_until <= Date.now()) return false;
            const step = matchingStep(decryptSecret(row.pending_secret, mfaKey), req.body?.code);
            if (step === null) return false;
            db.prepare("UPDATE customers SET secret=pending_secret,pending_secret=NULL,pending_until=NULL,last_step=? WHERE id=?").run(step, row.id);
            revokeAll.run(row.id);
            event.run(row.id, "mfa_enabled", Date.now());
            return true;
        }).immediate();
        return enrolled ? res.sendStatus(204) : denied(res);
    });
    router.get("/portfolio", (req, res) => res.json({
        portfolio: db.prepare("SELECT created FROM customer_portfolios WHERE customer_id=?").get(req.customerId) ?? null,
        assets: [], transactions: [], funding: "unavailable"
    }));
    router.post("/portfolio", (req, res) => {
        db.transaction(() => {
            if (db.prepare("INSERT OR IGNORE INTO customer_portfolios VALUES (?,?)").run(req.customerId, Date.now()).changes)
                event.run(req.customerId, "portfolio_created", Date.now());
        }).immediate();
        return res.status(201).json({ funding: "unavailable" });
    });
    router.get("/tickets", (req, res) => res.json(db.prepare("SELECT id,subject,status,created FROM customer_tickets WHERE customer_id=? ORDER BY id DESC LIMIT 100").all(req.customerId)));
    router.post("/tickets", (req, res) => {
        const { subject, message } = req.body ?? {};
        if (!text(subject, 160) || !text(message, 4000)) return invalid(res);
        const id = db.transaction(() => {
            const result = db.prepare("INSERT INTO customer_tickets(customer_id,subject,status,created) VALUES (?,?,'open',?)")
                .run(req.customerId, subject.trim(), Date.now());
            db.prepare("INSERT INTO customer_ticket_messages(ticket_id,message,created) VALUES (?,?,?)").run(result.lastInsertRowid, message.trim(), Date.now());
            event.run(req.customerId, "ticket_created", Date.now());
            return result.lastInsertRowid;
        }).immediate();
        return res.status(201).json({ id });
    });
    router.get("/tickets/:id", (req, res) => {
        if (!/^[1-9]\d{0,14}$/.test(req.params.id)) return invalid(res);
        const ticket = db.prepare("SELECT id,subject,status,created FROM customer_tickets WHERE id=? AND customer_id=?").get(Number(req.params.id), req.customerId);
        if (!ticket) return res.sendStatus(404);
        return res.json({ ...ticket, messages: db.prepare("SELECT message,created FROM customer_ticket_messages WHERE ticket_id=? ORDER BY id LIMIT 100").all(ticket.id) });
    });
    router.post("/tickets/:id/messages", (req, res) => {
        const { message } = req.body ?? {};
        if (!/^[1-9]\d{0,14}$/.test(req.params.id) || !text(message, 4000)) return invalid(res);
        const code = db.transaction(() => {
            const ticket = db.prepare("SELECT id,status FROM customer_tickets WHERE id=? AND customer_id=?").get(Number(req.params.id), req.customerId);
            if (!ticket) return 404;
            if (ticket.status !== "open") return 409;
            db.prepare("INSERT INTO customer_ticket_messages(ticket_id,message,created) VALUES (?,?,?)").run(ticket.id, message.trim(), Date.now());
            event.run(req.customerId, "ticket_replied", Date.now());
            return 204;
        }).immediate();
        return res.sendStatus(code);
    });
    return router;
}

module.exports = { createCustomerRouter, customerMail };
