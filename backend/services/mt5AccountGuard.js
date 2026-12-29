"use strict";

// The last brake on an account: when its balance has fallen 15% from its highest, it takes no new trades until the owner
// stops the bot and starts it again. Open trades keep their stop at the broker. The daily limit alone would let an account
// lose 5% on one day after another. A withdrawal looks like a loss, so it can also bring the account here.
const MAX_FALL = 0.15;

// The balance is the one at the start of the terminal's day, so a fall is seen on the next day at the latest.
function createAccountGuard(db, account) {
    db.exec("CREATE TABLE IF NOT EXISTS mt5_account_high (account TEXT PRIMARY KEY, high REAL NOT NULL, stopped INTEGER NOT NULL) STRICT");
    const read = db.prepare("SELECT high, stopped FROM mt5_account_high WHERE account = ?");
    const write = db.prepare("INSERT INTO mt5_account_high VALUES (?, ?, ?) ON CONFLICT (account) DO UPDATE SET high = excluded.high, stopped = excluded.stopped");
    const forget = db.prepare("DELETE FROM mt5_account_high WHERE account = ?");

    function note(balance) {
        const known = read.get(account), high = Math.max(balance, known?.high ?? 0);
        const stopped = known?.stopped === 1 || balance <= high * (1 - MAX_FALL);
        if (known?.high !== high || known.stopped !== Number(stopped)) write.run(account, high, Number(stopped));
    }
    return { note, stopped: () => read.get(account)?.stopped === 1, restart: () => { forget.run(account); } };
}

module.exports = { createAccountGuard };
