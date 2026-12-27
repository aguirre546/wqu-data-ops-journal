# Python / pandas Cleaning Cheat Sheet

Recipes for messy operational extracts. Assumes `import pandas as pd` and `import numpy as np`.

## Inspect before mutating

```python
df.info()
df.head(20)
df.isna().mean().sort_values(ascending=False)
df.nunique(dropna=False)
df.duplicated(subset=["ticket_id"]).sum()
```

Profile a CSV quickly with this repo:

```bash
node scripts/csv-profiler.mjs sample-data/sample-ops.csv
```

## Common messy-data patterns

### Strip whitespace and normalize empties

```python
obj_cols = df.select_dtypes(include="object").columns
df[obj_cols] = df[obj_cols].apply(lambda s: s.str.strip())
df = df.replace({"": pd.NA, "NA": pd.NA, "N/A": pd.NA, "null": pd.NA, "-": pd.NA})
```

### Standardize column names

```python
df.columns = (
    df.columns.str.strip()
    .str.lower()
    .str.replace(r"[^0-9a-z]+", "_", regex=True)
    .str.strip("_")
)
```

### Coerce numerics stored as text

```python
df["cycle_time_hours"] = (
    df["cycle_time_hours"]
    .astype("string")
    .str.replace(",", "", regex=False)
    .str.replace("%", "", regex=False)
)
df["cycle_time_hours"] = pd.to_numeric(df["cycle_time_hours"], errors="coerce")
```

`errors="coerce"` turns unparseable values into `NaN` so they show up in missingness checks.

### Deduplicate with a business rule

```python
df = df.sort_values(["ticket_id", "updated_at"]).drop_duplicates(
    subset=["ticket_id"], keep="last"
)
```

### Clip impossible operational values

```python
df.loc[df["cycle_time_hours"] < 0, "cycle_time_hours"] = pd.NA
df.loc[df["sla_hours"] <= 0, "sla_hours"] = pd.NA
```

## Datetime and timezone fixes

### Parse mixed timestamps

```python
df["opened_at"] = pd.to_datetime(df["opened_at"], utc=True, errors="coerce")
df["closed_at"] = pd.to_datetime(df["closed_at"], utc=True, errors="coerce")
```

### Localize naive timestamps, then convert

```python
# Source clock is America/New_York with no offset stored
opened_local = pd.to_datetime(df["opened_at_local"], errors="coerce")
df["opened_at"] = (
    opened_local.dt.tz_localize("America/New_York", ambiguous="NaT", nonexistent="shift_forward")
    .dt.tz_convert("UTC")
)
```

- `tz_localize` attaches a zone to naive timestamps.
- `tz_convert` changes the displayed zone of already-aware timestamps.
- DST gaps: `nonexistent="shift_forward"`. DST overlaps: `ambiguous="NaT"` or `True`/`False`.

### Cycle time in hours

```python
df["cycle_time_hours"] = (
    (df["closed_at"] - df["opened_at"]).dt.total_seconds() / 3600
)
```

### SLA breach flag

```python
now = pd.Timestamp.now(tz="UTC")
elapsed_hours = (
    (df["closed_at"].fillna(now) - df["opened_at"]).dt.total_seconds() / 3600
)
df["sla_breached"] = elapsed_hours > df["sla_hours"]
```

## groupby / pivot recipes

### Daily throughput by team

```python
daily = (
    df.assign(day=df["closed_at"].dt.floor("D"))
    .groupby(["day", "team"], dropna=False)
    .agg(
        tickets_closed=("ticket_id", "nunique"),
        median_cycle_h=("cycle_time_hours", "median"),
        defect_sum=("defects", "sum"),
    )
    .reset_index()
)
```

### SLA breach rate

```python
sla = (
    df.groupby("team")
    .agg(
        tickets=("ticket_id", "count"),
        breaches=("sla_breached", "sum"),
    )
    .assign(breach_rate=lambda x: x["breaches"] / x["tickets"])
)
```

### Pivot: tickets by team × priority

```python
pivot = pd.pivot_table(
    df,
    index="team",
    columns="priority",
    values="ticket_id",
    aggfunc="nunique",
    fill_value=0,
    margins=True,
)
```

### Wide KPI table back to long

```python
long = pivot.reset_index().melt(
    id_vars="team",
    var_name="priority",
    value_name="tickets",
)
```

### Cohort completion

```python
df["cohort_week"] = df["opened_at"].dt.to_period("W").dt.start_time
cohort = (
    df.groupby("cohort_week")
    .agg(
        opened=("ticket_id", "nunique"),
        closed=("closed_at", lambda s: s.notna().sum()),
    )
    .assign(close_rate=lambda x: x["closed"] / x["opened"])
)
```

## Missing-value policy (ops default)

| Field type | Default treatment |
| --- | --- |
| IDs / keys | Drop or quarantine rows with missing keys |
| Timestamps | Keep row; exclude from cycle-time metrics |
| Categories | Fill `"unknown"` only for dashboards, not for source tables |
| Measures | Leave `NA`; do not fill with 0 unless 0 is a true observation |

Zero-filling cycle time or defects hides process failure. Count missingness as its own KPI.

## Export hygiene

```python
df.to_csv("clean-ops.csv", index=False)
df.to_parquet("clean-ops.parquet", index=False)  # if pyarrow/fastparquet is available
```

Keep a raw copy. Cleaning belongs in a script, not in the only copy of the extract.
