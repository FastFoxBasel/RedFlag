# tests/test_features.py
# Automated data-integrity and leakage tests for the processed Parquet feature splits.

# Cross-platform file path handling
from pathlib import Path
# Reads Parquet files and validates timestamps, schema, and NULL counts
import pandas as pd

# Directory containing the exported train/val/test Parquet files
DATA_DIR = Path("data/processed")
# Chronological dataset splits produced by src/features.py
SPLITS = ("train", "val", "test")
# Exact 15 features expected by the LightGBM model (12 numeric + 3 categorical)
EXPECTED_FEATURES = [
    "amt",
    "city_pop",
    "tx_hour",
    "tx_dayofweek",
    "is_late_night",
    "age_years",
    "dist_home_merch_km",
    "txn_count_24h",
    "amt_sum_24h",
    "secs_since_last_txn",
    "avg_amt_30d",
    "amt_to_avg_30d_ratio",
    "category",
    "merchant",
    "gender",
]

# Raw PII/IDs and the helper `split` column dropped before exporting Parquet files
FORBIDDEN_COLUMNS = ["cc_num", "trans_num", "first", "last", "street", "dob", "unix_time", "split"]

def test_parquet_files_exist():
    """Ensure the expected train/val/test parquet files exist in the processed data directory."""
    for split in SPLITS:
        path = DATA_DIR / f"{split}.parquet"
        assert path.exists(), f"Missing {split}.parquet file at {path}"

def test_temporal_split_ordering():
    """Ensure the train/val/test splits are ordered by trans_ts for temporal validation."""
    prev_max_time = None
    for split in SPLITS:
        # Read only the 2 columns we need (faster than loading all 18 columns across 1.85M rows)
        df = pd.read_parquet(DATA_DIR / f"{split}.parquet", columns=["trans_ts", "is_fraud"])
        # Verify each split is non-empty and the target contains only binary {0, 1} labels
        assert len(df) > 0, f"{split} split is empty"
        assert set(df["is_fraud"].unique()).issubset({0, 1}), f"{split} split has non-binary target values"
        # Use trans_ts because unix_time was intentionally dropped in SQL
        min_time, max_time = df["trans_ts"].min(), df["trans_ts"].max()
        if prev_max_time is not None:
            # Strict > ensures splits cannot share the same boundary timestamp
            assert min_time > prev_max_time, f"{split} split overlaps or starts before previous split ends"
        prev_max_time = max_time

def test_schema_and_no_leakage():
    """Ensure the parquet files have the expected features, no forbidden columns, and no unexpected NULLs."""
    # These 3 rolling window features are legitimately NULL on a card's first swipe (cold start)
    cold_start_cols = {"secs_since_last_txn", "avg_amt_30d", "amt_to_avg_30d_ratio"}
    non_null_cols = [c for c in EXPECTED_FEATURES if c not in cold_start_cols] + ["trans_ts", "is_fraud"]
    for split in SPLITS:
        df = pd.read_parquet(DATA_DIR / f"{split}.parquet")
        # Verify all 15 model features plus timestamp and target columns are present
        assert all(col in df.columns for col in EXPECTED_FEATURES + ["trans_ts", "is_fraud"]), (
            f"{split} split missing expected columns"
        )
        assert not any(col in df.columns for col in FORBIDDEN_COLUMNS), f"{split} split contains forbidden columns"
        # Ensure zero NULL values across all core non-cold-start columns
        assert df[non_null_cols].notna().all().all(), f"{split} split has unexpected NULLs"