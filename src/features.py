from pathlib import Path
import duckdb

SQL_PATH = Path("sql/build_features.sql")
OUT_DIR = Path("data/processed")
SPLITS = ("train", "val", "test")


def build_features() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    query = SQL_PATH.read_text(encoding="utf-8").strip().rstrip(";")

    con = duckdb.connect()
    try:
        print(f"Running {SQL_PATH} ...")
        # Materialize the full feature query once in DuckDB memory so we don't recompute windows 3 times
        con.execute(f"CREATE TEMP TABLE features AS ({query})")

        # Audit split bounds and enforce zero temporal overlap
        summary = con.sql("""
            SELECT
                split,
                COUNT(*) AS rows,
                MIN(trans_ts) AS min_ts,
                MAX(trans_ts) AS max_ts,
                ROUND(AVG(is_fraud) * 100, 3) AS fraud_rate_pct
            FROM features
            GROUP BY split
            ORDER BY min_ts
        """).df()
        print("\nSplit Summary:")
        print(summary.to_string(index=False))

        bounds = summary.set_index("split")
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
            size_mb = out_path.stat().st_size / (1024 * 1024)
            print(f"Saved {out_path} ({size_mb:.1f} MB)")
    finally:
        con.close()


if __name__ == "__main__":
    build_features()