# src/features.py
# Runs sql/build_features.sql in DuckDB, verifies strict chronological split
# boundaries (zero temporal leakage), and exports train/val/test Parquet files.

# Cross-platform file path handling (avoids Windows backslash issues)
from pathlib import Path
# DuckDB in-process SQL engine for fast CSV reading, window features, and Parquet export
import duckdb

# Path to the feature-engineering SQL query (relative to the RedFlag/ repo root)
SQL_PATH = Path("sql/build_features.sql")
# Destination folder for the processed Parquet splits
OUT_DIR = Path("data/processed")
# Fixed tuple of chronological dataset splits to export
SPLITS = ("train", "val", "test")


def build_features() -> None:
    """Execute the DuckDB feature query, enforce temporal separation, and write Parquet splits."""
    # Ensure data/processed/ exists before writing output files
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # Read the SQL query and strip any trailing semicolon so it can be wrapped in CREATE TEMP TABLE
    query = SQL_PATH.read_text(encoding="utf-8").strip().rstrip(";")

    # Open an in-memory DuckDB connection for this pipeline run
    con = duckdb.connect()
    try:
        print(f"Running {SQL_PATH} ...")
        # Materialize the full feature query once in DuckDB memory so we don't recompute windows 3 times
        con.execute(f"CREATE TEMP TABLE features AS ({query})")

        # Audit split bounds and enforce zero temporal overlap
        summary = con.sql("""
            SELECT
                split,                              -- Dataset split name ('train', 'val', or 'test')
                COUNT(*) AS rows,                   -- Total transactions in this split
                MIN(trans_ts) AS min_ts,            -- Earliest transaction timestamp in this split
                MAX(trans_ts) AS max_ts,            -- Latest transaction timestamp in this split
                ROUND(AVG(is_fraud) * 100, 3) AS fraud_rate_pct -- Percentage of fraudulent swipes
            FROM features
            GROUP BY split
            ORDER BY min_ts                         -- Display splits in chronological order
        """).df()
        print("\nSplit Summary:")
        print(summary.to_string(index=False))

        # Index by split name for clean boundary assertions
        bounds = summary.set_index("split")
        # Guarantee train ends strictly before val begins, and val ends strictly before test begins
        assert bounds.loc["train", "max_ts"] < bounds.loc["val", "min_ts"], "Leakage: train overlaps val!"
        assert bounds.loc["val", "max_ts"] < bounds.loc["test", "min_ts"], "Leakage: val overlaps test!"
        print("\nTemporal leakage check passed.")

        # Export each split to Parquet (excluding the redundant 'split' column)
        for split in SPLITS:
            out_path = OUT_DIR / f"{split}.parquet"
            # Export this split directly to compressed Parquet, dropping the redundant 'split' column
            con.execute(
                f"COPY (SELECT * EXCLUDE (split) FROM features WHERE split = '{split}') "
                f"TO '{out_path.as_posix()}' (FORMAT PARQUET)"
            )
            # Compute exported file size in megabytes for quick sanity logging
            size_mb = out_path.stat().st_size / (1024 * 1024)
            print(f"Saved {out_path} ({size_mb:.1f} MB)")
    finally:
        # Always close the DuckDB connection even if an assertion or export fails
        con.close()


# Only execute the pipeline when run directly (`uv run python -m src.features`)
if __name__ == "__main__":
    build_features()