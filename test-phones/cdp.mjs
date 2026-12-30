import { readFileSync, writeFileSync, existsSync } from "node:fs";
const DIR = import.meta.dirname, STATE = DIR + "/state.json";
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const info = await (await fetch("http://127.0.0.1:9333/json/version")).json();
const ws = new WebSocket(info.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const wait = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { const [ok, no] = wait.get(d.id); wait.delete(d.id); d.error ? no(new Error(JSON.stringify(d.error))) : ok(d.result); } };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++n; wait.set(id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HELP = `window.w=(ms)=>new Promise(r=>setTimeout(r,ms));window.bs=()=>[...document.querySelectorAll('button,summary,[role=option]')].filter(x=>x.offsetParent||x.closest('dialog[open]'));window.b=(t,i=0)=>{const l=bs().filter(x=>(x.textContent.trim()||x.ariaLabel||'').startsWith(t)||x.ariaLabel===t);const x=l.at(i);if(!x)throw new Error('no button '+t+' in '+bs().map(y=>y.textContent.trim().slice(0,25)||y.ariaLabel).join('|'));x.click();};window.nav=(id)=>{const x=document.querySelector('[data-tutorial-id=nav-'+id+']');if(x.getAttribute('aria-current')!=='page')x.click();};window.typeIn=(sel,v)=>{const i=[...document.querySelectorAll(sel)].at(-1);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}));};window.sheet=()=>document.querySelector('[data-tutorial-id=panel-sheet]').innerText;`;
export async function phone(name, port, scheme = "dark") {
    if (!state[name]) {
        const { browserContextId } = await send("Target.createBrowserContext");
        const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
        await send("Browser.grantPermissions", { permissions: ["geolocation", "notifications", "clipboardReadWrite"], origin: `http://localhost:${port}`, browserContextId });
        state[name] = { targetId, port, scheme }; writeFileSync(STATE, JSON.stringify(state));
    }
    const { targetId } = state[name];
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await s("Page.enable"); await s("Runtime.enable");
    await s("Emulation.setDeviceMetricsOverride", { width: 375, height: 740, deviceScaleFactor: 2, mobile: true });
    await s("Emulation.setFocusEmulationEnabled", { enabled: true });
    const p = {
        scheme: (v) => s("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: v }] }),
        geo: (latitude, longitude, accuracy = 8) => s("Emulation.setGeolocationOverride", { latitude, longitude, accuracy }),
        ev: async (code) => { const r = await s("Runtime.evaluate", { expression: `(async()=>{${HELP}${code}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(name + ": " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 900)); return r.result.value; },
        go: async (path = "") => { await s("Page.navigate", { url: `http://localhost:${port}/JetLagHideAndSeek/${path}` }); await sleep(6000); },
        shot: async (file) => { const { data } = await s("Page.captureScreenshot", { format: "png" }); writeFileSync(`${DIR}/${file.includes("/") ? "" : "out/"}${file}.png`, Buffer.from(data, "base64")); },
    };
    await p.scheme(scheme);
    return p;
}
export const grant = async (name) => { const { targetInfos } = await send("Target.getTargets"); const t = targetInfos.find((x) => x.targetId === state[name].targetId); await send("Browser.grantPermissions", { permissions: ["geolocation", "notifications", "clipboardReadWrite"], origin: `http://localhost:${state[name].port}`, browserContextId: t.browserContextId }); };
export const done = () => ws.close();
