import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = await mkdtemp(path.join(tmpdir(), 'dirgest-browser-'));
await writeFile(path.join(fixture, 'package.json'), JSON.stringify({ name: 'browser-game-fixture' }));
await writeFile(path.join(fixture, 'game.js'), 'export const game = true;');
const server = spawn(process.execPath, [path.join(root, 'packages/api/bin/server.js')], {
  cwd: fixture, stdio: 'ignore',
  env: { ...process.env, PORT: '3947', DIRGEST_API_KEYS: '', DIRGEST_RATE_LIMIT_MAX: '1000' },
});
let browser;
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch('http://localhost:3947/healthz')).ok) break; } catch {}
    if (attempt >= 100) throw new Error('API did not start');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://localhost:3947');
  await page.getByRole('button', { name: 'Mock', exact: true }).click();
  await page.getByPlaceholder('/path/to/project').fill(fixture);
  await page.getByRole('button', { name: 'Inspect directory', exact: true }).click();
  await page.getByRole('heading', { name: 'browser-game-fixture', exact: true }).waitFor();
  const generated = page.waitForResponse((res) => res.url().endsWith('/suggestions'));
  await page.getByRole('button', { name: 'game', exact: true }).click();
  const suggestionResponse = await generated;
  assert.equal(suggestionResponse.request().postDataJSON().mode, 'game');
  assert.equal(suggestionResponse.status(), 200);
  await page.getByText(/mock placeholders/).waitFor();
  await page.getByLabel('Recommendation count').fill('20');
  await page.getByLabel('Recommendation focus').selectOption('game');
  const recommended = page.waitForResponse((res) => res.url().endsWith('/recommendations'));
  await page.getByRole('button', { name: 'Recommend top 20', exact: true }).click();
  const recommendationResponse = await recommended;
  assert.deepEqual(recommendationResponse.request().postDataJSON(), { count: 20, mock: true, focus: 'game' });
  const { data } = await recommendationResponse.json();
  assert.equal(data.recommendations.length, 20);
  assert.ok(data.recommendations.every((idea) => idea.mode === 'game'));
  await page.getByText(/20 recommendations/).waitFor();
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backlog (20)', exact: true }).click();
  const download = await downloadEvent;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const markdown = Buffer.concat(chunks).toString('utf8');
  assert.equal((markdown.match(/- Status: To do/g) || []).length, 20);
  assert.match(markdown, /Category: game/);
  assert.match(markdown, /Source: recommend/);
  assert.equal(errors.length, 0, errors.join('\n'));
  const emitted = (await readdir(path.join(root, 'packages/web/src'), { recursive: true })).filter((file) => file.endsWith('.js'));
  assert.deepEqual(emitted, [], 'Web build must not emit shadow JavaScript into src');
  console.log('PASS: shipped bundle directory inspection, game suggestions, count/focus, curated backlog download, and no source emission.');
} finally {
  await browser?.close();
  server.kill();
  await new Promise((resolve) => { if (server.exitCode !== null || server.signalCode !== null) resolve(); else server.once('exit', resolve); });
  await rm(fixture, { recursive: true, force: true });
}
