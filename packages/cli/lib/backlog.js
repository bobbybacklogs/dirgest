import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export { formatBacklog } from '@dirgest/sdk';
import { formatBacklog } from '@dirgest/sdk';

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
