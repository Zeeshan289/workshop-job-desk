// Tiny Chrome DevTools driver: starts headless Chrome, opens the page, runs test steps.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333 + Math.floor(Math.random() * 500);

export async function start(file) {
  const prof = mkdtempSync(join(tmpdir(), 'cdp-'));
  // Set HEADED=1 to watch the test in a normal Chrome window (still a separate, empty profile)
  const proc = spawn(CHROME, [...(process.env.HEADED ? [] : ['--headless=new']), `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
  let tabs;
  for (let i = 0; i < 50; i++) {
    try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tabs.some(t => t.type === 'page')) break; } catch {}
    await sleep(200);
  }
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const wait = new Map(); const errors = []; const listeners = [];
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value ?? a.description).join(' '));
    listeners.forEach(f => f(d));
  };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Page.enable');
  const loaded = () => new Promise(r => { const f = d => { if (d.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(f), 1); r(); } }; listeners.push(f); });
  const url = pathToFileURL(file).href;
  const api = {
    errors, send, url,
    async goto(u = url) { const l = loaded(); await send('Page.navigate', { url: u }); await l; await sleep(150); },
    async reload() { const l = loaded(); await send('Page.reload'); await l; await sleep(150); },
    async js(expr) {
      const r = await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.result.exceptionDetails) throw new Error('JS error: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
      return r.result.result.value;
    },
    async size(width, height, mobile = false) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); await sleep(150); },
    async shot(path, full = true) {
      const { result } = await send('Page.getLayoutMetrics');
      const h = full ? Math.ceil(result.cssContentSize.height) : undefined;
      const r = await send('Page.captureScreenshot', full ? { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: result.cssLayoutViewport.clientWidth, height: Math.min(h, 6000), scale: 1 } } : { format: 'png' });
      (await import('node:fs')).writeFileSync(path, Buffer.from(r.result.data, 'base64'));
    },
    async downloadsTo(dir) {
      const r = await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
      if (r.error) await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
    },
    async setFile(selector, path) {
      const doc = await send('DOM.getDocument');
      const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector });
      await send('DOM.setFileInputFiles', { files: [path], nodeId: q.result.nodeId });
      await sleep(250);
    },
    async key(key, code, vk) {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk });
      await sleep(80);
    },
    async media(features) { await send('Emulation.setEmulatedMedia', { features }); await sleep(120); },
    async mouse(x, y, action = 'move') {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      if (action === 'press' || action === 'click') await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      if (action === 'click' || action === 'release') await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      await sleep(250);
    },
    close() { ws.close(); proc.kill(); }
  };
  return api;
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
