# SQL Ops Analytics Cheat Sheet

Working patterns for operational reporting: CTEs, window functions, cohorts, funnels, SLA breaches, and deduping. Examples use ANSI SQL with notes for PostgreSQL / BigQuery / Snowflake where syntax diverges.

## CTEs: keep operational queries readable

```sql
WITH daily_volume AS (
  SELECT
    DATE(opened_at) AS day,
    team,
    COUNT(*) AS tickets_opened
  FROM ops_tickets
  GROUP BY 1, 2
),
daily_closed AS (
  SELECT
    DATE(closed_at) AS day,
    team,
    COUNT(*) AS tickets_closed
  FROM ops_tickets
  WHERE closed_at IS NOT NULL
  GROUP BY 1, 2
)
SELECT
  v.day,
  v.team,
  v.tickets_opened,
  COALESCE(c.tickets_closed, 0) AS tickets_closed
FROM daily_volume v
LEFT JOIN daily_closed c
  ON c.day = v.day AND c.team = v.team
ORDER BY v.day, v.team;
```

Use CTEs to name each grain (event → ticket → day → team) before joining. If a CTE is reused more than once and is expensive, materialize it or promote it to a view.

## Window functions

### Rank the latest record per business key

```sql
SELECT *
FROM (
  SELECT
    t.*,
    ROW_NUMBER() OVER (
      PARTITION BY ticket_id
      ORDER BY updated_at DESC, ingested_at DESC
    ) AS rn
  FROM ops_ticket_events t
) ranked
WHERE rn = 1;
```

- `ROW_NUMBER()` — unique rank, best for “keep one row”.
- `RANK()` — ties share a rank and skip the next.
- `DENSE_RANK()` — ties share a rank with no gaps.

### Running totals and moving averages

```sql
SELECT
  day,
  tickets_closed,
  SUM(tickets_closed) OVER (ORDER BY day) AS running_closed,
  AVG(tickets_closed) OVER (
    ORDER BY day
    ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
  ) AS closed_7d_avg
FROM daily_closed;
```

### Time between events (cycle / wait)

```sql
SELECT
  ticket_id,
  status,
  changed_at,
  LEAD(changed_at) OVER (
    PARTITION BY ticket_id
    ORDER BY changed_at
  ) AS next_changed_at,
  LEAD(changed_at) OVER (
    PARTITION BY ticket_id
    ORDER BY changed_at
  ) - changed_at AS time_in_status
FROM ticket_status_history;
```

`LAG()` looks backward; `LEAD()` looks forward. Always `PARTITION BY` the entity and `ORDER BY` event time.

## Cohort queries

Cohort = the period a ticket, customer, or order first appeared. Retention / completion is measured in later periods.

```sql
WITH first_touch AS (
  SELECT
    customer_id,
    DATE_TRUNC('week', MIN(opened_at)) AS cohort_week
  FROM ops_tickets
  GROUP BY customer_id
),
activity AS (
  SELECT
    t.customer_id,
    f.cohort_week,
    DATE_TRUNC('week', t.opened_at) AS activity_week
  FROM ops_tickets t
  JOIN first_touch f USING (customer_id)
)
SELECT
  cohort_week,
  activity_week,
  COUNT(DISTINCT customer_id) AS active_customers
FROM activity
GROUP BY 1, 2
ORDER BY 1, 2;
```

Week offset:

```sql
SELECT
  cohort_week,
  (activity_week - cohort_week) / 7 AS week_number, -- Postgres date subtraction
  COUNT(DISTINCT customer_id) AS active_customers
FROM activity
GROUP BY 1, 2;
```

BigQuery: `DATE_DIFF(activity_week, cohort_week, WEEK)`.

## Funnel queries

Define ordered stages. Count distinct entities that reached each stage, then conversion from the previous stage.

```sql
WITH stages AS (
  SELECT
    ticket_id,
    MAX(CASE WHEN status = 'opened' THEN 1 ELSE 0 END) AS opened,
    MAX(CASE WHEN status = 'triaged' THEN 1 ELSE 0 END) AS triaged,
    MAX(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress,
    MAX(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) AS closed
  FROM ticket_status_history
  GROUP BY ticket_id
)
SELECT
  SUM(opened) AS opened,
  SUM(triaged) AS triaged,
  SUM(in_progress) AS in_progress,
  SUM(closed) AS closed,
  ROUND(100.0 * SUM(triaged) / NULLIF(SUM(opened), 0), 2) AS opened_to_triaged_pct,
  ROUND(100.0 * SUM(closed) / NULLIF(SUM(opened), 0), 2) AS opened_to_closed_pct
FROM stages;
```

For strict funnels (must pass stage N before N+1), join stage timestamps and require `t_next >= t_prev`.

## SLA breach queries

SLA clock usually starts at `opened_at` and stops at `closed_at` (or `NOW()` if still open). Breach when elapsed time exceeds the target.

```sql
SELECT
  ticket_id,
  team,
  priority,
  opened_at,
  closed_at,
  sla_hours,
  EXTRACT(EPOCH FROM (COALESCE(closed_at, NOW()) - opened_at)) / 3600.0 AS age_hours,
  CASE
    WHEN EXTRACT(EPOCH FROM (COALESCE(closed_at, NOW()) - opened_at)) / 3600.0 > sla_hours
      THEN 1 ELSE 0
  END AS sla_breached
FROM ops_tickets;
```

Breach rate by team and week:

```sql
SELECT
  DATE_TRUNC('week', opened_at) AS week,
  team,
  COUNT(*) AS tickets,
  SUM(sla_breached) AS breaches,
  ROUND(100.0 * SUM(sla_breached) / COUNT(*), 2) AS breach_rate_pct
FROM (
  SELECT
    *,
    CASE
      WHEN EXTRACT(EPOCH FROM (COALESCE(closed_at, NOW()) - opened_at)) / 3600.0 > sla_hours
        THEN 1 ELSE 0
    END AS sla_breached
  FROM ops_tickets
) scored
GROUP BY 1, 2
ORDER BY 1, 2;
```

Open tickets already past SLA (queue risk):

```sql
SELECT ticket_id, team, priority, opened_at, sla_hours
FROM ops_tickets
WHERE closed_at IS NULL
  AND NOW() > opened_at + (sla_hours || ' hours')::interval; -- Postgres
```

BigQuery equivalent: `TIMESTAMP_ADD(opened_at, INTERVAL sla_hours HOUR)`.

## Deduping

### Keep the latest ingested row

```sql
DELETE FROM ops_tickets
WHERE ctid IN (
  SELECT ctid
  FROM (
    SELECT
      ctid,
      ROW_NUMBER() OVER (
        PARTITION BY ticket_id
        ORDER BY ingested_at DESC
      ) AS rn
    FROM ops_tickets
  ) d
  WHERE rn > 1
);
```

Prefer `CREATE TABLE deduped AS SELECT ... WHERE rn = 1` over in-place deletes when the source is a landing table.

### Detect duplicates before deleting

```sql
SELECT ticket_id, COUNT(*) AS copies
FROM ops_tickets
GROUP BY ticket_id
HAVING COUNT(*) > 1
ORDER BY copies DESC;
```

### Distinct vs group-by

- `SELECT DISTINCT ticket_id, team` — unique combinations.
- `GROUP BY ticket_id` plus `MAX(updated_at)` — keep attributes from a chosen row only if you also pick the rest with a window or `DISTINCT ON` (Postgres).

Postgres shortcut:

```sql
SELECT DISTINCT ON (ticket_id) *
FROM ops_tickets
ORDER BY ticket_id, updated_at DESC;
```

## Ops reporting checklist

1. Confirm grain: one row per ticket, event, or day?
2. Filter test / cancelled records before aggregating.
3. Use `NULLIF(denominator, 0)` on every rate.
4. Decide timezone once (`UTC` storage, local display).
5. Separate open-ticket aging from closed-ticket cycle time.
6. Deduplicate landing data before SLA or funnel math.
