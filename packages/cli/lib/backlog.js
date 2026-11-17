import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function formatBacklog(project, entries, { source, mode, generatedAt = new Date() }) {
  const items = entries.map(({ suggestion }, index) => `## ${index + 1}. ${suggestion.title}\n\n- Status: To do\n- Category: ${suggestion.mode || mode}\n\n${suggestion.prompt.trim()}\n`).join('\n');
  return `# ${project.name} — Agent Backlog\n\n- Project: ${project.name}\n- Project directory: ${project.directory}\n- Source: ${source}\n- Generated: ${generatedAt.toISOString()}\n\nEach item below is a separate proposed task. Inspect the repository and its instructions before implementing; validate changes using the project's relevant checks.\n\n${items}`;
}

export async function saveBacklog(project, entries, options) {
  const directory = path.join(project.directory, '.dirgest', 'backlogs');
  await mkdir(directory, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (let suffix = 0; suffix < 1000; suffix += 1) {
    const file = path.join(directory, `backlog-${stamp}${suffix ? `-${suffix}` : ''}.md`);
    try {
      await writeFile(file, formatBacklog(project, entries, options), { flag: 'wx' });
      return file;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  throw new Error('Could not create a unique backlog file.');
}
