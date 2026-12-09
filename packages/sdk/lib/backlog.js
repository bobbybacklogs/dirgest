export function formatBacklog(project, entries, { source, mode, generatedAt = new Date() }) {
  const items = entries.map(({ suggestion }, index) => `## ${index + 1}. ${suggestion.title}\n\n- Status: To do\n- Category: ${suggestion.mode || mode}\n\n${suggestion.prompt.trim()}\n`).join('\n');
  return `# ${project.name} — Agent Backlog\n\n- Project: ${project.name}\n- Project directory: ${project.directory}\n- Source: ${source}\n- Generated: ${generatedAt.toISOString()}\n\nEach item below is a separate proposed task. Inspect the repository and its instructions before implementing; validate changes using the project's relevant checks.\n\n${items}`;
}

