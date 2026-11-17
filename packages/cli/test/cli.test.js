import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { isNewerVersion, maybeUpdate, buildNpmInstallSpawn } from '../lib/update.js';

const packageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('update checks compare stable semantic versions', () => {
  assert.equal(isNewerVersion('0.2.5', '0.2.6'), true);
  assert.equal(isNewerVersion('0.2.5', '0.2.5'), false);
  assert.equal(isNewerVersion('0.2.5', '0.2.4'), false);
  assert.equal(isNewerVersion('0.2.5', 'latest'), false);
});

test('Windows npm install spawn uses shell so .cmd shims work', () => {
  const windows = buildNpmInstallSpawn('0.2.11', { platform: 'win32' });
  assert.deepEqual(windows, { command: 'npm', args: ['install', '--global', '@dirgest/cli@0.2.11'], options: { stdio: 'inherit', shell: true } });
  const unix = buildNpmInstallSpawn('0.2.11', { platform: 'linux' });
  assert.deepEqual(unix, { command: 'npm', args: ['install', '--global', '@dirgest/cli@0.2.11'], options: { stdio: 'inherit' } });
});

test('update check prompts and restarts only when npm has a newer version', async () => {
  const input = { isTTY: true };
  const output = { isTTY: true };
  let prompted = false;
  let updatedVersion = '';
  const result = await maybeUpdate({
    input,
    output,
    env: {},
    fetchImpl: async () => ({ ok: true, json: async () => ({ 'dist-tags': { latest: '9.9.9' } }) }),
    prompt: async (_input, _output, version) => { prompted = true; return version === '9.9.9'; },
    update: (version) => { updatedVersion = version; return { restarted: true, status: 0 }; },
  });

  assert.equal(prompted, true);
  assert.equal(updatedVersion, '9.9.9');
  assert.deepEqual(result, { restarted: true, status: 0 });
});

test('update check is skipped for non-interactive terminals', async () => {
  let fetched = false;
  const result = await maybeUpdate({
    input: { isTTY: false },
    output: { isTTY: false },
    fetchImpl: async () => { fetched = true; return { ok: true, json: async () => ({}) }; },
  });

  assert.equal(result, null);
  assert.equal(fetched, false);
});

test('--recommend --mock crawls and lists cross-category recommendations', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-cli-recommend-'));
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name: 'recommend-test' }));
  await writeFile(path.join(directory, 'index.js'), 'export const ready = true;');
  const result = spawnSync(process.execPath, ['bin/dirgest.js', '--recommend', '--mock', '--dir', directory], {
    cwd: packageDirectory,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Top 10 recommendations from a broad directory crawl/);
  assert.match(result.stdout, /\(ai\)/);
  assert.match(result.stdout, /Run in an interactive terminal to choose/);
});

test('--suggest --mock omits titles stored as exclusions in project history', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-cli-exclude-'));
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name: 'exclude-test' }));
  await writeFile(path.join(directory, 'index.js'), 'export const ready = true;');
  const historyDir = path.join(directory, '.dirgest');
  await mkdir(historyDir);
  await writeFile(path.join(historyDir, 'history.json'), JSON.stringify([{ timestamp: Date.now(), mode: 'balanced', title: 'Project Health Summary', verdict: 'excluded' }]));
  const result = spawnSync(process.execPath, ['bin/dirgest.js', '--suggest', '--mock', '--dir', directory], {
    cwd: packageDirectory,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /Project Health Summary/);
  assert.match(result.stdout, /Guided First Run/);
});

test('--crawl builds broad context before generating offline suggestions', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-cli-'));
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name: 'crawl-test' }));
  await writeFile(path.join(directory, 'index.js'), 'export const ready = true;');
  const result = spawnSync(process.execPath, ['bin/dirgest.js', '--suggest', '--crawl', '--mock', '--dir', directory], {
    cwd: packageDirectory,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Feature suggestions based on a broad directory crawl/);
  assert.match(result.stdout, /Project Health Summary/);
});

test('--inspect reports tech stack and common project signals', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-cli-inspect-'));
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({
    name: 'inspect-test',
    description: 'A sample API',
    scripts: { test: 'vitest', build: 'tsc' },
    dependencies: { express: '^4', zod: '^3' },
    devDependencies: { typescript: '^5', vitest: '^1' },
  }));
  await writeFile(path.join(directory, 'tsconfig.json'), '{}');
  await writeFile(path.join(directory, 'server.ts'), 'export const app = {};');
  await writeFile(path.join(directory, 'server.test.ts'), 'test("works", () => {});');

  const result = spawnSync(process.execPath, ['bin/dirgest.js', '--inspect', '--dir', directory], {
    cwd: packageDirectory,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Tech stack/);
  assert.match(result.stdout, /TypeScript/);
  assert.match(result.stdout, /Node\.js API/);
  assert.match(result.stdout, /Entry points: server\.ts/);
  assert.match(result.stdout, /Config files: package\.json, tsconfig\.json/);
  assert.match(result.stdout, /Tests: 1 test file found/);
  assert.match(result.stdout, /Scripts: test, build/);
  assert.match(result.stdout, /Runtime: express, zod/);
});

test('--review ingests a markdown feature list and reports fits and misfits', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-cli-review-'));
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name: 'review-test' }));
  await writeFile(path.join(directory, 'index.js'), 'export const ready = true;');
  const featureFile = path.join(directory, 'features.md');
  await writeFile(featureFile, '# Roadmap\n- Add dark mode toggle\n- A vague aspiration about the future\n');
  const result = spawnSync(process.execPath, ['bin/dirgest.js', '--review', featureFile, '--mock', '--dir', directory], {
    cwd: packageDirectory,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Feature suggestions based on a broad directory crawl/);
  assert.match(result.stdout, /features\.md/);
  assert.match(result.stdout, /2 reviewed {2}1 good fit {2}1 not a fit/);
  assert.match(result.stdout, /Not a fit \(1\)/);
  assert.match(result.stdout, /Good fits \(1\)/);
});

test('--ask prints a verdict and does not write history without confirmation', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-cli-ask-'));
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name: 'ask-test' }));
  await writeFile(path.join(directory, 'index.js'), 'export const ready = true;');
  const result = spawnSync(process.execPath, ['bin/dirgest.js', '--ask', 'add dark mode toggle', '--mock', '--dir', directory], {
    cwd: packageDirectory,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Good fit/);
  assert.match(result.stdout, /save this choice to history/);
  const history = spawnSync(process.execPath, ['bin/dirgest.js', '--history', '--dir', directory], {
    cwd: packageDirectory,
    encoding: 'utf8',
  });
  assert.match(history.stdout, /No suggestion history yet/);
});

test('--review rejects unsupported feature file types', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-cli-review-bad-'));
  const featureFile = path.join(directory, 'features.json');
  await writeFile(featureFile, '[]');
  const result = spawnSync(process.execPath, ['bin/dirgest.js', '--review', featureFile, '--mock', '--dir', directory], {
    cwd: packageDirectory,
    encoding: 'utf8',
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /must be \.txt or \.md/);
});

test('backlog validates batch size and supports suggestion mode', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-cli-backlog-'));
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name: 'backlog-test' }));
  const run = (...args) => spawnSync(process.execPath, ['bin/dirgest.js', ...args, '--mock', '--no-update', '--dir', directory], { cwd: packageDirectory, encoding: 'utf8' });
  const result = run('--backlog', '2', '--suggest', 'game');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Responsive Player Controls/);
  assert.match(result.stdout, /Gameplay Feedback Effects/);
  assert.doesNotMatch(result.stdout, /Level Challenge Variations/);
  assert.match(result.stderr, /keeping all generated ideas/);
  assert.equal(run('--backlog', '7', '--suggest').status, 2);
  assert.equal(run('--backlog', '21').status, 2);
  assert.equal(run('--backlog', '2x').status, 2);
});


test('backlog writes only selected markdown to piped stdout and saves the same handoff', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-pipe-'));
  await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name: 'pipe-test' }));
  const run = (...args) => spawnSync(process.execPath, ['bin/dirgest.js', '--backlog', '3', '--suggest', 'game', '--mock', '--no-update', '--dir', directory, ...args], { cwd: packageDirectory, encoding: 'utf8' });
  const result = run('--select', '1,3');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^# pipe-test — Agent Backlog/);
  assert.match(result.stdout, /Responsive Player Controls/);
  assert.match(result.stdout, /Level Challenge Variations/);
  assert.doesNotMatch(result.stdout, /Gameplay Feedback Effects|Saved |\x1b/);
  const saved = result.stderr.match(/to (.+\.md)/)?.[1];
  assert.ok(saved);
  assert.equal(await (await import('node:fs/promises')).readFile(saved, 'utf8'), result.stdout);
  assert.notEqual(run('--select', '4').status, 0);
});
