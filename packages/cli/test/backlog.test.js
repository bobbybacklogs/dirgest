import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { saveBacklog } from '../lib/backlog.js';

test('backlog writes chosen full prompts to unique handoff files', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dirgest-handoff-'));
  const project = { name: 'Sample Game', directory };
  const entries = [{ suggestion: { title: 'Player Movement Polish', prompt: 'Build a movement system with proper keyboard controls and tests.', mode: 'game' } }];
  const options = { source: 'recommend', mode: 'balanced' };
  const first = await saveBacklog(project, entries, options);
  const second = await saveBacklog(project, entries, options);
  assert.notEqual(first, second);
  const text = await readFile(first, 'utf8');
  assert.match(text, /Sample Game — Agent Backlog/);
  assert.match(text, /Player Movement Polish/);
  assert.match(text, /keyboard controls and tests/);
  assert.match(text, /Category: game/);
});
