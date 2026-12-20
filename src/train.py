import lightgbm as lgb  # Gradient boosting framework for Phase 3B model
# Cross-platform file path handling (avoids Windows backslash issues)
from pathlib import Path
# Standard-library JSON serializer for writing artifacts/metadata.json
import json 
# Joblib is a fast, efficient way to save/load Python objects (like trained models)
import joblib
# Fast vectorized array math for masks, sums, and dollar-loss calculations
import numpy as np
# Loads our Parquet feature tables into DataFrames
import pandas as pd
# Routes numeric columns to one pipeline and categorical columns to another
from sklearn.compose import ColumnTransformer
# Fills missing (NULL/NaN) values using statistics learned strictly on train
from sklearn.impute import SimpleImputer
# Simple linear classifier used as our Phase 3A baseline before LightGBM
from sklearn.linear_model import LogisticRegression
# Ranking metrics suited for rare fraud: PR-AUC (average_precision_score) and ROC-AUC
from sklearn.metrics import average_precision_score, roc_auc_score
# Chains preprocessing + model into one object so fit() never leaks val/test data
from sklearn.pipeline import Pipeline
# OneHotEncoder turns text categories into 0/1 columns; StandardScaler normalizes numeric scales
from sklearn.preprocessing import OneHotEncoder, StandardScaler

DATA_DIR = Path("data/processed")                                         # Folder holding processed train/val/test Parquet files
ARTIFACTS_DIR = Path("artifacts")                                         # Folder containing trained models and other artifacts
TARGET = "is_fraud"                                                       # Binary target column (1 = fraud, 0 = legitimate)

# 12 numeric features produced by sql/build_features.sql
NUMERIC_FEATURES = [
    "amt", "city_pop", "tx_hour", "tx_dayofweek", "is_late_night",        # Transaction amount, city size, and time-of-day signals
    "age_years", "dist_home_merch_km", "secs_since_last_txn",             # Age, home-to-merchant distance, and time gap since last swipe
    "txn_count_24h", "amt_sum_24h", "avg_amt_30d", "amt_to_avg_30d_ratio", # Past-only card velocity and spending ratio features
]
CATEGORICAL_FEATURES = ["category", "merchant", "gender"]                 # 3 string categorical features
ALL_FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES                    # Full 15-feature input list for modeling

FN_FEE = 25.0                                                             # Fixed chargeback / ops fee on top of stolen transaction amt
FP_COST = 10.0                                                            # Customer friction / manual review cost per false alarm


# ==============================================================================
# Business Cost Function
# Translates model probabilities + a decision threshold into total dollar loss.
# ==============================================================================
def compute_dollar_loss(
    y_true: np.ndarray,                                                   # Ground-truth labels (0 or 1)
    y_prob: np.ndarray,                                                   # Model's predicted fraud probabilities (0.0 to 1.0)
    amt: np.ndarray,                                                      # Transaction dollar amounts
    threshold: float = 0.5,                                               # Probability cutoff above which we flag/block a swipe
) -> float:
    """Total expected dollar loss at a given probability threshold."""
    y_pred = (y_prob >= threshold).astype(int)                            # Convert probabilities into binary 0/1 block decisions
    fn_mask = (y_true == 1) & (y_pred == 0)                               # True where fraud was missed (actual=1, predicted=0)
    fp_mask = (y_true == 0) & (y_pred == 1)                               # True where legit swipe was falsely blocked (actual=0, predicted=1)
    fn_loss = (amt[fn_mask] + FN_FEE).sum()                               # Total stolen amount + $25 fee across all missed frauds
    fp_loss = fp_mask.sum() * FP_COST                                     # Total $10 friction cost across all false alarms
    return float(fn_loss + fp_loss)                                       # Return total expected dollar loss as a Python float


# ==============================================================================
# Evaluation Helper
# Prints PR-AUC, ROC-AUC, and dollar loss compared to doing nothing.
# ==============================================================================
def evaluate_predictions(
    name: str,                                                            # Label for this model/split in logs
    df: pd.DataFrame,                                                     # DataFrame containing TARGET and "amt"
    y_prob: np.ndarray,                                                   # Predicted fraud probabilities
    threshold: float = 0.5,                                               # Cutoff used to compute dollar loss
) -> None:
    y_true = df[TARGET].to_numpy()                                        # Extract ground-truth labels as a NumPy array
    amt = df["amt"].to_numpy()                                            # Extract transaction amounts as a NumPy array

    pr_auc = average_precision_score(y_true, y_prob)                      # Area under Precision-Recall curve (key metric for rare fraud)
    roc_auc = roc_auc_score(y_true, y_prob)                               # Area under ROC curve (overall ranking separation)
    loss = compute_dollar_loss(y_true, y_prob, amt, threshold=threshold)  # Model's dollar loss at this threshold
    do_nothing_loss = compute_dollar_loss(                                # Baseline loss if we block zero transactions (all-zeros)
        y_true, np.zeros_like(y_prob), amt, threshold=1.0
    )
    savings_pct = (do_nothing_loss - loss) / do_nothing_loss * 100        # Percent of fraud loss saved vs. doing nothing

    print(
        f"[{name}] PR-AUC: {pr_auc:.4f} | ROC-AUC: {roc_auc:.4f} | "      # Print ranking metrics
        f"Loss @ {threshold:.2f}: ${loss:,.0f} (vs ${do_nothing_loss:,.0f} do-nothing, " # Print dollar loss comparison
        f"{savings_pct:+.1f}% saved)"                                     # Print percentage saved
    )


# ==============================================================================
# Baseline Model (Logistic Regression)
# Establishes a simple, leak-free linear benchmark before trying LightGBM.
# ==============================================================================
def train_baseline(train_df: pd.DataFrame, val_df: pd.DataFrame) -> None:
    numeric_pipe = Pipeline([                                             # Preprocessing steps for numeric columns (fit on train only)
        ("imputer", SimpleImputer(strategy="median")),                    # Fill cold-start NULLs with the training median
        ("scaler", StandardScaler()),                                     # Standardize to zero mean / unit variance for Logistic Regression
    ])
    categorical_pipe = OneHotEncoder(handle_unknown="ignore")             # One-hot encode categories; ignore unseen merchants in val/test

    preprocessor = ColumnTransformer([
        ("num", numeric_pipe, NUMERIC_FEATURES),
        ("cat", categorical_pipe, CATEGORICAL_FEATURES),
    ])

    model = Pipeline([                                                    # Bundle preprocessing + classifier so val never leaks into fit()
        ("prep", preprocessor),                                           # Step 1: transform raw columns into numeric matrix
        ("clf", LogisticRegression(max_iter=300, class_weight="balanced")), # Step 2: balanced Logistic Regression to handle 0.58% fraud rate
    ])

    print("Training Logistic Regression baseline...")                     # Progress log
    model.fit(train_df[ALL_FEATURES], train_df[TARGET])                   # Fit preprocessing + model strictly on training rows
    val_prob = model.predict_proba(val_df[ALL_FEATURES])[:, 1]            # Predict probability of class 1 (fraud) on validation rows
    evaluate_predictions("LogReg Baseline (val)", val_df, val_prob, threshold=0.5) # Score baseline on validation set

# ==============================================================================
# LightGBM Data Preparation
# Reuses a train-only categorical vocabulary across val/test so integer codes align.
# ==============================================================================
def prepare_lgb_data(
    df: pd.DataFrame,                                                     # Input split DataFrame (train, val, or test)
    cat_dtypes: dict[str, pd.CategoricalDtype] | None = None,             # Saved train-only category mappings (None when fitting on train)
) -> tuple[pd.DataFrame, dict[str, pd.CategoricalDtype]]:
    """Cast categorical columns using a consistent train-only vocabulary."""
    X = df[ALL_FEATURES].copy()                                           # Copy the 15 model features to avoid mutating the caller's DataFrame
    if cat_dtypes is None:                                                # First call (train split): learn the category vocabulary strictly on train
        cat_dtypes = {
            col: pd.CategoricalDtype(categories=X[col].dropna().unique()) # Fixed ordered list of training categories for this column
            for col in CATEGORICAL_FEATURES
        }
    for col, dtype in cat_dtypes.items():                                 # Apply the exact same category mapping to every split
        X[col] = X[col].astype(dtype)                                     # Unseen val/test categories automatically become NaN instead of shifting IDs
    return X, cat_dtypes                                                  # Return formatted feature matrix and fitted category dtypes


# ==============================================================================
# LightGBM Model Training
# Trains gradient-boosted trees with early stopping on validation PR-AUC.
# ==============================================================================
def train_lightgbm(train_df: pd.DataFrame, val_df: pd.DataFrame) -> tuple[lgb.LGBMClassifier, dict, np.ndarray]:
    X_train, cat_dtypes = prepare_lgb_data(train_df)                      # Build train feature matrix and fit train-only category vocabulary
    X_val, _ = prepare_lgb_data(val_df, cat_dtypes=cat_dtypes)            # Format val with train's exact category vocabulary (no leakage)
    y_train, y_val = train_df[TARGET], val_df[TARGET]                     # Separate binary target series for train and val

    # Configure LightGBM classifier for tabular fraud detection
    model = lgb.LGBMClassifier(
        n_estimators=1500,                                                # High tree cap; early stopping picks the actual best round
        learning_rate=0.05,                                               # Smaller step size for smoother, better-generalizing boosting
        num_leaves=63,                                                    # Max leaves per tree (captures rich feature interactions)
        subsample_for_bin=200_000,                                        # Row sample size used when constructing histogram bins
        colsample_bytree=0.8,                                             # Use 80% of features per tree to reduce overfitting
        subsample=0.8,                                                    # Use 80% of rows per boosting round (bagging)
        random_state=42,                                                  # Fixed seed for reproducible results
        n_jobs=-1                                                         # Use all available CPU cores
    )

    print("\nTraining LightGBM with early stopping on val PR-AUC...")
    model.fit(
        X_train,
        y_train,
        eval_set=[(X_val, y_val)],                                        # Monitor out-of-sample validation performance each round
        eval_metric="average_precision",                                  # Track PR-AUC (best ranking metric for rare fraud)
        callbacks=[lgb.early_stopping(stopping_rounds=50, verbose=False)], # Stop if val PR-AUC doesn't improve for 50 consecutive rounds
    )
    print(f"Best iteration: {model.best_iteration_}")                     # Report the winning tree count chosen by early stopping
    val_prob = model.predict_proba(X_val)[:, 1]                           # Predicted fraud probabilities on validation rows
    evaluate_predictions("LightGBM (val)", val_df, val_prob, threshold=0.5) # Print validation benchmark at default 0.50 cutoff
    return model, cat_dtypes, val_prob                                    # Return trained model, category vocab, and val probabilities


# ==============================================================================
# Cost-Sensitive Threshold Tuning
# Finds the probability cutoff on validation that minimizes expected dollar loss.
# ==============================================================================
def find_optimal_threshold(val_df: pd.DataFrame, val_prob: np.ndarray) -> tuple[float, float]:
    """Sweep thresholds on validation set to minimize total expected dollar loss."""
    y_true = val_df[TARGET].to_numpy()                                    # Ground-truth validation labels
    amt = val_df["amt"].to_numpy()                                        # Validation transaction dollar amounts

    thresholds = np.linspace(0.01, 0.99, 99)                              # Candidate cutoffs: 0.01, 0.02, ..., 0.99

    losses = [compute_dollar_loss(y_true, val_prob, amt, threshold=t) for t in thresholds] # Compute dollar loss at each cutoff
    best_idx = int(np.argmin(losses))                                     # Index of the threshold with the lowest validation dollar loss
    return (float(thresholds[best_idx]), float(losses[best_idx]))         # Return (best_threshold, lowest_val_loss)


# ==============================================================================
# Artifact Persistence
# Saves the model and JSON metadata so SHAP and FastAPI match training exactly.
# ==============================================================================
def save_artifacts(
    model: lgb.LGBMClassifier,                                            # Trained LightGBM classifier to serialize
    cat_dtypes: dict[str, pd.CategoricalDtype],                           # Exact training category mappings
    best_threshold: float,                                                # Cost-optimal decision threshold tuned on val
) -> None:
    """Save trained model + JSON metadata so SHAP (Phase 4) and FastAPI (Phase 5) stay in sync."""
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)                      # Ensure artifacts/ directory exists
    joblib.dump(model, ARTIFACTS_DIR / "lgbm_model.joblib")               # Save trained model binary with joblib

    # Store contract metadata so inference reproduces exact feature order, vocab, and threshold
    metadata = {
        "best_threshold": best_threshold,                                 # Decision cutoff tuned on validation dollar loss
        "numeric_features": NUMERIC_FEATURES,                             # Exact ordered list of 12 numeric features
        "categorical_features": CATEGORICAL_FEATURES,                     # Exact ordered list of 3 categorical features
        "cat_categories": {col: dtype.categories.tolist() for col, dtype in cat_dtypes.items()}, # JSON-safe category vocab lists
        "fn_fee": FN_FEE,                                                 # Chargeback/ops fee used in cost evaluation
        "fp_cost": FP_COST,                                               # False-alarm friction cost used in cost evaluation
    }
    (ARTIFACTS_DIR / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8") # Write pretty-printed JSON metadata
    print(f"\nSaved model and metadata to {ARTIFACTS_DIR}/")


# ==============================================================================
# Entrypoint
# Loads Parquet splits, compares LogReg vs LightGBM, tunes threshold, saves artifacts.
# ==============================================================================
def main() -> None:
    train_df = pd.read_parquet(DATA_DIR / "train.parquet")                # Load training split (2019-01 to 2020-02)
    val_df = pd.read_parquet(DATA_DIR / "val.parquet")                    # Load validation split (2020-03 to 2020-06-21)
    train_baseline(train_df, val_df)                                      # Run simple Logistic Regression baseline for comparison

    model, cat_dtypes, val_prob = train_lightgbm(train_df, val_df)        # Train LightGBM with early stopping on val PR-AUC

    # Tune decision threshold strictly on validation set (never peek at test!)
    best_threshold, _ = find_optimal_threshold(val_df, val_prob)
    print(f"\nOptimal validation threshold: {best_threshold:.2f}")
    evaluate_predictions("LightGBM (val, tuned)", val_df, val_prob, threshold=best_threshold)

    # Final untouched holdout evaluation on test.parquet (2020-06-21 to 2020-12-31)
    test_df = pd.read_parquet(DATA_DIR / "test.parquet")                  # Load untouched future test split
    X_test, _ = prepare_lgb_data(test_df, cat_dtypes=cat_dtypes)          # Format test with train-only category vocabulary
    test_prob = model.predict_proba(X_test)[:, 1]                         # Generate fraud probabilities on test rows
    evaluate_predictions("LightGBM (test @ 0.50)", test_df, test_prob, threshold=0.50) # Report test metrics at default cutoff
    evaluate_predictions("LightGBM (test, tuned)", test_df, test_prob, threshold=best_threshold) # Report test metrics at val-tuned cutoff

    save_artifacts(model, cat_dtypes, best_threshold)                     # Persist trained model and metadata for SHAP + FastAPI


if __name__ == "__main__":                                                # Only run main() when executed directly (`python -m src.train`)
    main()