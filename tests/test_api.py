# tests/test_api.py
# Automated API tests for the RedFlag FastAPI service using FastAPI's TestClient.

# pytest test framework and fixture support
import pytest
# FastAPI's in-process HTTP test client (no separate uvicorn server needed)
from fastapi.testclient import TestClient

# FastAPI application instance under test
from app.main import app


@pytest.fixture(scope="module")
def client():
    """Start the app once per test module so lifespan loads model artifacts onto app.state."""
    # Using a `with` block is required so FastAPI runs its lifespan startup/shutdown hooks.
    with TestClient(app) as c:
        yield c


# Exact 15 fields matching TransactionRequest in app/schemas.py.
# The 3 rolling-window fields are None to verify cold-start card handling end-to-end.
VALID_PAYLOAD = {
    "amt": 250.0,
    "city_pop": 45000,
    "tx_hour": 23,
    "tx_dayofweek": 5,
    "is_late_night": 1,
    "age_years": 34,
    "dist_home_merch_km": 12.5,
    "txn_count_24h": 0,
    "amt_sum_24h": 0.0,
    "secs_since_last_txn": None,
    "avg_amt_30d": None,
    "amt_to_avg_30d_ratio": None,
    "category": "grocery_pos",
    "merchant": "fraud_Rippin, Kub and Mann",
    "gender": "M",
}


def test_health_endpoint(client):
    """Verify GET /health reports the service is up with the model and threshold loaded."""
    # Send an HTTP GET request to the readiness endpoint
    response = client.get("/health")
    assert response.status_code == 200

    # Parse JSON body and confirm the model loaded with a valid decision threshold
    data = response.json()
    assert data["status"] == "ok"
    assert data["model_loaded"] is True
    assert 0.0 < data["threshold"] < 1.0


def test_predict_valid_and_cold_start(client):
    """Verify POST /predict scores a valid cold-start payload and returns top-3 SHAP reasons."""
    # Send a valid transaction with NULL/None rolling history fields
    response = client.post("/predict", json=VALID_PAYLOAD)
    assert response.status_code == 200

    # Verify probability range, boolean flag type, and 3 returned SHAP reason objects
    data = response.json()
    assert 0.0 <= data["fraud_probability"] <= 1.0
    assert isinstance(data["is_fraud_flagged"], bool)
    assert len(data["top_reasons"]) == 3

    # Verify every SHAP reason matches the ShapReason response schema
    expected_keys = {"feature", "value", "shap_impact", "direction"}
    for reason in data["top_reasons"]:
        assert expected_keys.issubset(reason.keys())
        assert reason["direction"] in {"increases_risk", "decreases_risk"}


def test_predict_rejects_invalid_payload(client):
    """Verify Pydantic rejects out-of-bounds inputs with HTTP 422 before hitting the model."""
    # Copy the valid payload and violate two Field constraints (amt >= 0, 0 <= tx_hour <= 23)
    bad_payload = VALID_PAYLOAD.copy()
    bad_payload["amt"] = -50.0
    bad_payload["tx_hour"] = 99

    # FastAPI/Pydantic must return 422 Unprocessable Entity without running inference
    response = client.post("/predict", json=bad_payload)
    assert response.status_code == 422
