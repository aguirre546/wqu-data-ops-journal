import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseIsoDate,
  logPathForDate,
  renderTemplate,
  createDailyLog,
  todayIso,
} from '../scripts/new-log.mjs';

const CLI = fileURLToPath(new URL('../scripts/new-log.mjs', import.meta.url));
const TEMPLATE = `# Daily Journal — {{DATE}}\n\n**Weekday:** {{WEEKDAY}}\n`;
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'new-log-'));
}

describe('parseIsoDate', () => {
  it('accepts a real calendar date', () => {
    const parsed = parseIsoDate('2026-12-28');
    assert.equal(parsed.iso, '2026-12-28');
    assert.equal(parsed.year, 2026);
    assert.equal(parsed.month, 12);
    assert.equal(parsed.day, 28);
  });

  it('rejects malformed or impossible dates', () => {
    assert.throws(() => parseIsoDate('12-28-2026'), /YYYY-MM-DD/);
    assert.throws(() => parseIsoDate('2026-13-01'), /Invalid calendar date/);
    assert.throws(() => parseIsoDate('2026-02-30'), /Invalid calendar date/);
  });
});

describe('paths and templates', () => {
  it('builds logs/YYYY-MM/YYYY-MM-DD.md', () => {
    const path = logPathForDate('/repo', '2026-12-28');
    assert.equal(path, join('/repo', 'logs', '2026-12', '2026-12-28.md'));
  });

  it('renders date and weekday placeholders', () => {
    const rendered = renderTemplate(TEMPLATE, '2026-12-28');
    assert.match(rendered, /Daily Journal — 2026-12-28/);
    assert.match(rendered, /Weekday:\*\* Monday/);
  });

  it('formats today as YYYY-MM-DD', () => {
    assert.match(todayIso(new Date('2026-12-28T15:00:00')), /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('createDailyLog', () => {
  it('creates a new dated entry from the template', () => {
    const rootDir = tempRoot();
    const result = createDailyLog({
      rootDir,
      date: '2026-12-29',
      templateText: TEMPLATE,
    });

    assert.equal(result.created, true);
    assert.equal(result.path, join(rootDir, 'logs', '2026-12', '2026-12-29.md'));
    const body = readFileSync(result.path, 'utf8');
    assert.match(body, /2026-12-29/);
    assert.match(body, /Tuesday/);
  });

  it('does not overwrite an existing entry', () => {
    const rootDir = tempRoot();
    const first = createDailyLog({
      rootDir,
      date: '2026-12-30',
      templateText: TEMPLATE,
    });
    writeFileSync(first.path, 'ORIGINAL CONTENT\n');

    const second = createDailyLog({
      rootDir,
      date: '2026-12-30',
      templateText: TEMPLATE,
    });

    assert.equal(second.created, false);
    assert.equal(readFileSync(first.path, 'utf8'), 'ORIGINAL CONTENT\n');
  });

  it('creates nested month folders as needed', () => {
    const rootDir = tempRoot();
    mkdirSync(join(rootDir, 'logs'), { recursive: true });
    const result = createDailyLog({
      rootDir,
      date: '2027-01-02',
      templateText: TEMPLATE,
    });
    assert.equal(existsSync(result.path), true);
    assert.match(result.path, /logs\/2027-01\/2027-01-02\.md$/);
  });
});

describe('inaugural journal and CLI', () => {
  it('ships the Day 1 entry at logs/2026-12/2026-12-28.md', () => {
    const day1 = join(REPO_ROOT, 'logs', '2026-12', '2026-12-28.md');
    assert.equal(existsSync(day1), true);
    const body = readFileSync(day1, 'utf8');
    assert.match(body, /2026-12-28/);
    assert.match(body, /Day 1/i);
  });

  it('CLI refuses to overwrite the inaugural entry', () => {
    const result = spawnSync(process.execPath, [CLI, '--date', '2026-12-28'], {
      encoding: 'utf8',
      cwd: REPO_ROOT,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /already exists/);
  });

  it('CLI rejects an invalid date', () => {
    const result = spawnSync(process.execPath, [CLI, '--date', '2026-99-01'], {
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Invalid calendar date/);
  });
});
