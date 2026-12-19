# src/explain.py
# Loads the trained LightGBM model and metadata from artifacts/ to provide:
#   1. Global SHAP feature importance audit on a sample of val.parquet
#   2. Local top-3 SHAP reason codes for any single transaction (reused by FastAPI in Phase 5)

# Imports: json, pathlib.Path, joblib, numpy, pandas, shap
import json
import joblib
import numpy as np
import pandas as pd
import shap
from pathlib import Path
# Constants: ARTIFACTS_DIR = Path("artifacts"), DATA_DIR = Path("data/processed")
ARTIFACTS_DIR = Path("artifacts")
DATA_DIR = Path("data/processed")
# Function: load_artifacts() -> tuple of (model, metadata_dict, cat_dtypes_dict, explainer)
#   - Load lgbm_model.joblib and metadata.json from ARTIFACTS_DIR
#   - Rebuild pd.CategoricalDtype(categories=cats) for each column in metadata["cat_categories"]
#   - Create shap.TreeExplainer(model)
def load_artifacts():
    model = joblib.load(ARTIFACTS_DIR / "lgbm_model.joblib")
    with open(ARTIFACTS_DIR / "metadata.json", "r") as f:
        metadata = json.load(f)
    cat_dtypes = {col: pd.CategoricalDtype(categories=cats) for col, cats in metadata["cat_categories"].items()}
    explainer = shap.TreeExplainer(model)
    return model, metadata, cat_dtypes, explainer

# Function: format_features(df, metadata, cat_dtypes) -> pd.DataFrame
#   - Select numeric_features + categorical_features in exact training order (make a .copy())
#   - IMPORTANT: Cast each categorical column with `X[col] = X[col].astype(cat_dtypes[col])`
#     Do NOT call `.astype("category")` directly — single-row inference must reuse the exact
#     training category vocabulary from metadata.json so LightGBM category codes match training!
def format_features(df, metadata, cat_dtypes):
    X = df[metadata["numeric_features"] + metadata["categorical_features"]].copy()
    for col in metadata["categorical_features"]:
        X[col] = X[col].astype(cat_dtypes[col])
    return X

# Function: extract_positive_shap(explainer, X) -> np.ndarray
#   - Call shap_vals = explainer.shap_values(X)
#   - IMPORTANT: Different shap versions return either a list `[class_0, class_1]` or a single 2D array
#     for binary LightGBM. Always check `if isinstance(shap_vals, list): return np.asarray(shap_vals[1])`
#     else `return np.asarray(shap_vals)` to avoid index crashes.
def extract_positive_shap(explainer, X):
    shap_vals = explainer.shap_values(X)
    if isinstance(shap_vals, list):
        return np.asarray(shap_vals[1])
    else:
        return np.asarray(shap_vals)
# Function: explain_transaction(row_df, metadata, cat_dtypes, explainer, top_k=3) -> list[dict]
#   - Format single-row DataFrame with format_features()
#   - Compute positive-class SHAP values via extract_positive_shap() and take row 0 (1D array of length 15)
#   - Sort features by abs(shap_value) descending and take top_k
#   - Convert NumPy scalars to native Python types (float/str/None) so output is JSON-serializable for FastAPI
#   - Return list of dicts: {"feature", "value", "shap_impact", "direction" ("increases_risk" or "decreases_risk")}
def explain_transaction(row_df, metadata, cat_dtypes, explainer, top_k=3):
    X = format_features(row_df, metadata, cat_dtypes)
    shap_values = extract_positive_shap(explainer, X)[0]
    feature_names = X.columns
    shap_df = pd.DataFrame({
        "feature": feature_names,
        "value": X.iloc[0].values,
        "shap_impact": shap_values,
        "direction": np.where(shap_values > 0, "increases_risk", "decreases_risk")
    })
    top_reasons = shap_df.reindex(shap_df.shap_impact.abs().sort_values(ascending=False).index).head(top_k)
    # Convert NumPy scalars to native Python types for JSON serialization
    # Convert missing values to None for JSON serialization
    top_reasons["value"] = top_reasons["value"].apply(lambda x: None if pd.isna(x) else (x.item() if isinstance(x, np.generic) else x))
    top_reasons["shap_impact"] = top_reasons["shap_impact"].apply(lambda x: None if pd.isna(x) else (x.item() if isinstance(x, np.generic) else x)).round(4)
    top_reasons["direction"] = top_reasons["direction"].apply(lambda x: None if pd.isna(x) else (x.item() if isinstance(x, np.generic) else x))
    return top_reasons.to_dict(orient="records")

# Function: run_global_audit(sample_size=5000) -> None
#   - Load artifacts and read data/processed/val.parquet
#   - IMPORTANT: Sample `min(sample_size, len(val_df))` rows with `random_state=42` so SHAP runs in ~2 seconds
#     (do NOT run TreeExplainer over all 271K rows)
#   - Format sample with format_features(), compute mean(abs(shap_values)) per feature, and print sorted table
#   - Also pick the highest-predicted-probability row in the sample (`model.predict_proba(X)[:, 1].argmax()`)
#     and print its predicted probability + top-3 local reasons from explain_transaction()
def run_global_audit(sample_size=5000):
    model, metadata, cat_dtypes, explainer = load_artifacts()
    val_df = pd.read_parquet(DATA_DIR / "val.parquet")
    sample_df = val_df.sample(n=min(sample_size, len(val_df)), random_state=42)
    X_sample = format_features(sample_df, metadata, cat_dtypes)
    shap_values_sample = extract_positive_shap(explainer, X_sample)
    mean_abs_shap = np.mean(np.abs(shap_values_sample), axis=0)
    feature_importance_df = pd.DataFrame({
        "feature": X_sample.columns,
        "mean_abs_shap": mean_abs_shap
    }).sort_values(by="mean_abs_shap", ascending=False)
    print("Global SHAP Feature Importance Audit:")
    print(feature_importance_df.to_string(index=False))
    
    # Local explanation for the highest predicted probability transaction in the sample
    probs = model.predict_proba(X_sample)[:, 1]
    highest_prob_idx = probs.argmax()
    highest_prob_row = sample_df.iloc[[highest_prob_idx]]
    predicted_prob = probs[highest_prob_idx]
    local_reasons = explain_transaction(highest_prob_row, metadata, cat_dtypes, explainer)
    
    print("\nLocal Explanation for Transaction with Highest Predicted Probability:")
    print(f"Predicted Probability: {predicted_prob:.4f}")
    print("Top-3 SHAP Reason Codes:")
    for reason in local_reasons:
        print(reason)
# Main entrypoint: if __name__ == "__main__", call run_global_audit()
if __name__ == "__main__":
    run_global_audit()