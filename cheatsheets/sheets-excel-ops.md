# Sheets / Excel Ops Cheat Sheet

Lookup, reshape, and SLA/KPI formulas for Google Sheets and Excel. Sheets names are listed first; Excel equivalents follow when they differ.

## XLOOKUP

Find a ticket’s SLA target from a priority table:

```excel
=XLOOKUP(E2, PriorityMap[priority], PriorityMap[sla_hours], "missing")
```

Two-way lookup (team row, metric column) with nested XLOOKUP:

```excel
=XLOOKUP(B2, TeamKpis[team], XLOOKUP(C$1, TeamKpis[#Headers], TeamKpis))
```

Excel also supports `XLOOKUP` in Microsoft 365. Older Excel: `INDEX/MATCH`.

```excel
=INDEX(PriorityMap[sla_hours], MATCH(E2, PriorityMap[priority], 0))
```

Approximate match for SLA bands (lookup must be sorted ascending):

```excel
=XLOOKUP(H2, SlaBands[max_hours], SlaBands[label], "over", -1)
```

## QUERY (Google Sheets)

`QUERY` is SQL-like over a range. Headers are row 1.

Open P1 tickets:

```excel
=QUERY(Tickets!A:K, "select A, D, E, F where F = 'open' and E = 'P1'", 1)
```

Breach count by team:

```excel
=QUERY(Tickets!A:L, "select D, count(A), sum(L) where A is not null group by D label count(A) 'tickets', sum(L) 'breaches'", 1)
```

Closed tickets in a date window:

```excel
=QUERY(Tickets!A:K, "select * where C >= date '"&TEXT(StartDate,"yyyy-mm-dd")&"' and C < date '"&TEXT(EndDate,"yyyy-mm-dd")&"'", 1)
```

Excel has no `QUERY`. Use PivotTables, `FILTER`, or Power Query.

```excel
=FILTER(Tickets, (Tickets[status]="open") * (Tickets[priority]="P1"))
```

## ARRAYFORMULA (Google Sheets)

Apply a formula down a column without dragging.

Cycle time in hours:

```excel
=ARRAYFORMULA(IF(A2:A="", "", IF(C2:C="", "", (C2:C-B2:B)*24)))
```

SLA breach flag (`1` = breached):

```excel
=ARRAYFORMULA(IF(A2:A="", "", IF(C2:C="", (NOW()-B2:B)*24, (C2:C-B2:B)*24) > G2:G))
```

Excel 365 dynamic arrays spill automatically:

```excel
=IF(A2:A20="", "", (C2:C20-B2:B20)*24)
```

## SLA / KPI formulas

Assume:

- `B` opened_at
- `C` closed_at (blank if open)
- `G` sla_hours
- `H` cycle_time_hours
- `I` defects

### Age / cycle time (hours)

```excel
=IF(B2="", "", IF(C2="", (NOW()-B2)*24, (C2-B2)*24))
```

Sheets and Excel store datetimes as days, so multiply by 24 for hours.

### SLA status

```excel
=IF(B2="", "", IF(H2>G2, "BREACH", IF(C2="", "OPEN", "MET")))
```

### SLA compliance rate

```excel
=1 - SUM(BreachFlags) / COUNTA(TicketIds)
```

Or:

```excel
=COUNTIF(SlaStatusRange, "MET") / COUNTA(TicketIds)
```

### Throughput (closed per day)

```excel
=COUNTIFS(ClosedAtRange, ">="&StartDate, ClosedAtRange, "<"&EndDate)
```

### Median cycle time (closed tickets only)

```excel
=MEDIAN(FILTER(CycleRange, StatusRange="closed"))
```

Sheets alternative:

```excel
=MEDIAN(FILTER(H2:H, F2:F="closed"))
```

### Defect rate

```excel
=SUM(DefectRange) / COUNTA(TicketIds)
```

### DPMO

Units in `B1`, opportunities per unit in `B2`, defects in `B3`:

```excel
=B3 / (B1 * B2) * 1000000
```

Yield %:

```excel
=(1 - B3 / (B1 * B2)) * 100
```

This repo’s CLI computes the same metrics plus an approximate Sigma level:

```bash
node scripts/six-sigma-calc.mjs --units 1000 --opportunities 5 --defects 12
```

### Rolling 7-day volume

```excel
=COUNTIFS(OpenedAtRange, ">"&A2-7, OpenedAtRange, "<="&A2)
```

### On-time percentage with blanks ignored

```excel
=COUNTIFS(SlaStatusRange, "MET") / COUNTIFS(SlaStatusRange, "<>")
```

## Data-quality checks in the sheet

Duplicate ticket IDs:

```excel
=COUNTIF(A:A, A2)>1
```

Missing close time on closed status:

```excel
=AND(F2="closed", C2="")
```

Negative cycle time:

```excel
=AND(H2<>"", H2<0)
```

## Practical rules

1. Keep raw extracts on a `raw` tab; formulas live on `model` / `kpi` tabs.
2. Store timestamps in one timezone and label it in the header.
3. Use structured tables (`Tickets[ticket_id]`) so formulas survive inserted columns.
4. Never hard-code SLA hours in dozens of rows — look them up from a priority map.
5. Treat blank cycle time as open work, not as zero.
