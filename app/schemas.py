# app/schemas.py
# Request and response schemas for the RedFlag FastAPI service.
# Pydantic validates incoming JSON types and bounds automatically (returning HTTP 422 on bad input)
# and guarantees every response follows a consistent structure.

# Restricts string fields like `direction` to a fixed set of allowed values
from typing import Literal
# BaseModel defines validated data schemas; Field attaches numeric constraints (ge/le)
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Status payload returned by GET /health for uptime and readiness checks."""
    status: str
    model_loaded: bool
    threshold: float


class TransactionRequest(BaseModel):
    """Input payload for POST /predict matching the 15 features used in training."""

    # Core numeric transaction and cardholder features (required, non-negative/bounded)
    amt: float = Field(..., ge=0.0)
    city_pop: int = Field(..., ge=0)
    tx_hour: int = Field(..., ge=0, le=23)
    tx_dayofweek: int = Field(..., ge=0, le=6)
    is_late_night: int = Field(..., ge=0, le=1)
    age_years: int = Field(..., ge=0, le=120)
    dist_home_merch_km: float = Field(..., ge=0.0)
    txn_count_24h: int = Field(..., ge=0)
    amt_sum_24h: float = Field(..., ge=0.0)

    # Optional rolling-history features: None for cold-start cards with no prior swipes
    secs_since_last_txn: float | None = Field(default=None, ge=0.0)
    avg_amt_30d: float | None = Field(default=None, ge=0.0)
    amt_to_avg_30d_ratio: float | None = Field(default=None, ge=0.0)

    # Categorical features encoded using the training vocabulary from metadata.json
    category: str
    merchant: str
    gender: str


class ShapReason(BaseModel):
    """One feature's SHAP contribution toward a single transaction's fraud score."""
    feature: str
    value: float | int | str | None
    shap_impact: float
    direction: Literal["increases_risk", "decreases_risk"]


class PredictionResponse(BaseModel):
    """Output payload returned by POST /predict with score, decision, and top SHAP reasons."""
    fraud_probability: float = Field(..., ge=0.0, le=1.0)
    is_fraud_flagged: bool
    threshold: float
    top_reasons: list[ShapReason]
