import http from "node:http";
import { phone, sleep, grant } from "./cdp.mjs";
const ann = await phone("ann", 4332), hal = await phone("hal", 4335);
await grant("ann"); await grant("hal");
const pos = { ann: [49.6, 6.1342], hal: [49.6113, 6.1296] };
// As a phone does: a fix now and then
setInterval(() => { ann.geo(...pos.ann).catch(()=>{}); hal.geo(...pos.hal).catch(()=>{}); }, 1500);
const AF = Object.getPrototypeOf(async () => {}).constructor;
http.createServer((q, r) => { let t = ""; q.on("data", (d) => (t += d)); q.on("end", async () => { const out = []; try { await new AF("ann", "hal", "sleep", "pos", "log", t)(ann, hal, sleep, pos, (x) => out.push(typeof x === "string" ? x : JSON.stringify(x))); } catch (e) { out.push("ERR " + e.message); } r.end(out.join("\n") + "\n"); }); }).listen(9444);
