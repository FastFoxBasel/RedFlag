# app/main.py
# FastAPI inference service for RedFlag.
# Exposes GET /health for readiness checks and POST /predict for real-time fraud scoring
# with per-transaction SHAP reason codes.

# Builds a 1-row DataFrame from validated JSON payloads to match training input shape
import pandas as pd
# Enables the lifespan context manager for one-time startup/shutdown logic
from contextlib import asynccontextmanager
# Cross-platform path handling for optional built game assets
from pathlib import Path
# FastAPI web framework for routing, validation, and automatic Swagger docs (/docs)
from fastapi import FastAPI
# Allow local Vite dev/preview origins to call the API during game development
from fastapi.middleware.cors import CORSMiddleware
# Serve the built RedFlag 3D frontend (game/dist) directly from FastAPI when present
from fastapi.staticfiles import StaticFiles
# Shared request/response contracts (validates inputs and outputs automatically)
from app.schemas import HealthResponse, PredictionResponse, TransactionRequest
# Reuse the exact artifact loader, feature formatter, and SHAP explainer from Phase 4
from src.explain import explain_transaction, format_features, load_artifacts


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load the model, metadata, category vocab, and SHAP explainer once at startup."""
    model, metadata, cat_dtypes, explainer = load_artifacts()
    app.state.model = model
    app.state.metadata = metadata
    app.state.cat_dtypes = cat_dtypes
    app.state.explainer = explainer
    yield
    # Clean up model reference on graceful shutdown
    app.state.model = None


# Create the FastAPI application; title and version appear in the /docs UI
app = FastAPI(title="RedFlag Fraud Scoring API", version="0.1.0", lifespan=lifespan)

# Allow local Vite dev and preview servers to talk to the API directly
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    """Lightweight readiness probe confirming the API and model are loaded."""
    return HealthResponse(
        status="ok",
        model_loaded=app.state.model is not None,
        threshold=float(app.state.metadata["best_threshold"]),
    )


@app.post("/predict", response_model=PredictionResponse)
def predict(payload: TransactionRequest) -> PredictionResponse:
    """Score one validated transaction and return its fraud probability plus top-3 SHAP reasons."""
    # Convert the validated Pydantic object into a 1-row DataFrame
    row_df = pd.DataFrame([payload.model_dump()])
    X = format_features(row_df, app.state.metadata, app.state.cat_dtypes)

    # Extract positive-class (fraud) probability for row 0
    prob = float(app.state.model.predict_proba(X)[0, 1])
    threshold = float(app.state.metadata["best_threshold"])
    is_flagged = bool(prob >= threshold)

    # Compute the top-3 features pushing this prediction up or down
    reasons = explain_transaction(
        row_df,
        app.state.metadata,
        app.state.cat_dtypes,
        app.state.explainer,
        top_k=3,
    )

    return PredictionResponse(
        fraud_probability=round(prob, 6),
        is_fraud_flagged=is_flagged,
        threshold=threshold,
        top_reasons=reasons,
    )


# Mount built RedFlag 3D game assets AFTER API routes so /health, /predict, and /docs keep priority
GAME_DIST_DIR = Path("game/dist")
if GAME_DIST_DIR.is_dir():
    app.mount("/", StaticFiles(directory=GAME_DIST_DIR, html=True), name="game")
