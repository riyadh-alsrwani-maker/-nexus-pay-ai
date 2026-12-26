"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const {createMt5Status} = require("../routes/mt5Status");

test("24 simulated hours without an owner session, restart, outage, loss halt and UTC recovery", async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tickmill-"));
    const token = "ab".repeat(32);
    const start = Date.UTC(2026, 0, 7);
    let now = start, feed;
    const restart = () => {
        feed?.close();
        feed = createMt5Status({token, expectedAccount:"111", expectedServer:"TestBroker-01", clock:()=>now, ledgerPath:path.join(directory,"risk.sqlite")});
    };
    restart();
    const app = express();
    app.use(express.json({limit:"20kb"}));
    app.use((req,res,next)=>feed.router(req,res,next));
    const server = await new Promise(resolve=>{
        const instance = app.listen(0,"127.0.0.1",()=>resolve(instance));
    });
    t.after(async()=>{
        await new Promise(resolve=>server.close(resolve));
        feed.close();
        // Windows refuses to delete a database that is still open, so this also proves close() released it.
        fs.rmSync(directory,{recursive:true,force:true});
    });
    const url = "http://127.0.0.1:"+server.address().port+"/heartbeat";
    async function send(equity) {
        const sentAt = now/1000;
        const payload = {accountId:"111",accountMode:"demo",server:"TestBroker-01",symbol:"XAUUSD",
            terminalConnected:true,equity,sentAt,quote:{time:sentAt,bid:10,ask:11},
            candles:Array.from({length:100},(_,i)=>({time:Math.floor(sentAt/3600)*3600-(100-i)*3600,
                open:10,high:11,low:9,close:10,volume:100}))};
        const result = await fetch(url,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},
            body:JSON.stringify(payload)});
        assert.equal(result.status,204);
        await result.text();
    }
    for (let minute=0;minute<=1440;minute++) {
        now = start + minute*60000;
        if (minute === 400 || minute === 1300) restart();
        if (minute >= 700 && minute < 710) {
            if (minute >= 703) assert.equal(feed.view().status,"stale");
            continue;
        }
        await send(minute === 1200 ? 97 : 100);
        const view = feed.view();
        assert.equal(view.status,"connected");
        assert.equal(view.executionEnabled,false);
        assert.equal(view.risk.halted,minute>=1200 && minute<1440);
        assert.equal(Boolean(view.analysis),!view.risk.halted);
        assert.ok(view.history.length<=5);
        if (minute===400) assert.equal(view.history.length,5);
    }
});
