// Manual step 7.4 check: write memories through the real HTTP handler, then
// read them back through the same path prompts use (bounded slices + ranking).
// Run with `npm run dev:api` up: node scripts/check-recall.mjs
import { recallMemoryLines } from '../client/src/memory-recall.ts';

process.loadEnvFile?.('.env');
const password = process.env.APP_ACCESS_PASSWORD ?? '';
if (!password) throw new Error('APP_ACCESS_PASSWORD not set in .env');

const base = process.env.API_URL ?? 'http://localhost:8787';
const now = Date.UTC(2026, 0, 10, 9, 0, 0);
const batch = [
  { at: now - 60_000, text: 'Bought groceries at Main Street Supermarket.', importance: 3, type: 'event', people: [], places: ['shop_supermarket'] },
  { at: now - 3_600_000, text: 'Worked at Brightwater Logistics.', importance: 2, type: 'event', people: [], places: ['office_brightwater'] },
  { at: now - 5 * 86_400_000, text: 'Missed the rent deadline and felt sick about it.', importance: 9, type: 'event', people: [], places: ['home_alex'] },
];

const save = await fetch(`${base}/api/memories`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-app-password': password },
  body: JSON.stringify({ memories: batch }),
});
console.log('save:', save.status, JSON.stringify(await save.json()));

const lines = await recallMemoryLines(
  { getPassword: () => password, url: `${base}/api/memories` },
  { now, keywords: ['rent', 'home'] },
);
console.log('recalled lines:');
for (const line of lines) console.log(' -', line);
