"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const { verifyAudit } = require("./agents/queue");

function collectCheckpoint(source, output, key) {
    if (!source || !output || !Buffer.isBuffer(key) || key.length !== 32) throw new Error("Checkpoint source, destination and key required");
    const sourceFile = fs.realpathSync(source);
    const directory = fs.realpathSync(path.dirname(output));
    const target = path.join(directory, path.basename(output));
    const normalized = value => process.platform === "win32" ? value.toLowerCase() : value;
    if (normalized(directory) === normalized(path.dirname(sourceFile))) throw new Error("Use separately protected checkpoint storage");
    const lock = target + ".lock";
    const lockFd = fs.openSync(lock, "wx", 0o600);
    try {
        const existing = fs.lstatSync(target, { throwIfNoEntry: false });
        if (existing && (!existing.isFile() || existing.size > 4096 || existing.nlink !== 1)) throw new Error("Invalid checkpoint file");
        const prior = existing ? JSON.parse(fs.readFileSync(target, "utf8")) : undefined;
        const db = new Database(sourceFile, { readonly: true, fileMustExist: true });
        let checkpoint;
        try { checkpoint = verifyAudit(db, key, prior); } finally { db.close(); }
        if (!checkpoint) throw new Error("No signed audit events available");
        const temp = target + ".new";
        const fd = fs.openSync(temp, "wx", 0o600);
        try {
            try { fs.writeFileSync(fd, JSON.stringify(checkpoint) + "\n"); fs.fsyncSync(fd); }
            finally { fs.closeSync(fd); }
            fs.renameSync(temp, target);
        } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
        return checkpoint;
    } finally {
        fs.closeSync(lockFd);
        fs.unlinkSync(lock);
    }
}

if (require.main === module) {
    try {
        const key = process.env.NEXUS_AI_AUDIT_KEY;
        if (!/^[a-f0-9]{64}$/i.test(key ?? "")) throw new Error("Checkpoint signer key unavailable to collector");
        collectCheckpoint(process.env.NEXUS_AI_QUEUE_PATH, process.env.NEXUS_AI_AUDIT_CHECKPOINT_PATH, Buffer.from(key, "hex"));
        console.log("Verified and saved audit checkpoint");
    } catch {
        console.error("Audit checkpoint was not advanced; verify storage, key and chain integrity.");
        process.exitCode = 1;
    }
}

module.exports = { collectCheckpoint };
