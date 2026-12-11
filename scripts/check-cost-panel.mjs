// Browser check for step 6.3: the cost-log panel renders, asks for the password
// once, and shows live rows. Not part of the test suite.
//   node scripts/check-cost-panel.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT ?? 9451);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-cost-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  `--remote-debugging-port=${PORT}`,
  '--remote-allow-origins=*',
  `--user-data-dir=${profile}`,
  '--window-size=1280,800',
  'about:blank',
]);
chrome.stderr?.on('data', (data) => {
  const line = String(data);
  if (/error|failed/i.test(line)) console.log(`chrome: ${line.trim()}`);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let page = null;
  for (let i = 0; i < 100 && !page; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((entry) => entry.type === 'page');
    } catch {
      /* wait for Chrome */
    }
    if (!page) await sleep(100);
  }
  if (!page) throw new Error('no page');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      seq += 1;
      pending.set(seq, resolve);
      ws.send(JSON.stringify({ id: seq, method, params }));
    });
  const evaluate = async (expression) => {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true });
    return reply.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  // Panel exists with the prompt or a summary.
  const panelText = await evaluate(
    "document.querySelector('#cost-log')?.textContent ?? 'MISSING'",
  );
  console.log(`panel text: ${JSON.stringify(panelText)}`);

  // Simulate entering the password (the prompt is answered by the host page).
  await evaluate("window.prompt = () => 'local-dev-pw';");
  await evaluate("document.querySelector('#cost-log').click();");
  await sleep(1500);
  const after = await evaluate(
    "document.querySelector('#cost-log')?.textContent ?? 'MISSING'",
  );
  console.log(`after password: ${JSON.stringify(after)}`);

  const passwordStored = await evaluate(
    "Object.keys(localStorage).length + Object.keys(sessionStorage).length",
  );
  console.log(`storage keys (must be 0): ${passwordStored}`);

  const state = await evaluate('typeof __state');
  console.log(`__state: ${state}`);

  ws.close();
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
