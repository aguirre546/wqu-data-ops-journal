#!/usr/bin/env node
/**
 * Zero-dependency CSV profiler.
 *
 * Usage:
 *   node scripts/csv-profiler.mjs <path-to-csv>
 *   node scripts/csv-profiler.mjs <path-to-csv> --json
 */

import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MISSING_TOKENS = new Set(['', 'na', 'n/a', 'null', 'none', 'nan', '-']);

export function isDirectRun(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return metaUrl === pathToFileURL(realpathSync(argv1)).href;
  } catch {
    return metaUrl === pathToFileURL(resolve(argv1)).href;
  }
}

export function isMissing(value) {
  if (value == null) return true;
  return MISSING_TOKENS.has(String(value).trim().toLowerCase());
}

export function parseNumber(value) {
  if (isMissing(value)) return null;
  const trimmed = String(value).trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return null;
  }
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * RFC 4180-style CSV parser. Handles quoted fields, escaped quotes, and CRLF.
 */
export function parseCsv(text) {
  if (typeof text !== 'string') {
    throw new TypeError('CSV input must be a string');
  }

  const input = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  const pushField = () => {
    row.push(field);
    field = '';
  };

  const pushRow = () => {
    // Ignore a trailing empty line produced by a final newline.
    if (row.length === 1 && row[0] === '' && rows.length > 0) {
      row = [];
      return;
    }
    rows.push(row);
    row = [];
  };

  while (i < input.length) {
    const char = input[i];

    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }

    if (char === ',') {
      pushField();
      i += 1;
      continue;
    }

    if (char === '\n') {
      pushField();
      pushRow();
      i += 1;
      continue;
    }

    if (char === '\r') {
      pushField();
      pushRow();
      i += input[i + 1] === '\n' ? 2 : 1;
      continue;
    }

    field += char;
    i += 1;
  }

  if (inQuotes) {
    throw new Error('Unterminated quoted field in CSV');
  }

  if (field.length > 0 || row.length > 0) {
    pushField();
    pushRow();
  }

  if (rows.length === 0) {
    return { headers: [], records: [] };
  }

  const headers = rows[0].map((h, idx) => {
    const name = String(h).trim();
    return name === '' ? `column_${idx + 1}` : name;
  });

  const records = rows.slice(1).map((cells) => {
    const record = {};
    for (let c = 0; c < headers.length; c += 1) {
      record[headers[c]] = cells[c] ?? '';
    }
    return record;
  });

  return { headers, records };
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function profileRecords(headers, records) {
  const rowCount = records.length;
  const columns = headers.map((name) => {
    const values = records.map((record) => record[name] ?? '');
    const missingCount = values.filter(isMissing).length;
    const present = values.filter((value) => !isMissing(value));
    const distinct = new Set(present.map((value) => String(value).trim())).size;
    const numbers = present.map(parseNumber);
    const numericValues = numbers.filter((n) => n !== null);
    const isNumeric = present.length > 0 && numericValues.length === present.length;

    const stats = {
      name,
      missingCount,
      missingPct: rowCount === 0 ? 0 : round((missingCount / rowCount) * 100, 2),
      distinctCount: distinct,
      inferredType: isNumeric ? 'numeric' : present.length === 0 ? 'empty' : 'text',
    };

    if (isNumeric) {
      const min = Math.min(...numericValues);
      const max = Math.max(...numericValues);
      const mean = numericValues.reduce((sum, n) => sum + n, 0) / numericValues.length;
      stats.min = min;
      stats.max = max;
      stats.mean = round(mean, 4);
    }

    return stats;
  });

  return {
    rowCount,
    columnCount: headers.length,
    columns,
  };
}

export function profileCsvText(text) {
  const { headers, records } = parseCsv(text);
  return profileRecords(headers, records);
}

export function profileCsvFile(filePath) {
  const absolute = resolve(filePath);
  const text = readFileSync(absolute, 'utf8');
  return {
    filePath: absolute,
    ...profileCsvText(text),
  };
}

function pad(value, width) {
  const text = String(value);
  return text.length >= width ? text : text + ' '.repeat(width - text.length);
}

export function formatProfile(profile) {
  const lines = [];
  if (profile.filePath) {
    lines.push(`CSV Profile: ${profile.filePath}`);
  } else {
    lines.push('CSV Profile');
  }
  lines.push(`Rows: ${profile.rowCount}`);
  lines.push(`Columns: ${profile.columnCount}`);
  lines.push('');

  const headers = ['column', 'type', 'missing%', 'distinct', 'min', 'max', 'mean'];
  const table = profile.columns.map((col) => [
    col.name,
    col.inferredType,
    col.missingPct.toFixed(2),
    String(col.distinctCount),
    col.min === undefined ? '' : String(col.min),
    col.max === undefined ? '' : String(col.max),
    col.mean === undefined ? '' : String(col.mean),
  ]);

  const widths = headers.map((header, idx) =>
    Math.max(header.length, ...table.map((row) => row[idx].length), 0),
  );

  const render = (cells) => cells.map((cell, idx) => pad(cell, widths[idx])).join('  ');
  lines.push(render(headers));
  lines.push(widths.map((width) => '-'.repeat(width)).join('  '));
  for (const row of table) {
    lines.push(render(row));
  }

  return lines.join('\n');
}

function printUsage() {
  console.error('Usage: node scripts/csv-profiler.mjs <path-to-csv> [--json]');
}

function main(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  const filePath = argv.find((arg) => arg !== '--json');

  if (!filePath || filePath === '--help' || filePath === '-h') {
    printUsage();
    process.exitCode = filePath ? 0 : 1;
    return;
  }

  try {
    const profile = profileCsvFile(filePath);
    if (json) {
      console.log(JSON.stringify(profile, null, 2));
    } else {
      console.log(formatProfile(profile));
    }
  } catch (error) {
    console.error(`csv-profiler: ${error.message}`);
    process.exitCode = 1;
  }
}

if (isDirectRun(import.meta.url)) {
  main();
}
