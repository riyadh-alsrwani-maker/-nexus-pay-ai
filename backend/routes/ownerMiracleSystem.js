"use strict";
// Owner-only Miracle System routes. Dry-run/paper only.
// Wire in server.js with one line, e.g.:
//   app.use("/api/owner/miracle-system", require("./routes/ownerMiracleSystem")(ownerAuth));
const express = require("express");
const { createMiracleSystem } = require("../services/miracleSystem");

module.exports = function ownerMiracleSystem(ownerAuth) {
  const router = express.Router();
  const system = createMiracleSystem({});
  if (ownerAuth) router.use(ownerAuth);
  router.get("/org-chart", (req, res) => res.json(system.orgChart()));
  router.get("/status", (req, res) => res.json(system.status()));
  router.get("/daily-report", (req, res) => res.json(system.dailyReport()));
  router.get("/departments/:id", (req, res) => {
    const d = system.departments[req.params.id];
    return d ? res.json(d.status()) : res.status(404).json({ error: "unknown_department" });
  });
  router.post("/tasks", (req, res) => res.json(system.projects.addTask(req.body.title || "مهمة", req.body.department || "operations", req.body.priority || 3)));
  router.post("/accounting/record", (req, res) => res.json(system.departments.accounting.record(req.body.type, Number(req.body.amount), req.body.category || "general", req.body.note || "")));
  router.get("/accounting/report", (req, res) => res.json(system.departments.accounting.report()));
  router.post("/monitoring/observe", (req, res) => res.json(system.departments.monitoring.observe(req.body.source || "system", req.body.metric || "health", Number(req.body.value || 0), req.body.threshold)));
  return router;
};
