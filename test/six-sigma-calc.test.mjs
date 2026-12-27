import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  calculateSixSigma,
  formatSixSigma,
  invNorm,
} from '../scripts/six-sigma-calc.mjs';

const CLI = fileURLToPath(new URL('../scripts/six-sigma-calc.mjs', import.meta.url));

describe('invNorm', () => {
  it('matches known standard-normal quantiles', () => {
    assert.ok(Math.abs(invNorm(0.5) - 0) < 1e-9);
    assert.ok(Math.abs(invNorm(0.975) - 1.95996398454) < 1e-6);
    assert.ok(Math.abs(invNorm(0.025) + 1.95996398454) < 1e-6);
  });

  it('rejects probabilities outside (0, 1)', () => {
    assert.throws(() => invNorm(-0.1), /probability/);
    assert.throws(() => invNorm(1.2), /probability/);
  });
});

describe('calculateSixSigma', () => {
  it('computes defect rate, yield, DPMO, and Sigma for a typical sample', () => {
    const result = calculateSixSigma({
      units: 1000,
      opportunities: 5,
      defects: 12,
    });

    assert.equal(result.totalOpportunities, 5000);
    assert.equal(result.defectsPerUnit, 0.012);
    assert.equal(result.defectRate, 0.0024);
    assert.equal(result.yieldPct, 99.76);
    assert.equal(result.dpmo, 2400);
    // 2400 DPMO with 1.5σ shift is a bit above 4.3σ
    assert.ok(result.sigmaLevel > 4.3 && result.sigmaLevel < 4.4);
  });

  it('matches classic DPMO landmarks within 0.05 Sigma', () => {
    // 3.4 DPMO ≈ 6σ, 6210 DPMO ≈ 4σ, 66807 DPMO ≈ 3σ
    const six = calculateSixSigma({ units: 1_000_000, opportunities: 1, defects: 3.4 });
    const four = calculateSixSigma({ units: 1_000_000, opportunities: 1, defects: 6210 });
    const three = calculateSixSigma({ units: 1_000_000, opportunities: 1, defects: 66807 });

    assert.ok(Math.abs(six.sigmaLevel - 6) < 0.05, `6σ got ${six.sigmaLevel}`);
    assert.ok(Math.abs(four.sigmaLevel - 4) < 0.05, `4σ got ${four.sigmaLevel}`);
    assert.ok(Math.abs(three.sigmaLevel - 3) < 0.05, `3σ got ${three.sigmaLevel}`);
  });

  it('reports infinite Sigma when there are zero defects', () => {
    const result = calculateSixSigma({ units: 200, opportunities: 3, defects: 0 });
    assert.equal(result.dpmo, 0);
    assert.equal(result.yieldPct, 100);
    assert.equal(result.sigmaLevel, Number.POSITIVE_INFINITY);
  });

  it('reports Sigma 0 when every opportunity is defective', () => {
    const result = calculateSixSigma({ units: 10, opportunities: 2, defects: 20 });
    assert.equal(result.dpmo, 1_000_000);
    assert.equal(result.yieldPct, 0);
    assert.equal(result.sigmaLevel, 0);
  });

  it('rejects invalid inputs', () => {
    assert.throws(
      () => calculateSixSigma({ units: 0, opportunities: 1, defects: 0 }),
      /units must be greater than 0/,
    );
    assert.throws(
      () => calculateSixSigma({ units: 10, opportunities: 0, defects: 0 }),
      /opportunities must be greater than 0/,
    );
    assert.throws(
      () => calculateSixSigma({ units: 10, opportunities: 1, defects: -1 }),
      /defects must be greater than or equal to 0/,
    );
    assert.throws(
      () => calculateSixSigma({ units: 10, opportunities: 2, defects: 21 }),
      /cannot exceed/,
    );
    assert.throws(
      () => calculateSixSigma({ units: Number.NaN, opportunities: 1, defects: 0 }),
      /finite number/,
    );
  });
});

describe('formatSixSigma and CLI', () => {
  it('formats a human-readable report', () => {
    const text = formatSixSigma(
      calculateSixSigma({ units: 1000, opportunities: 5, defects: 12 }),
    );
    assert.match(text, /DPMO:\s+2400/);
    assert.match(text, /Yield:\s+99.76%/);
    assert.match(text, /Approx. Sigma level/);
  });

  it('accepts flags', () => {
    const result = spawnSync(
      process.execPath,
      [CLI, '--units', '1000', '--opportunities', '5', '--defects', '12'],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /DPMO:\s+2400/);
  });

  it('accepts positional arguments and --json', () => {
    const result = spawnSync(process.execPath, [CLI, '1000', '5', '12', '--json'], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.dpmo, 2400);
    assert.equal(parsed.units, 1000);
  });

  it('exits non-zero when arguments are missing', () => {
    const result = spawnSync(process.execPath, [CLI], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Usage:/);
  });

  it('exits non-zero on impossible defect counts', () => {
    const result = spawnSync(
      process.execPath,
      [CLI, '--units', '10', '--opportunities', '1', '--defects', '11'],
      { encoding: 'utf8' },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cannot exceed/);
  });
});
