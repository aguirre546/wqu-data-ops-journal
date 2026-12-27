#!/usr/bin/env node
/**
 * Create a dated daily journal entry without overwriting existing files.
 *
 * Usage:
 *   node scripts/new-log.mjs
 *   node scripts/new-log.mjs --date 2026-12-29
 *   node scripts/new-log.mjs 2026-12-29
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');
export const DEFAULT_TEMPLATE = join(DEFAULT_ROOT, 'templates', 'daily-log.md');

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function isDirectRun(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return metaUrl === pathToFileURL(realpathSync(argv1)).href;
  } catch {
    return metaUrl === pathToFileURL(resolve(argv1)).href;
  }
}

export function parseIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Date must be YYYY-MM-DD, received: ${value}`);
  }
  const [year, month, day] = value.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  return { year, month, day, iso: value, utc };
}

export function todayIso(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function logPathForDate(rootDir, isoDate) {
  const { year, month } = parseIsoDate(isoDate);
  const monthFolder = `${year}-${String(month).padStart(2, '0')}`;
  return join(rootDir, 'logs', monthFolder, `${isoDate}.md`);
}

export function renderTemplate(template, isoDate) {
  const { utc } = parseIsoDate(isoDate);
  return template
    .replaceAll('{{DATE}}', isoDate)
    .replaceAll('{{WEEKDAY}}', WEEKDAYS[utc.getUTCDay()]);
}

export function loadTemplate(templatePath = DEFAULT_TEMPLATE) {
  return readFileSync(templatePath, 'utf8');
}

/**
 * Create a journal entry if it does not already exist.
 *
 * @returns {{ created: boolean, path: string, date: string }}
 */
export function createDailyLog({
  rootDir = DEFAULT_ROOT,
  date = todayIso(),
  templatePath = DEFAULT_TEMPLATE,
  templateText,
} = {}) {
  const isoDate = parseIsoDate(date).iso;
  const targetPath = logPathForDate(rootDir, isoDate);

  if (existsSync(targetPath)) {
    return { created: false, path: targetPath, date: isoDate };
  }

  const template = templateText ?? loadTemplate(templatePath);
  const contents = renderTemplate(template, isoDate);
  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, contents.endsWith('\n') ? contents : `${contents}\n`, {
    encoding: 'utf8',
    flag: 'wx',
  });

  return { created: true, path: targetPath, date: isoDate };
}

function parseArgs(argv) {
  const flags = { help: false };
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg === '--date') {
      const value = argv[i + 1];
      if (!value) throw new Error('Missing value for --date');
      flags.date = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('--')) {
      throw new Error(`Unknown flag: ${arg}`);
    }
    positional.push(arg);
  }

  return {
    help: flags.help,
    date: flags.date ?? positional[0],
  };
}

function printUsage() {
  console.error(
    [
      'Usage:',
      '  node scripts/new-log.mjs [--date YYYY-MM-DD]',
      '  node scripts/new-log.mjs YYYY-MM-DD',
    ].join('\n'),
  );
}

function main(argv = process.argv.slice(2)) {
  try {
    const parsed = parseArgs(argv);
    if (parsed.help) {
      printUsage();
      return;
    }

    const result = createDailyLog({
      date: parsed.date ?? todayIso(),
    });

    if (!result.created) {
      console.error(`Journal entry already exists: ${result.path}`);
      process.exitCode = 1;
      return;
    }

    console.log(`Created journal entry: ${result.path}`);
  } catch (error) {
    console.error(`new-log: ${error.message}`);
    process.exitCode = 1;
  }
}

if (isDirectRun(import.meta.url)) {
  main();
}
