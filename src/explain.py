# src/explain.py
# Loads the saved LightGBM model and metadata from artifacts/ to provide:
#   1. Global SHAP feature importance audit on a sample of val.parquet
#   2. Local top-3 SHAP reason codes for any single transaction (reused by FastAPI)

# Read saved JSON metadata (threshold, feature order, category vocab)
import json
# Load the serialized LightGBM model artifact
import joblib
# Vectorized array math for SHAP values and absolute-value aggregation
import numpy as np
# DataFrame operations for categorical casting and sorting explanations
import pandas as pd
# TreeExplainer computes fast, exact Shapley values for tree models
import shap
# Cross-platform file paths
from pathlib import Path

ARTIFACTS_DIR = Path("artifacts")
DATA_DIR = Path("data/processed")


def load_artifacts():
    """Load the model, metadata, exact training category dtypes, and SHAP explainer."""
    model = joblib.load(ARTIFACTS_DIR / "lgbm_model.joblib")
    with open(ARTIFACTS_DIR / "metadata.json", "r") as f:
        metadata = json.load(f)

    # Rebuild the exact category vocabulary used during training so integer codes match
    cat_dtypes = {
        col: pd.CategoricalDtype(categories=cats)
        for col, cats in metadata["cat_categories"].items()
    }
    explainer = shap.TreeExplainer(model)
    return model, metadata, cat_dtypes, explainer


def format_features(df, metadata, cat_dtypes):
    """Select features in training order and apply the saved categorical dtypes."""
    X = df[metadata["numeric_features"] + metadata["categorical_features"]].copy()
    # Coerce object-typed numeric columns (e.g., single-row cold-start None values) to float64 NaN for LightGBM
    for col in metadata["numeric_features"]:
        if pd.api.types.is_object_dtype(X[col]):
            X[col] = pd.to_numeric(X[col], errors="coerce").astype("float64")
    for col in metadata["categorical_features"]:
        X[col] = X[col].astype(cat_dtypes[col])
    return X


def extract_positive_shap(explainer, X):
    """Return positive-class (fraud) SHAP values across shap library versions."""
    shap_vals = explainer.shap_values(X)
    # Older/newer shap versions return either [class_0, class_1] or a single 2D array
    if isinstance(shap_vals, list):
        return np.asarray(shap_vals[1])
    return np.asarray(shap_vals)


def explain_transaction(row_df, metadata, cat_dtypes, explainer, top_k=3):
    """Return the top-k SHAP feature contributions for a single transaction row."""
    X = format_features(row_df, metadata, cat_dtypes)
    shap_values = extract_positive_shap(explainer, X)[0]

    shap_df = pd.DataFrame({
        "feature": X.columns,
        "value": X.iloc[0].values,
        "shap_impact": shap_values,
        "direction": np.where(shap_values > 0, "increases_risk", "decreases_risk"),
    })

    # Rank by absolute magnitude so strong risk-lowering features also appear when relevant
    top_reasons = (
        shap_df.reindex(shap_df["shap_impact"].abs().sort_values(ascending=False).index)
        .head(top_k)
        .copy()
    )

    # Convert NumPy scalars to native Python types and NaN to None so JSON serialization succeeds
    top_reasons["value"] = top_reasons["value"].apply(
        lambda x: None if pd.isna(x) else (x.item() if isinstance(x, np.generic) else x)
    )
    top_reasons["shap_impact"] = (
        top_reasons["shap_impact"]
        .apply(lambda x: None if pd.isna(x) else (x.item() if isinstance(x, np.generic) else x))
        .round(4)
    )
    top_reasons["direction"] = top_reasons["direction"].apply(
        lambda x: None if pd.isna(x) else (x.item() if isinstance(x, np.generic) else x)
    )
    return top_reasons.to_dict(orient="records")


def run_global_audit(sample_size=5000):
    """Print global mean(|SHAP|) importance and a local explanation spot-check on val."""
    model, metadata, cat_dtypes, explainer = load_artifacts()
    val_df = pd.read_parquet(DATA_DIR / "val.parquet")

    # Sample rows so TreeExplainer finishes in ~2 seconds rather than scanning all 271K rows
    sample_df = val_df.sample(n=min(sample_size, len(val_df)), random_state=42)
    X_sample = format_features(sample_df, metadata, cat_dtypes)
    shap_values_sample = extract_positive_shap(explainer, X_sample)

    # Average absolute SHAP values so positive and negative pushes don't cancel out
    mean_abs_shap = np.mean(np.abs(shap_values_sample), axis=0)
    feature_importance_df = pd.DataFrame({
        "feature": X_sample.columns,
        "mean_abs_shap": mean_abs_shap,
    }).sort_values(by="mean_abs_shap", ascending=False)

    print("Global SHAP Feature Importance Audit:")
    print(feature_importance_df.to_string(index=False))

    # Smoke-test explain_transaction() on the highest-risk transaction in the sample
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


if __name__ == "__main__":
    run_global_audit()
