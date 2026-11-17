#!/usr/bin/env node

import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { inspectProject, getAskResponse, getSuggestions, getRecommendations, readFeatureFile, reviewFeatures, readHistory, writeHistory, clearHistory, selectedSuggestionEntries, askHistoryEntry, recommendHistoryEntry, excludeHistoryEntry, withoutExcludedSuggestions, isExcludeChoice, isValidSuggestionMode } from '@dirgest/sdk';
import { parseSelection, promptForSelection, promptToSaveAskChoice } from '../lib/selection.js';
import { browseSuggestions, renderAskResponse, renderError, renderFeatureReview, renderHeader, renderHistory, renderInspection, renderPrompts, renderRecommendHeader, renderRecommendations, renderSuggestions } from '../lib/ui.js';
import { maybeUpdate } from '../lib/update.js';
import { saveBacklog } from '../lib/backlog.js';

const [nodeMajor = 0, nodeMinor = 0] = process.versions.node.split('.').map(Number);
const canUseOpenTui = nodeMajor > 26 || (nodeMajor === 26 && nodeMinor >= 4);
const runsSuggestionCommand = process.argv.slice(2).some((argument) => argument === '-s' || argument === '--suggest' || argument === '--suggestions' || argument === '--recommend');

// OpenTUI's native renderer needs Node's experimental FFI flag. Re-exec only when it is supported.
if (canUseOpenTui && runsSuggestionCommand && !process.execArgv.includes('--experimental-ffi')) {
  const result = spawnSync(process.execPath, ['--experimental-ffi', ...process.execArgv, process.argv[1], ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}

const help = `dirgest - context-aware project feature suggestions

Usage:
  dirgest --backlog [1-20] [--suggest [mode] | --recommend [game]] [--select <1,3|all>] [--dir <directory>] [--mock]
  dirgest --inspect [--dir <directory>]
  dirgest --suggestions [--dir <directory>] [--crawl] [--mock]
  dirgest --suggest [growth|ux|technical|wild|ai|ai-wild|game] [--dir <directory>] [--crawl] [--mock]
  dirgest --recommend [game] [--count <5-20>] [--dir <directory>] [--mock]
  dirgest --ask <question> [--dir <directory>] [--crawl] [--mock]
  dirgest --review <file.md|file.txt> [--dir <directory>] [--mock]
  dirgest --history [--dir <directory>]
  dirgest --clear-history [--dir <directory>]

Options:
  -d, --dir <directory>  Directory to inspect (defaults to current directory)
      --select <1,3|all> Choose backlog items without a prompt
      --backlog [number] Generate and curate an agent handoff (default: 10 recommendations; suggestions: up to 6)
  --inspect          Scan a directory and report its tech stack and project signals
  -s, --suggest [mode]   Generate balanced suggestions, or target growth, ux, technical, wild, ai, ai-wild, or game ideas
      --suggestions      Generate balanced feature suggestions (legacy alias)
      --recommend        Crawl the repo and surface top ideas; use game for browser game ideas
      --count <number>   Number of recommendations to generate (5-20, default 10; use with --recommend)
  -a, --ask <question>    Evaluate a feature idea against the codebase; save the choice to history when asked
  -r, --review <file>     Review a .md or .txt feature list against the codebase (implies --crawl)
       --history          Show previously selected suggestions
       --clear-history    Clear suggestion history
       --crawl            Build a broader cross-directory project context
       --mock             Run deterministic offline suggestions
          --no-update        Skip the npm update check for this run
  -h, --help             Show this help message
`;

function parseArguments(argumentsList) {
      const options = { directory: process.cwd(), mock: false, crawl: false, noUpdate: false, inspect: false, suggest: false, recommend: false, backlog: false, backlogCount: undefined, backlogSelection: undefined, recommendCount: 10, countProvided: false, recommendFocus: undefined, suggestionMode: 'balanced', help: false, ask: false, askQuestion: '', review: false, reviewFile: '', history: false, clearHistory: false };
  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];
    if (argument === '-d' || argument === '--dir') {
      const directory = argumentsList[index + 1];
      if (!directory || directory.startsWith('-')) throw new Error(`${argument} requires a directory.`);
      options.directory = path.resolve(directory);
      index += 1;
    } else if (argument === '-s' || argument === '--suggest') {
      options.suggest = true;
      const mode = argumentsList[index + 1];
      if (mode && !mode.startsWith('-')) {
        if (!isValidSuggestionMode(mode) || mode === 'balanced') throw new Error(`Unknown suggestion mode: ${mode}. Choose growth, ux, technical, wild, ai, ai-wild, or game.`);
        options.suggestionMode = mode;
        index += 1;
      }
    } else if (argument === '--suggestions') {
      options.suggest = true;
    } else if (argument === '--recommend') {
      options.recommend = true;
      const focus = argumentsList[index + 1];
      if (focus && !focus.startsWith('-')) {
        if (focus !== 'game') throw new Error(`Unknown recommendation focus: ${focus}. Choose game.`);
        options.recommendFocus = focus;
        index += 1;
      }
    } else if (argument === '--backlog') {
      options.backlog = true;
      const count = argumentsList[index + 1];
      if (count && !count.startsWith('-')) {
        if (!/^(?:[1-9]|1[0-9]|20)$/.test(count)) throw new Error('--backlog requires a whole number from 1 to 20.');
        options.backlogCount = Number(count);
        index += 1;
      }
    } else if (argument === '--select') {
      const selection = argumentsList[index + 1];
      if (!selection || selection.startsWith('-')) throw new Error('--select requires item numbers or all.');
      options.backlogSelection = selection;
      index += 1;
    } else if (argument === '--count') {
      const count = argumentsList[index + 1];
      if (!count || count.startsWith('-')) throw new Error(`${argument} requires a number from 5 to 20.`);
      options.recommendCount = Number.parseInt(count, 10);
      options.countProvided = true;
      index += 1;
    } else if (argument === '--inspect') {
      options.inspect = true;
    } else if (argument === '-a' || argument === '--ask') {
      options.ask = true;
      const question = argumentsList[index + 1];
      if (!question || question.startsWith('-')) throw new Error(`${argument} requires a feature question.`);
      options.askQuestion = question;
      index += 1;
    } else if (argument === '-r' || argument === '--review') {
      options.review = true;
      const file = argumentsList[index + 1];
      if (!file || file.startsWith('-')) throw new Error(`${argument} requires a .md or .txt feature file.`);
      options.reviewFile = path.resolve(file);
      index += 1;
    } else if (argument === '--mock') {
      options.mock = true;
    } else if (argument === '--crawl') {
      options.crawl = true;
    } else if (argument === '--no-update') {
      options.noUpdate = true;
    } else if (argument === '--history') {
      options.history = true;
    } else if (argument === '--clear-history') {
      options.clearHistory = true;
    } else if (argument === '-h' || argument === '--help') {
      options.help = true;
    } else {
      throw new Error(`Unknown option: ${argument}`);
    }
  }
  return options;
}

async function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${renderError(error.message)}\n\n${help}`);
    process.exitCode = 2;
    return;
  }

  if (options.help) {
    process.stdout.write(help);
    return;
  }
  if (options.backlogSelection !== undefined && !options.backlog) {
    process.stderr.write(`${renderError('--select requires --backlog.')}\n`);
    process.exitCode = 2;
    return;
  }
  if (options.backlog && (options.history || options.clearHistory)) {
    process.stderr.write(`${renderError('--backlog cannot be combined with history commands.')}\n`);
    process.exitCode = 2;
    return;
  }
  if (options.clearHistory) {
    await clearHistory(options.directory);
    process.stdout.write(`${renderHeader({ name: 'dirgest', directory: options.directory })}\n\nHistory cleared.\n`);
    return;
  }
  if (options.history) {
    const history = await readHistory(options.directory);
    process.stdout.write(`${renderHeader({ name: 'dirgest', directory: options.directory })}\n${renderHistory(history)}\n`);
    return;
  }
  if (options.backlog && (options.inspect || options.ask || options.review || options.history || options.clearHistory || (options.suggest && options.recommend))) {
    process.stderr.write(`${renderError('--backlog can be combined with either --suggest or --recommend.')}\n`);
    process.exitCode = 2;
    return;
  }
  if (options.backlog && options.countProvided) {
    process.stderr.write(`${renderError('Use --backlog NUMBER to set the batch size, rather than --count.')}\n`);
    process.exitCode = 2;
    return;
  }
  if (options.backlog && options.suggest && options.backlogCount > 6) {
    process.stderr.write(`${renderError('Suggestion backlogs support at most 6 ideas. Use --recommend for larger batches.')}\n`);
    process.exitCode = 2;
    return;
  }
  if (!options.inspect && !options.backlog && !options.suggest && !options.recommend && !options.ask && !options.review) {
    process.stderr.write(`${renderError('Choose --inspect, --suggestions, --suggest, --recommend, --ask, --review, --history, or --clear-history.')}\n\n${help}`);
    process.exitCode = 2;
    return;
  }

  if (!options.noUpdate) {
    try {
      const updateResult = await maybeUpdate();
      if (updateResult?.restarted) {
        process.exitCode = updateResult.status;
        return;
      }
      if (updateResult && !updateResult.restarted) {
        process.stderr.write('dirgest: automatic update failed; continuing with the installed version.\n');
      }
    } catch {
      // Update checks must never prevent the requested command from running.
    }
  }

  try {
    // A feature review needs the widest possible view of the codebase to judge fit.
    const featureFile = options.review ? await readFeatureFile(options.reviewFile) : null;
    const project = await inspectProject(options.directory, { crawl: options.inspect || options.crawl || options.review || options.recommend || (options.backlog && !options.suggest) });
    if (options.backlog && !process.stdout.isTTY) {
      // Standard output is reserved for the finished handoff when redirected.
    } else if (options.inspect) {
      process.stdout.write(`${renderInspection(project)}\n`);
    } else if (options.recommend) {
      process.stdout.write(`${renderRecommendHeader(project, options.recommendCount, options.recommendFocus)}\n`);
    } else {
      process.stdout.write(`${renderHeader(project)}\n`);
    }
    if (options.backlog) {
      const source = options.suggest ? 'suggest' : 'recommend';
      const count = options.backlogCount ?? (source === 'suggest' ? 6 : 10);
      const ideas = (source === 'suggest'
        ? await getSuggestions(project, { mock: options.mock, mode: options.suggestionMode })
        : await getRecommendations(project, { mock: options.mock, count: Math.max(5, count), focus: options.recommendFocus })).slice(0, count);
      const piped = !process.stdout.isTTY;
      const ui = piped ? process.stderr : process.stdout;
      if (!ideas.length) { process.stderr.write('No ideas available for this backlog.\n'); process.exitCode = 1; return; }
      if (ideas.length < count) process.stderr.write(`Generated ${ideas.length} of ${count} requested ideas.\n`);
      let choice;
      if (options.backlogSelection !== undefined) {
        const raw = options.backlogSelection.toLowerCase() === 'all' ? 'a' : options.backlogSelection;
        choice = parseSelection(raw, ideas.length);
        if (choice === null || choice === 'quit' || isExcludeChoice(choice)) throw new Error(`Invalid --select value; choose 1-${ideas.length}, comma-separated numbers, or all.`);
      } else if (process.stdin.isTTY && (process.stdout.isTTY || process.stderr.isTTY)) {
        ui.write(`\nReview these proposed tasks:\n${renderPrompts(ideas)}\n\nChoose which to keep (for example 1,3 or a for all; q cancels).\n`);
        choice = await promptForSelection(process.stdin, ui, { interactive: true, count: ideas.length });
      } else {
        choice = 'all';
        process.stderr.write('No interactive terminal; keeping all generated ideas. Use --select to choose specific items.\n');
      }
      if (choice === 'quit' || isExcludeChoice(choice)) return;
      const entries = selectedSuggestionEntries(choice, ideas);
      if (!entries.length) return;
      const file = await saveBacklog(project, entries, { source, mode: options.suggestionMode });
      if (piped) process.stdout.write(await readFile(file, 'utf8'));
      ui.write(`Saved ${entries.length} task${entries.length === 1 ? '' : 's'} to ${file}\n`);
      return;
    } else if (options.inspect) {
      return;
    } else if (options.review) {
      const review = await reviewFeatures(project, featureFile.features, { mock: options.mock, source: featureFile.name });
      process.stdout.write(`${renderFeatureReview(review)}\n`);
    } else if (options.ask) {
      const response = await getAskResponse(project, options.askQuestion, { mock: options.mock });
      process.stdout.write(`${renderAskResponse(response, options.askQuestion)}\n`);
      const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
      if (await promptToSaveAskChoice(process.stdin, process.stdout, { interactive, fit: response.fit })) {
        await writeHistory(project.directory, askHistoryEntry(options.askQuestion, response));
        process.stdout.write('Saved to history. Later suggestions and ask checks will remember this choice.\n');
      }
    } else if (options.recommend) {
      const recommendations = await getRecommendations(project, { mock: options.mock, count: options.recommendCount, focus: options.recommendFocus });
      if (recommendations.length === 0) {
        process.stdout.write('\nEvery recommendation in this batch is already excluded. Use --history to review them.\n');
        return;
      }
      process.stdout.write(`${renderRecommendations(recommendations)}\n`);
      let choice;
      if (process.stdin.isTTY && process.stdout.isTTY) {
        try {
          choice = await browseSuggestions(recommendations, project);
        } catch (error) {
          const message = error.message?.includes('native FFI is not available')
            ? `OpenTUI requires Node 26.4+; current runtime is ${process.version}. Using the basic terminal picker instead.`
            : 'OpenTUI could not start; using the basic terminal picker instead.';
          process.stderr.write(`${renderError(message)}\n`);
          choice = await promptForSelection(process.stdin, process.stdout, { interactive: true, count: recommendations.length });
        }
      } else {
        choice = await promptForSelection(process.stdin, process.stdout, { interactive: false, count: recommendations.length });
      }
      if (choice === 'quit') return;
      const selected = selectedSuggestionEntries(choice, recommendations);
      if (selected.length > 0) {
        process.stdout.write(`\n${renderPrompts(selected.map(({ suggestion }) => suggestion), selected.map(({ index }) => index))}\n`);
        for (const { suggestion } of selected) {
          await writeHistory(project.directory, recommendHistoryEntry(suggestion));
        }
        process.stdout.write(`Saved ${selected.length} recommendation${selected.length === 1 ? '' : 's'} to history.\n`);
      }
    } else {
      const suggestions = withoutExcludedSuggestions(
        await getSuggestions(project, { mock: options.mock, mode: options.suggestionMode }),
        await readHistory(project.directory),
      );
      if (suggestions.length === 0) {
        process.stdout.write('\nEvery idea in this batch is already excluded. Use --history to review them.\n');
        return;
      }
      let remaining = suggestions;
      let excludedCount = 0;
      const persistExclusions = async (entries) => {
        for (const { suggestion } of entries) {
          await writeHistory(project.directory, excludeHistoryEntry(options.suggestionMode, suggestion.title));
        }
        excludedCount += entries.length;
      };
      while (remaining.length > 0) {
        process.stdout.write(`${renderSuggestions(remaining)}\n`);
        let choice;
        if (process.stdin.isTTY && process.stdout.isTTY) {
          try {
            choice = await browseSuggestions(remaining, project, {
              onExclude: async (items) => {
                await persistExclusions(items.map((suggestion) => ({ suggestion })));
              },
            });
            remaining = withoutExcludedSuggestions(remaining, await readHistory(project.directory));
            if (choice === 'quit') {
              if (excludedCount > 0) process.stdout.write(`\nExcluded ${excludedCount} idea${excludedCount === 1 ? '' : 's'} from later suggestions.\n`);
              break;
            }
            if (isExcludeChoice(choice)) {
              await persistExclusions(selectedSuggestionEntries(choice, remaining));
              remaining = withoutExcludedSuggestions(remaining, await readHistory(project.directory));
              if (remaining.length === 0) {
                process.stdout.write('\nExcluded the remaining ideas from later suggestions.\n');
                break;
              }
              continue;
            }
          } catch (error) {
            const message = error.message?.includes('native FFI is not available')
              ? `OpenTUI requires Node 26.4+; current runtime is ${process.version}. Using the basic terminal picker instead.`
              : 'OpenTUI could not start; using the basic terminal picker instead.';
            process.stderr.write(`${renderError(message)}\n`);
            choice = await promptForSelection(process.stdin, process.stdout, { interactive: true, count: remaining.length });
          }
        } else {
          choice = await promptForSelection(process.stdin, process.stdout, { interactive: false, count: remaining.length });
        }
        if (choice === 'quit') {
          if (excludedCount > 0) process.stdout.write(`\nExcluded ${excludedCount} idea${excludedCount === 1 ? '' : 's'} from later suggestions.\n`);
          break;
        }
        if (isExcludeChoice(choice)) {
          const excluded = selectedSuggestionEntries(choice, remaining);
          await persistExclusions(excluded);
          remaining = withoutExcludedSuggestions(remaining, await readHistory(project.directory));
          if (excluded.length === 1) process.stdout.write(`Excluded "${excluded[0].suggestion.title}" from later suggestions.\n`);
          else process.stdout.write(`Excluded ${excluded.length} ideas from later suggestions.\n`);
          if (remaining.length === 0) break;
          continue;
        }
        const selected = selectedSuggestionEntries(choice, remaining);
        if (selected.length > 0) {
          process.stdout.write(`\n${renderPrompts(selected.map(({ suggestion }) => suggestion), selected.map(({ index }) => index))}\n`);
          for (const { suggestion } of selected) {
            await writeHistory(project.directory, { mode: options.suggestionMode, title: suggestion.title, prompt: suggestion.prompt });
          }
        }
        break;
      }
    }
  } catch (error) {
    process.stderr.write(`${renderError(error.message)}\n`);
    process.exitCode = 1;
  }
}

main();
