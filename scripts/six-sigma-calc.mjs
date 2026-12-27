#!/usr/bin/env node
/**
 * Zero-dependency Six Sigma calculator.
 *
 * Usage:
 *   node scripts/six-sigma-calc.mjs --units 1000 --opportunities 5 --defects 12
 *   node scripts/six-sigma-calc.mjs 1000 5 12
 *   node scripts/six-sigma-calc.mjs --units 1000 --opportunities 5 --defects 12 --json
 */

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function isDirectRun(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return metaUrl === pathToFileURL(realpathSync(argv1)).href;
  } catch {
    return metaUrl === pathToFileURL(resolve(argv1)).href;
  }
}

function assertFiniteNumber(name, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number`);
  }
}

/**
 * Peter J. Acklam's inverse normal CDF approximation.
 * Absolute error is typically below 1.15e-9.
 */
export function invNorm(p) {
  if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0 || p >= 1) {
    if (p === 0) return Number.NEGATIVE_INFINITY;
    if (p === 1) return Number.POSITIVE_INFINITY;
    throw new Error('invNorm requires a probability in (0, 1)');
  }

  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];

  const plow = 0.02425;
  const phigh = 1 - plow;
  let q;
  let r;

  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }

  if (p > phigh) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }

  q = p - 0.5;
  r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Compute process quality metrics.
 *
 * @param {object} input
 * @param {number} input.units - Number of units processed
 * @param {number} input.opportunities - Defect opportunities per unit
 * @param {number} input.defects - Total defects observed
 */
export function calculateSixSigma({ units, opportunities, defects }) {
  assertFiniteNumber('units', units);
  assertFiniteNumber('opportunities', opportunities);
  assertFiniteNumber('defects', defects);

  if (units <= 0) throw new Error('units must be greater than 0');
  if (opportunities <= 0) throw new Error('opportunities must be greater than 0');
  if (defects < 0) throw new Error('defects must be greater than or equal to 0');

  const totalOpportunities = units * opportunities;
  if (defects > totalOpportunities) {
    throw new Error('defects cannot exceed units × opportunities');
  }

  const dpu = defects / units;
  const dpo = defects / totalOpportunities;
  const defectRate = dpo;
  const yieldRatio = 1 - dpo;
  const yieldPct = yieldRatio * 100;
  const dpmo = dpo * 1_000_000;

  let sigmaLevel;
  if (dpmo === 0) {
    sigmaLevel = Number.POSITIVE_INFINITY;
  } else if (dpmo >= 1_000_000) {
    sigmaLevel = 0;
  } else {
    // Long-term Sigma uses the conventional 1.5σ shift.
    sigmaLevel = invNorm(1 - dpo) + 1.5;
  }

  return {
    units,
    opportunities,
    defects,
    totalOpportunities,
    defectsPerUnit: round(dpu, 6),
    defectsPerOpportunity: round(dpo, 8),
    defectRate: round(defectRate, 8),
    defectRatePct: round(defectRate * 100, 6),
    yield: round(yieldRatio, 8),
    yieldPct: round(yieldPct, 6),
    dpmo: round(dpmo, 4),
    sigmaLevel: Number.isFinite(sigmaLevel) ? round(sigmaLevel, 4) : sigmaLevel,
  };
}

export function formatSixSigma(result) {
  const sigma =
    result.sigmaLevel === Number.POSITIVE_INFINITY
      ? '∞ (zero defects)'
      : String(result.sigmaLevel);

  return [
    'Six Sigma Calculator',
    `Units:                 ${result.units}`,
    `Opportunities / unit:  ${result.opportunities}`,
    `Defects:               ${result.defects}`,
    `Total opportunities:   ${result.totalOpportunities}`,
    `Defects per unit:      ${result.defectsPerUnit}`,
    `Defect rate (DPO):     ${result.defectRate} (${result.defectRatePct}%)`,
    `Yield:                 ${result.yieldPct}%`,
    `DPMO:                  ${result.dpmo}`,
    `Approx. Sigma level:   ${sigma}`,
  ].join('\n');
}

function parseArgs(argv) {
  const flags = {};
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      flags.json = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const value = argv[i + 1];
      if (value == null || value.startsWith('--')) {
        throw new Error(`Missing value for --${key}`);
      }
      flags[key] = value;
      i += 1;
      continue;
    }
    positional.push(arg);
  }

  const units = flags.units ?? positional[0];
  const opportunities = flags.opportunities ?? flags.opps ?? positional[1];
  const defects = flags.defects ?? positional[2];

  return {
    help: Boolean(flags.help),
    json: Boolean(flags.json),
    units: units == null ? undefined : Number(units),
    opportunities: opportunities == null ? undefined : Number(opportunities),
    defects: defects == null ? undefined : Number(defects),
  };
}

function printUsage() {
  console.error(
    [
      'Usage:',
      '  node scripts/six-sigma-calc.mjs --units <n> --opportunities <n> --defects <n> [--json]',
      '  node scripts/six-sigma-calc.mjs <units> <opportunities> <defects> [--json]',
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
    if (
      parsed.units === undefined ||
      parsed.opportunities === undefined ||
      parsed.defects === undefined
    ) {
      printUsage();
      process.exitCode = 1;
      return;
    }

    const result = calculateSixSigma(parsed);
    if (parsed.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatSixSigma(result));
    }
  } catch (error) {
    console.error(`six-sigma-calc: ${error.message}`);
    process.exitCode = 1;
  }
}

if (isDirectRun(import.meta.url)) {
  main();
}
