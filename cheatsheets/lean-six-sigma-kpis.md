# Lean Six Sigma KPI Cheat Sheet

Definitions, formulas, and a DMAIC checklist for operations and AI-ops process work.

## DMAIC checklist

### Define
- [ ] Name the process, customer, and CTQ (critical-to-quality) metric.
- [ ] Write the problem statement: what, where, when, magnitude. No cause yet.
- [ ] Set the goal with baseline, target, and deadline.
- [ ] Sketch SIPOC: suppliers, inputs, process, outputs, customers.
- [ ] Confirm in-scope / out-of-scope boundaries.

### Measure
- [ ] Map the current process (high-level, then swimlane if needed).
- [ ] Define operational definitions for defect, unit, and opportunity.
- [ ] Collect a baseline sample; record sample size and time window.
- [ ] Check data quality: missing timestamps, duplicate IDs, timezone mix.
- [ ] Compute baseline cycle time, lead time, throughput, defect rate, DPMO, Sigma.

### Analyze
- [ ] Stratify by team, priority, region, shift, or model version.
- [ ] Separate common-cause noise from special-cause spikes.
- [ ] Use a Pareto of defect types or delay reasons.
- [ ] Test suspected causes with data, not anecdotes.
- [ ] Identify the vital few constraints (queue, rework, handoff, batching).

### Improve
- [ ] Pilot the countermeasure on a bounded slice of volume.
- [ ] Define the control metric and the rollback condition before the pilot.
- [ ] Compare pilot vs baseline on the same operational definition.
- [ ] Document standard work for the new path.

### Control
- [ ] Put the CTQ on a cadence (daily or weekly).
- [ ] Set reaction rules: who acts when the metric breaches.
- [ ] Audit a sample of tickets / jobs for definition drift.
- [ ] Hand off the dashboard, query, and owner.

## Core time metrics

### Cycle time
Time spent actively processing one unit, from start of work to finish.

```
cycle_time = finish_timestamp - start_timestamp
```

For support tickets, cycle time is often `closed_at - opened_at` when wait time is not tracked separately. If status history exists, sum only in-progress intervals.

### Lead time
Total elapsed time from customer request to delivery, including queues.

```
lead_time = delivered_at - requested_at
```

Lead time ≥ cycle time. The gap is wait / queue / blocked time.

### Wait time

```
wait_time = lead_time - cycle_time
```

### Takt time
Available production time divided by customer demand. Takt is the drumbeat the process must meet.

```
takt_time = available_time / customer_demand
```

Example: 8 hours available, 96 tickets demanded → takt = 5 minutes per ticket.

## Flow and volume

### Throughput
Units completed per unit of time.

```
throughput = units_completed / time_window
```

### WIP (work in process)
Units started but not finished.

Little’s Law (stable systems):

```
lead_time ≈ WIP / throughput
```

If WIP grows and throughput is flat, lead time will rise.

### Process cycle efficiency

```
PCE = value_add_time / lead_time
```

## Quality metrics

Define these before measuring:

- **Unit** — one ticket, order, invoice, model prediction, or job run.
- **Defect** — a unit or opportunity that fails the CTQ (SLA miss, wrong label, rework, failed pipeline).
- **Opportunity** — a chance for a defect on a unit. A ticket might have 3 opportunities: correct priority, correct queue, SLA met.

### Defect rate

Defects per opportunity (DPO):

```
defect_rate = defects / (units × opportunities_per_unit)
```

Defects per unit (DPU):

```
DPU = defects / units
```

Percent defective is different: share of units with at least one defect.

### Yield

```
yield = 1 - defect_rate
yield_% = yield × 100
```

First-pass yield (FPY) counts units that pass with no rework.

### DPMO

Defects per million opportunities:

```
DPMO = defect_rate × 1_000_000
     = defects / (units × opportunities_per_unit) × 1_000_000
```

### Approximate Sigma level

Long-term Sigma commonly applies a 1.5σ shift:

```
Sigma ≈ NORMSINV(1 - DPMO / 1_000_000) + 1.5
```

Reference points (with 1.5σ shift):

| Sigma | Approx. DPMO | Yield |
| --- | --- | --- |
| 6σ | 3.4 | 99.99966% |
| 5σ | 233 | 99.977% |
| 4σ | 6,210 | 99.379% |
| 3σ | 66,807 | 93.32% |
| 2σ | 308,538 | 69.15% |
| 1σ | 691,462 | 30.85% |

CLI:

```bash
node scripts/six-sigma-calc.mjs --units 1000 --opportunities 5 --defects 12
```

Zero defects is reported as infinite Sigma; treat that as “no defects in this sample,” not as a proven 6σ process. Sample size still matters.

## Worked example

- Units = 1,000 tickets
- Opportunities per unit = 4 (priority, assignment, resolution quality, SLA)
- Defects = 20

```
total opportunities = 4,000
defect rate (DPO)   = 20 / 4,000 = 0.005
yield               = 99.5%
DPMO                = 5,000
Sigma               ≈ 4.08  (with 1.5σ shift)
```

## Ops + AI operations notes

- For model operations, a “unit” may be a prediction batch or a scored ticket. An opportunity can be: schema valid, latency within SLO, prediction present, human override not required.
- Track **pipeline cycle time** separately from **ticket cycle time**.
- A silent data-quality failure (null features, delayed labels) is a defect even if the customer never opened a ticket.
- Always publish the operational definition next to the KPI. DPMO without a defined opportunity is not comparable week to week.
