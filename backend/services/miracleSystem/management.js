"use strict";
// Management layer: operations manager + project/task manager.
// Coordinates departments, tracks tasks, produces periodic reports.
class OperationsManager {
  constructor() { this.name = "Operations Manager"; this.departments = new Map(); }
  register(dept) { this.departments.set(dept.id, dept); return dept.id; }
  status() {
    const out = {};
    for (const [id, d] of this.departments) out[id] = typeof d.status === "function" ? d.status() : { id };
    return { name: this.name, departments: out };
  }
}
class ProjectManager {
  constructor() { this.name = "Project Manager"; this.tasks = []; this.seq = 0; }
  addTask(title, department, priority = 3) {
    const task = { id: `task-${++this.seq}`, title, department, priority, status: "open",
      createdAt: new Date().toISOString() };
    this.tasks.push(task); return task;
  }
  completeTask(id) { const t = this.tasks.find((x) => x.id === id); if (t) t.status = "done"; return t || null; }
  report() {
    const byDept = {};
    for (const t of this.tasks) { byDept[t.department] = byDept[t.department] || { open: 0, done: 0 }; byDept[t.department][t.status === "done" ? "done" : "open"]++; }
    return { total: this.tasks.length, open: this.tasks.filter((t) => t.status === "open").length,
      done: this.tasks.filter((t) => t.status === "done").length, byDepartment: byDept };
  }
}
module.exports = { OperationsManager, ProjectManager };
