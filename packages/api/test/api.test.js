import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../lib/server.js';

let app;
let tempDir;

test.beforeEach(async () => {
  ({ app } = createApp({ validApiKeys: [], rateLimit: { windowMs: 60_000, maxRequests: 1000 } }));
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'dirgest-api-'));
  await writeFile(path.join(tempDir, 'package.json'), JSON.stringify({ name: 'test-project', dependencies: { express: '^4' } }));
  await writeFile(path.join(tempDir, 'index.js'), 'export default {};');
});

test.afterEach(async () => {
  app = null;
  await import('node:fs').then((fs) => fs.promises.rm(tempDir, { recursive: true, force: true }));
});

async function req(method, path, body, headers = {}) {
  const init = { method, headers: { 'content-type': 'application/json', ...headers } };
  if (body) init.body = JSON.stringify(body);
  return app.request(path, init);
}

// --- Health ---

test('GET /healthz returns ok', async () => {
  const res = await req('GET', '/healthz');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.version, 'v1');
});

// --- Response envelope ---

test('success responses include ok, data, and meta', async () => {
  const res = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: 'export default {};' }], name: 'tiny' });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.ok(body.data);
  assert.ok(body.meta);
  assert.equal(body.meta.version, 'v1');
  assert.ok(body.meta.timestamp);
});

test('error responses include ok, error, and meta', async () => {
  const res = await req('POST', '/api/v1/projects/inspect/upload', {});
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.ok(body.error);
  assert.equal(body.error.code, 'bad-request');
});

// --- Upload inspection ---

test('POST /projects/inspect/upload builds context from files', async () => {
  const files = [
    { path: 'package.json', content: JSON.stringify({ name: 'my-app', dependencies: { react: '^18' } }) },
    { path: 'index.js', content: 'export default {};' },
  ];
  const res = await req('POST', '/api/v1/projects/inspect/upload', { files, name: 'my-app' });
  assert.equal(res.status, 201);
  const { data } = await res.json();
  assert.ok(data.id);
  assert.equal(data.context.name, 'my-app');
  assert.ok(data.context.summary);
});

test('POST /projects/inspect/upload rejects empty files array', async () => {
  const res = await req('POST', '/api/v1/projects/inspect/upload', { files: [] });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(body.error.message.includes('at least one'));
});

test('POST /projects/inspect/upload rejects files without path', async () => {
  const res = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ content: 'hi' }] });
  assert.equal(res.status, 400);
});

test('POST /projects/inspect/upload returns cached context for same files', async () => {
  const files = [{ path: 'x.js', content: 'export {};' }];
  const res1 = await req('POST', '/api/v1/projects/inspect/upload', { files, name: 'x' });
  const res2 = await req('POST', '/api/v1/projects/inspect/upload', { files, name: 'x' });
  const body1 = await res1.json();
  const body2 = await res2.json();
  assert.equal(body1.data.id, body2.data.id);
  assert.equal(res2.status, 200);
});

// --- Local directory inspection ---

test('POST /projects/inspect scans a local directory', async () => {
  const res = await req('POST', '/api/v1/projects/inspect', { directory: tempDir });
  assert.equal(res.status, 201);
  const { data } = await res.json();
  assert.ok(data.id);
  assert.equal(data.context.name, 'test-project');
});

test('POST /projects/inspect rejects missing directory', async () => {
  const res = await req('POST', '/api/v1/projects/inspect', {});
  assert.equal(res.status, 400);
});

test('POST /projects/inspect returns 404 for nonexistent directory', async () => {
  const res = await req('POST', '/api/v1/projects/inspect', { directory: '/nonexistent/path' });
  assert.equal(res.status, 404);
});

// --- GET project ---

test('GET /projects/:id returns cached context', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('GET', `/api/v1/projects/${id}`);
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.id, id);
  assert.ok(data.context);
});

test('GET /projects/:id returns 404 for unknown id', async () => {
  const res = await req('GET', '/api/v1/projects/unknown');
  assert.equal(res.status, 404);
});

// --- Suggestions ---

test('POST /projects/:id/suggestions generates mock suggestions', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('POST', `/api/v1/projects/${id}/suggestions`, { mode: 'ux', mock: true });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.mode, 'ux');
  assert.ok(Array.isArray(data.suggestions));
  assert.ok(data.suggestions.length >= 4);
  assert.ok(data.suggestions[0].title);
  assert.ok(data.suggestions[0].prompt);
});

test('POST /projects/:id/suggestions rejects invalid mode', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('POST', `/api/v1/projects/${id}/suggestions`, { mode: 'invalid' });
  assert.equal(res.status, 400);
});

test('POST /projects/:id/suggestions returns 404 for unknown project', async () => {
  const res = await req('POST', '/api/v1/projects/fake/suggestions', { mock: true });
  assert.equal(res.status, 404);
});

test('POST /projects/:id/recommendations generates mock cross-category recommendations', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('POST', `/api/v1/projects/${id}/recommendations`, { count: 10, mock: true });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.count, 10);
  assert.ok(Array.isArray(data.recommendations));
  assert.equal(data.recommendations.length, 10);
  assert.ok(data.recommendations.some((recommendation) => recommendation.mode === 'ai'));
});

test('POST /projects/:id/recommendations rejects invalid count', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('POST', `/api/v1/projects/${id}/recommendations`, { count: 3, mock: true });
  assert.equal(res.status, 400);
});

// --- Ask ---

test('POST /projects/:id/ask evaluates a feature idea', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('POST', `/api/v1/projects/${id}/ask`, { question: 'add dark mode toggle', mock: true });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(typeof data.response.fit, 'boolean');
  assert.ok(data.response.reasoning);
});

test('POST /projects/:id/ask rejects missing question', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('POST', `/api/v1/projects/${id}/ask`, {});
  assert.equal(res.status, 400);
});

// --- Feature review ---

async function uploadProject() {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  return id;
}

test('POST /projects/:id/review splits a markdown feature list into fits and misfits', async () => {
  const id = await uploadProject();
  const res = await req('POST', `/api/v1/projects/${id}/review`, { content: '- Add dark mode toggle\n- A vague aspiration about the future\n', filename: 'features.md', mock: true });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.review.source, 'features.md');
  assert.equal(data.review.total, 2);
  assert.equal(data.review.fits.length, 1);
  assert.equal(data.review.misfits.length, 1);
  assert.ok(data.review.fits[0].prompt.length >= 80);
  assert.ok(data.review.misfits[0].reasoning);
});

test('POST /projects/:id/review accepts a features array', async () => {
  const id = await uploadProject();
  const res = await req('POST', `/api/v1/projects/${id}/review`, { features: ['Add dark mode toggle'], mock: true });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.review.total, 1);
});

test('POST /projects/:id/review dedupes a features array before reviewing', async () => {
  const id = await uploadProject();
  const res = await req('POST', `/api/v1/projects/${id}/review`, { features: ['Add dark mode toggle', 'add dark mode toggle', ' Add dark mode toggle. '], mock: true });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.review.total, 1);
});

test('POST /projects/:id/review rejects unsupported file types, missing input, and oversized content', async () => {
  const id = await uploadProject();
  const badType = await req('POST', `/api/v1/projects/${id}/review`, { content: '- Add dark mode toggle', filename: 'features.json', mock: true });
  assert.equal(badType.status, 400);
  const missing = await req('POST', `/api/v1/projects/${id}/review`, { mock: true });
  assert.equal(missing.status, 400);
  const empty = await req('POST', `/api/v1/projects/${id}/review`, { content: '\n\n', filename: 'features.md', mock: true });
  assert.equal(empty.status, 400);
  const oversized = await req('POST', `/api/v1/projects/${id}/review`, { content: 'x'.repeat(64 * 1024 + 1), filename: 'features.md', mock: true });
  assert.equal(oversized.status, 413);
});

// --- History ---

test('GET /projects/:id/history returns history array', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('GET', `/api/v1/projects/${id}/history`);
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.ok(Array.isArray(data.history));
});

test('POST /projects/:id/history records a selection', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  const res = await req('POST', `/api/v1/projects/${id}/history`, { mode: 'ask', title: 'dark mode toggle', verdict: 'fit', question: 'add dark mode toggle' });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.recorded, true);
  const listed = await req('GET', `/api/v1/projects/${id}/history`);
  const { data: listedData } = await listed.json();
  assert.equal(listedData.history[0].verdict, 'fit');
  assert.equal(listedData.history[0].question, 'add dark mode toggle');
});

test('POST /projects/:id/history records a coding prompt with the selection', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'save.js', content: '{}' }], name: 'save-project' });
  const { data: { id } } = await insp.json();
  const prompt = 'Implement a project health summary dashboard that uses existing project conventions and tests.';
  const res = await req('POST', `/api/v1/projects/${id}/history`, { mode: 'growth', title: 'Project Health Summary', prompt });
  assert.equal(res.status, 200);
  const listed = await req('GET', `/api/v1/projects/${id}/history`);
  const { data: listedData } = await listed.json();
  const saved = listedData.history.filter((entry) => entry.title === 'Project Health Summary' && entry.prompt === prompt);
  assert.equal(saved.length >= 1, true);
});

test('POST /projects/:id/history records an excluded suggestion', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'exclude.js', content: '{}' }], name: 'exclude-project' });
  const { data: { id } } = await insp.json();
  const res = await req('POST', `/api/v1/projects/${id}/history`, { mode: 'balanced', title: 'Project Health Summary', verdict: 'excluded' });
  assert.equal(res.status, 200);
  const listed = await req('GET', `/api/v1/projects/${id}/history`);
  const { data: listedData } = await listed.json();
  const excluded = listedData.history.filter((entry) => entry.verdict === 'excluded');
  assert.equal(excluded.at(-1)?.title, 'Project Health Summary');
});

test('DELETE /projects/:id/history clears history', async () => {
  const insp = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'a.js', content: '{}' }], name: 'a' });
  const { data: { id } } = await insp.json();
  await req('POST', `/api/v1/projects/${id}/history`, { mode: 'balanced', title: 'Gone' });
  const res = await req('DELETE', `/api/v1/projects/${id}/history`);
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.cleared, true);
});

// --- Auth ---

test('auth middleware rejects missing key when keys are configured', async () => {
  ({ app } = createApp({ validApiKeys: ['secret-key'] }));
  const res = await req('GET', '/api/v1/projects/unknown');
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, 'unauthorized');
});

test('auth middleware rejects invalid key', async () => {
  ({ app } = createApp({ validApiKeys: ['secret-key'] }));
  const res = await req('GET', '/api/v1/projects/unknown', null, { 'x-api-key': 'wrong' });
  assert.equal(res.status, 403);
});

test('auth middleware accepts valid key', async () => {
  ({ app } = createApp({ validApiKeys: ['secret-key'] }));
  const res = await req('GET', '/api/v1/projects/unknown', null, { 'x-api-key': 'secret-key' });
  assert.equal(res.status, 404);
});

test('auth middleware passes through when no keys configured', async () => {
  ({ app } = createApp({ validApiKeys: [] }));
  const res = await req('GET', '/api/v1/projects/unknown');
  assert.equal(res.status, 404);
});

// --- 404 ---

test('unknown route returns 404 with envelope', async () => {
  const res = await req('GET', '/nope');
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'not-found');
});

// --- Async jobs ---

test('POST /projects/:id/inspect/async creates a job and GET /jobs/:id polls it', async () => {
  const res1 = await req('POST', '/api/v1/projects/fake/inspect/async', { directory: tempDir });
  assert.equal(res1.status, 202);
  const { data: job } = await res1.json();
  assert.ok(job.id);
  assert.equal(job.status, 'pending');

  await new Promise((r) => setTimeout(r, 100));

  const res2 = await req('GET', `/api/v1/jobs/${job.id}`);
  assert.equal(res2.status, 200);
  const { data: result } = await res2.json();
  assert.ok(result.status === 'completed' || result.status === 'pending');
});

test('GET /jobs/:unknown returns 404', async () => {
  const res = await req('GET', '/api/v1/jobs/nonexistent');
  assert.equal(res.status, 404);
});

test('capabilities and game routes expose SDK modes and focus', async () => {
  const capability = await req('GET', '/api/v1/capabilities');
  assert.equal(capability.status, 200);
  assert.deepEqual((await capability.json()).data.suggestionModes, (await import('@dirgest/sdk')).SUGGESTION_MODES);
  const id = await uploadProject();
  const suggested = await req('POST', `/api/v1/projects/${id}/suggestions`, { mode: 'game', mock: true });
  assert.equal(suggested.status, 200);
  assert.equal((await suggested.json()).data.mode, 'game');
  for (const count of [5, 20]) {
    const res = await req('POST', `/api/v1/projects/${id}/recommendations`, { count, focus: 'game', mock: true });
    assert.equal(res.status, 200);
    const { data } = await res.json();
    assert.equal(data.count, count);
    assert.equal(data.focus, 'game');
    assert.equal(data.recommendations.length, count);
    assert.ok(data.recommendations.every((idea) => idea.mode === 'game'));
  }
  const invalid = await req('POST', `/api/v1/projects/${id}/recommendations`, { focus: 'unknown', mock: true });
  assert.equal(invalid.status, 400);
});

test('directory and uploaded inspections preserve crawl choice independently', async () => {
  for (const crawl of [false, true]) {
    const local = await req('POST', '/api/v1/projects/inspect', { directory: tempDir, crawl });
    assert.equal(local.status, 201);
    assert.equal((await local.json()).data.context.crawl, crawl);
    const uploaded = await req('POST', '/api/v1/projects/inspect/upload', { files: [{ path: 'deep/game.js', content: 'export const game = true;' }], crawl });
    assert.equal(uploaded.status, 201);
    const { data } = await uploaded.json();
    assert.equal(data.context.crawl, crawl);
    assert.equal(data.context.tree.includes('deep/game.js'), crawl);
  }
  const invalid = await req('POST', '/api/v1/projects/inspect', { directory: tempDir, crawl: 'false' });
  assert.equal(invalid.status, 400);
});

test('backlog exports curated tasks with the shared CLI format and no history mutation', async () => {
  const id = await uploadProject();
  const ideas = [{ title: 'Improve Game Controls', prompt: 'Implement accessible keyboard controls.', mode: 'game' }];
  const before = await (await req('GET', `/api/v1/projects/${id}/history`)).json();
  const res = await req('POST', `/api/v1/projects/${id}/backlog`, { source: 'recommend', ideas });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.match(data.markdown, /Agent Backlog/);
  assert.match(data.markdown, /Category: game/);
  assert.match(data.markdown, /Implement accessible keyboard controls/);
  const after = await (await req('GET', `/api/v1/projects/${id}/history`)).json();
  assert.deepEqual(after.data.history, before.data.history);
  for (const body of [{ ideas: [] }, { ideas: [null] }, { ideas, source: 'invalid' }, { ideas: Array(7).fill(ideas[0]), source: 'suggest' }]) {
    assert.equal((await req('POST', `/api/v1/projects/${id}/backlog`, body)).status, 400);
  }
});
