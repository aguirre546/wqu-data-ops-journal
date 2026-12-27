import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseCsv,
  profileCsvText,
  profileCsvFile,
  formatProfile,
  isMissing,
  parseNumber,
} from '../scripts/csv-profiler.mjs';

const SAMPLE = fileURLToPath(new URL('../sample-data/sample-ops.csv', import.meta.url));
const CLI = fileURLToPath(new URL('../scripts/csv-profiler.mjs', import.meta.url));

describe('parseCsv', () => {
  it('parses a simple header and rows', () => {
    const { headers, records } = parseCsv('a,b\n1,2\n3,4\n');
    assert.deepEqual(headers, ['a', 'b']);
    assert.equal(records.length, 2);
    assert.deepEqual(records[0], { a: '1', b: '2' });
  });

  it('handles quoted commas and escaped quotes', () => {
    const { records } = parseCsv('name,note\n"Chen, Mira","said ""hello"""\n');
    assert.equal(records[0].name, 'Chen, Mira');
    assert.equal(records[0].note, 'said "hello"');
  });

  it('handles CRLF line endings and a BOM', () => {
    const { headers, records } = parseCsv('\uFEFFid,val\r\n1,ok\r\n');
    assert.deepEqual(headers, ['id', 'val']);
    assert.equal(records[0].val, 'ok');
  });

  it('fills missing trailing cells with empty strings', () => {
    const { records } = parseCsv('a,b,c\n1,2\n');
    assert.equal(records[0].c, '');
  });

  it('throws on unterminated quotes', () => {
    assert.throws(() => parseCsv('a,b\n"oops,2\n'), /Unterminated quoted field/);
  });
});

describe('missing values and numbers', () => {
  it('treats common null tokens as missing', () => {
    for (const token of ['', '  ', 'NA', 'n/a', 'null', 'None', 'NaN', '-']) {
      assert.equal(isMissing(token), true, token);
    }
    assert.equal(isMissing('0'), false);
    assert.equal(isMissing('closed'), false);
  });

  it('parses numeric strings and rejects mixed text', () => {
    assert.equal(parseNumber('12.5'), 12.5);
    assert.equal(parseNumber('-3'), -3);
    assert.equal(parseNumber('1e2'), 100);
    assert.equal(parseNumber('12abc'), null);
    assert.equal(parseNumber(''), null);
  });
});

describe('profileCsvText', () => {
  it('computes row/column counts, missing %, distinct, and numeric stats', () => {
    const csv = [
      'id,team,hours,note',
      '1,support,2.0,ok',
      '2,support,,',
      '3,billing,4.0,ok',
      '4,billing,6.0,NA',
    ].join('\n');

    const profile = profileCsvText(csv);
    assert.equal(profile.rowCount, 4);
    assert.equal(profile.columnCount, 4);

    const hours = profile.columns.find((c) => c.name === 'hours');
    assert.equal(hours.inferredType, 'numeric');
    assert.equal(hours.missingCount, 1);
    assert.equal(hours.missingPct, 25);
    assert.equal(hours.distinctCount, 3);
    assert.equal(hours.min, 2);
    assert.equal(hours.max, 6);
    assert.equal(hours.mean, 4);

    const team = profile.columns.find((c) => c.name === 'team');
    assert.equal(team.inferredType, 'text');
    assert.equal(team.distinctCount, 2);
    assert.equal(team.min, undefined);

    const note = profile.columns.find((c) => c.name === 'note');
    assert.equal(note.missingCount, 2);
    assert.equal(note.missingPct, 50);
  });

  it('returns empty numeric stats when a column has no present values', () => {
    const profile = profileCsvText('a,b\n,\n,\n');
    assert.equal(profile.columns[0].inferredType, 'empty');
    assert.equal(profile.columns[0].missingPct, 100);
  });
});

describe('sample-data/sample-ops.csv', () => {
  it('profiles the bundled operations dataset', () => {
    const profile = profileCsvFile(SAMPLE);
    assert.equal(profile.rowCount, 20);
    assert.equal(profile.columnCount, 11);

    const closed = profile.columns.find((c) => c.name === 'closed_at');
    assert.equal(closed.missingCount, 4);
    assert.equal(closed.missingPct, 20);

    const cycle = profile.columns.find((c) => c.name === 'cycle_time_hours');
    assert.equal(cycle.inferredType, 'numeric');
    assert.equal(cycle.missingCount, 4);
    assert.ok(cycle.min > 0);
    assert.ok(cycle.max > cycle.min);
    assert.ok(cycle.mean > cycle.min && cycle.mean < cycle.max);

    const defects = profile.columns.find((c) => c.name === 'defects');
    assert.equal(defects.min, 0);
    assert.equal(defects.max, 3);

    const ticket = profile.columns.find((c) => c.name === 'ticket_id');
    assert.equal(ticket.distinctCount, 20);
  });
});

describe('formatProfile and CLI', () => {
  it('renders a readable table including numeric columns', () => {
    const text = formatProfile(profileCsvFile(SAMPLE));
    assert.match(text, /Rows: 20/);
    assert.match(text, /Columns: 11/);
    assert.match(text, /cycle_time_hours/);
    assert.match(text, /missing%/);
  });

  it('prints a profile for the sample file', () => {
    const result = spawnSync(process.execPath, [CLI, SAMPLE], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Rows: 20/);
    assert.match(result.stdout, /sla_hours/);
  });

  it('emits JSON with --json', () => {
    const result = spawnSync(process.execPath, [CLI, SAMPLE, '--json'], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.rowCount, 20);
    assert.equal(parsed.columnCount, 11);
  });

  it('exits non-zero when the file is missing', () => {
    const result = spawnSync(process.execPath, [CLI, 'does-not-exist.csv'], {
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /csv-profiler:/);
  });

  it('profiles a temp CSV written by the test', () => {
    const dir = mkdtempSync(join(tmpdir(), 'csv-profiler-'));
    const file = join(dir, 'tiny.csv');
    writeFileSync(file, 'x,y\n1,2\n3,\n');
    const profile = profileCsvFile(file);
    assert.equal(profile.rowCount, 2);
    const y = profile.columns.find((c) => c.name === 'y');
    assert.equal(y.missingPct, 50);
    assert.equal(readFileSync(file, 'utf8').includes('x,y'), true);
  });
});
