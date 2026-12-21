# RedFlag — Real-Time Credit Card Fraud Scoring

![Python 3.12](https://img.shields.io/badge/python-3.12-blue)
![FastAPI](https://img.shields.io/badge/FastAPI-serving-009688)
![LightGBM](https://img.shields.io/badge/LightGBM-PR--AUC%200.958-2e7d32)
![Docker](https://img.shields.io/badge/Docker-ready-2496ed)

**RedFlag scores incoming credit card transactions in real time under asymmetric financial cost (`amt + $25` per missed fraud vs. `$10` per false decline) using leak-free DuckDB temporal features, a cost-tuned LightGBM classifier, and per-transaction SHAP reason codes served via FastAPI and Docker.**

> **Headline result:** On the untouched chronological test set (`555,719` transactions), the validation-tuned LightGBM model reduces fraud losses by **97.5%** (**$30,219** vs. **$1,186,950** for doing nothing) — saving **$44,356** more than using the default `0.50` threshold.

![RedFlag 3D Heist Game + Live FastAPI/SHAP Demo](docs/demo.gif)

*Live walkthrough of the integrated **RedFlag 3D** game (`game/`) — Title → 3rd-person city → 1st-person street view → FastAPI Swagger UI (`/docs`). Every in-game store swipe calls `POST /predict` against the live LightGBM + SHAP model.*

---

## Architecture

```mermaid
flowchart LR
    subgraph Offline["Offline Training Pipeline"]
        A["Raw CSVs (Sparkov)"] --> B["DuckDB SQL (3 CTEs)"]
        B --> C["Parquet Splits (train / val / test)"]
        C --> D["LightGBM + Cost Threshold Tuning"]
        D --> E["Artifacts (lgbm_model.joblib, metadata.json)"]
    end

    subgraph Online["Online Serving & Interactive Demo"]
        E --> F["FastAPI (/health, /predict + SHAP)"]
        F --> G["Docker Image (redflag-api)"]
        F --> H["3D Heist Game (game/ -> game/dist)"]
    end
```

---

## Problem & Business Cost Contract

Fraud is heavily imbalanced (~0.5% positive rate). Accuracy and even ROC-AUC can look impressive on models that miss expensive fraud or drown operations in false alerts. RedFlag optimizes for **PR-AUC** (ranking quality on the minority class) and **real dollar loss**:

| Error Type | Business Event | Cost Formula |
| :--- | :--- | :--- |
| **False Negative (FN)** | Missed fraud (chargeback + ops overhead) | `amt + $25` |
| **False Positive (FP)** | False decline / manual review friction | `$10` |

Because a missed fraud typically costs an order of magnitude more than a false review (median fraud is `$396` vs. `$47` for legitimate transactions), the optimal decision threshold is **far below `0.50`**.

---

## Evaluation & Metrics

| Model | Split | PR-AUC | ROC-AUC | Threshold | Fraud Loss | Saved vs. Do-Nothing |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| Logistic Regression baseline | val | 0.4291 | 0.9817 | 0.50 | $158,076 | 82.3% |
| LightGBM (`best_iter=340`) | val | 0.9766 | 0.9996 | 0.50 | $53,314 | 94.0% |
| **LightGBM (`best_iter=340`)** | **val** | **0.9766** | **0.9996** | **0.02 (tuned)** | **$14,584** | **98.4%** |
| LightGBM (`best_iter=340`) | test | 0.9576 | 0.9986 | 0.50 | $74,575 | 93.7% |
| **LightGBM (`best_iter=340`)** | **test** | **0.9576** | **0.9986** | **0.02 (val-tuned)** | **$30,219** | **97.5%** |

*Do-nothing baseline loss: **$893,895** on `val`, **$1,186,950** on `test`.*

- Early stopping selected `best_iter = 340` on `val`.
- The decision threshold (`0.02`) was tuned on **`val` only**; the `test` set remained untouched until final reporting.
- Moving from `0.50` → `0.02` saves an extra **$44,356** on `test` because a missed fraud (`amt + $25`) costs much more than a false decline (`$10`).

---

## Dataset & Chronological Splits

Source: **Sparkov** ([Credit Card Transactions Fraud Detection Dataset](https://www.kaggle.com/datasets/kartik2112/fraud-detection) on Kaggle by `kartik2112`).

- `fraudTrain.csv`: `1,296,675` rows (`2019-01-01 00:00:18` to `2020-06-21 12:13:37`, `7,506` frauds, `0.579%`)
- `fraudTest.csv`: `555,719` rows (`2020-06-21 12:14:25` to `2020-12-31 23:59:34`, `2,145` frauds, `0.386%`)

| Split | Date Range | Rows | Fraud Rate | Purpose |
| :--- | :--- | ---: | ---: | :--- |
| **train** | `2019-01-01` → `2020-02-28` | 1,024,843 | 0.576% | Model fitting & category vocabulary |
| **val** | `2020-03-01` → `2020-06-21 12:13:37` | 271,832 | 0.591% | Early stopping & cost-threshold tuning |
| **test** | `2020-06-21 12:14:25` → `2020-12-31` | 555,719 | 0.386% | Untouched final evaluation |

---

## Temporal Leakage Prevention

Random splits leak future card behavior into training and inflate offline metrics. RedFlag enforces leak-free engineering at every step:

1. **Strict chronological split:** Zero timestamp overlap across splits (48-second gap between `fraudTrain` and `fraudTest`).
2. **Strictly backward-looking rolling windows:** Computed per card in DuckDB (`sql/build_features.sql`) with `1 PRECEDING` so a transaction never sees itself or any future swipe:
   ```sql
   SUM(amt) OVER (
       PARTITION BY cc_num
       ORDER BY trans_ts
       RANGE BETWEEN INTERVAL 24 HOURS PRECEDING AND INTERVAL 1 SECOND PRECEDING
   ) AS amt_sum_24h
   ```
   *(Exact window bounds live in `sql/build_features.sql`.)*
3. **Continuous history via `UNION ALL`:** Splits are stacked chronologically before computing windows so card history carries forward across split boundaries—mirroring production, where past swipes are known at scoring time.
4. **PII & identifier removal:** `cc_num`, `trans_num`, `first`, `last`, `street`, `dob`, `unix_time`, and `split` are dropped before modeling.
5. **Train-only categorical vocabulary:** `pd.CategoricalDtype` categories are fit strictly on `train` and persisted in `artifacts/metadata.json`.
6. **Cold-start handling:** `98.27%` of test transactions belong to returning cards, while `16` brand-new cards appear in `test`. Three rolling-history features are intentionally nullable (`NaN`) for cold-start cards.
7. **SHAP leakage audit:** Global SHAP importance confirmed no proxy ID or future-leaking feature dominates predictions.

---

## Features (15 Total)

| Group | Features | Type | Nullable (Cold-Start) |
| :--- | :--- | :--- | :--- |
| **Transaction** | `amt` | Numeric | No |
| **Time** | `tx_hour`, `tx_dayofweek`, `is_late_night` | Numeric | No |
| **Customer** | `age_years`, `city_pop` | Numeric | No |
| **Geo** | `dist_home_merch_km` | Numeric | No |
| **Velocity / Rolling** | `txn_count_24h`, `amt_sum_24h` | Numeric | No |
| **Rolling History** | `secs_since_last_txn`, `avg_amt_30d`, `amt_to_avg_30d_ratio` | Numeric | **Yes** |
| **Categorical** | `category`, `merchant`, `gender` | Categorical | No |

---

## Explainability (SHAP)

Global `mean(|SHAP|)` feature importance on a validation sample confirms the model relies on sensible behavioral and transaction signals:

| Feature | Mean \|SHAP\| |
| :--- | ---: |
| `amt` | 0.893 |
| `amt_sum_24h` | 0.739 |
| `category` | 0.528 |
| `is_late_night` | 0.475 |
| `merchant` | 0.462 |
| `txn_count_24h` | 0.360 |
| `secs_since_last_txn` | 0.276 |

High spend amounts, 24-hour spending spikes, merchant/category risk, late-night timing, and unusual inter-transaction gaps drive predictions—with no signs of target or temporal leakage. At serving time, every `POST /predict` response includes the **top-3 per-transaction SHAP reason codes** (`feature`, `value`, `shap_impact`, `direction`) to support fraud analyst review and adverse-action style explanations.

---

## Clean-Clone Quickstart (Docker & Local)

### 1. Clean-Clone → Docker Run (API Only)

`artifacts/` is gitignored to keep the repo lightweight, so train locally once after downloading the Sparkov CSVs into `data/raw/`, then build and run the container:

```bash
git clone https://github.com/FastFoxBasel/RedFlag.git
cd RedFlag
uv sync
# Place Kaggle fraudTrain.csv and fraudTest.csv into data/raw/
uv run python -m src.features && uv run python -m src.train
docker build -t redflag-api . && docker run -d --name redflag -p 8000:8000 redflag-api
```

Verify with `http://localhost:8000/health` or explore Swagger UI at `http://localhost:8000/docs`. Stop and clean up with `docker stop redflag && docker rm redflag`.

*(On Windows PowerShell 5.1, replace `&&` with `;`.)*

### 2. Run Locally with the Interactive 3D Game

Build the React + Three.js frontend once, then serve **both** the API and the game on `http://localhost:8000/`:

```powershell
# Terminal / setup (one-time frontend build)
Set-Location game; npm install; npm run build; Set-Location ..

# Serve API + 3D game together on :8000
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open **http://localhost:8000/** to play **RedFlag 3D** (powered live by `/predict`; falls back gracefully to a calibrated JS mirror if the API is offline).

### 3. Run Automated Tests

```bash
uv run pytest -v
```

Runs **6 automated tests**:
- Data pipeline tests (`tests/test_features.py`): Parquet existence, strict `trans_ts` temporal ordering, schema/leakage/NULL checks.
- API tests (`tests/test_api.py`): `GET /health`, valid cold-start `POST /predict`, and HTTP `422` validation rejection.

---

## API

Interactive OpenAPI / Swagger documentation is auto-generated at **`http://localhost:8000/docs`**. Invalid inputs (e.g., negative `amt` or `tx_hour > 23`) are rejected automatically by Pydantic with **HTTP `422`** before reaching the model.

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Readiness probe reporting service status, model load state, and active threshold |
| `POST` | `/predict` | Scores one transaction (supports cold-start `null` history) and returns top-3 SHAP reasons |

### Example Request (`POST /predict` — Cold-Start Card)

```bash
curl.exe -X POST http://localhost:8000/predict \
  -H "Content-Type: application/json" \
  -d '{
    "amt": 250.0,
    "city_pop": 45000,
    "tx_hour": 23,
    "tx_dayofweek": 5,
    "is_late_night": 1,
    "age_years": 34,
    "dist_home_merch_km": 12.5,
    "txn_count_24h": 0,
    "amt_sum_24h": 0.0,
    "secs_since_last_txn": null,
    "avg_amt_30d": null,
    "amt_to_avg_30d_ratio": null,
    "category": "grocery_pos",
    "merchant": "fraud_Rippin, Kub and Mann",
    "gender": "M"
  }'
```

### Example Response (From Running Docker Container)

```json
{
  "fraud_probability": 0.975626,
  "is_fraud_flagged": true,
  "threshold": 0.02,
  "top_reasons": [
    {
      "feature": "amt",
      "value": 250.0,
      "shap_impact": 7.6833,
      "direction": "increases_risk"
    },
    {
      "feature": "category",
      "value": "grocery_pos",
      "shap_impact": 3.3948,
      "direction": "increases_risk"
    },
    {
      "feature": "avg_amt_30d",
      "value": null,
      "shap_impact": 2.5829,
      "direction": "increases_risk"
    }
  ]
}
```

---

## Known Failure Modes & Limitations

- **Synthetic dataset quirks:** Sparkov exhibits sharp synthetic decision boundaries (e.g., `grocery_pos` fraud probability spikes abruptly above `~$270` even during daytime, and merchant names carry `fraud_` prefixes). Absolute thresholds will not transfer directly to real bank traffic without retraining on real chargebacks.
- **Cold-start & unseen-category sensitivity:** Brand-new cards (`avg_amt_30d = null`) receive conservative, higher fraud scores on medium/large purchases; unseen `merchant` strings map to `NaN` in LightGBM's train-only `CategoricalDtype`.
- **Caller-supplied rolling features:** `txn_count_24h`, `amt_sum_24h`, `secs_since_last_txn`, and `avg_amt_30d` are passed in by the API client rather than read from an online feature store (e.g., Redis/Feast). Any mismatch between client-side aggregation and `sql/build_features.sql` causes training-serving skew.
- **Low-threshold false positives (`0.02`):** Minimizing dollar loss under `amt + $25` FN vs. `$10` FP intentionally increases friction on legitimate late-night, high-ticket, or sudden-burst transactions.
- **Concept drift & delayed labels:** Chargebacks arrive days or weeks after authorization. Without automated drift monitoring (e.g., Evidently) or scheduled retraining, performance will degrade over time.
- **Gitignored artifacts on clean clone:** `artifacts/lgbm_model.joblib` and `artifacts/metadata.json` are not checked into Git, so `docker build` requires running `src.features` and `src.train` first.

---

## Project Structure

```text
RedFlag/
├── app/
│   ├── main.py              # FastAPI app, CORS, lifespan loader, /health, /predict & static game mount
│   └── schemas.py           # Pydantic request/response contracts
├── src/
│   ├── features.py          # Executes DuckDB SQL pipeline -> Parquet splits
│   ├── train.py             # LogReg baseline, LightGBM training, cost-threshold tuning
│   └── explain.py           # Shared format_features(), SHAP audit & reason codes
├── sql/
│   └── build_features.sql   # 3-CTE leak-free temporal feature engineering SQL
├── game/                    # Interactive React + Three.js 3D heist game calling live /predict
├── docs/
│   └── demo.gif             # Animated demo of RedFlag 3D + Swagger UI
├── notebooks/
│   └── 01_eda.ipynb         # DuckDB exploratory data analysis
├── tests/
│   ├── test_features.py     # Feature & temporal integrity tests
│   └── test_api.py          # FastAPI endpoint & validation tests
├── artifacts/               # Gitignored model & metadata (baked into Docker image)
├── data/                    # Gitignored raw CSVs & processed Parquet files
├── Dockerfile               # python:3.12-slim + libgomp1 + uv layer-cached image
├── .dockerignore            # Keeps build context lean (keeps artifacts/)
├── pyproject.toml           # Project dependencies & pytest config
└── uv.lock                  # Reproducible dependency lockfile
```

---

## Future Work

- **Experiment tracking & tuning:** Add MLflow for run/artifact versioning and Optuna for hyperparameter search.
- **Drift & performance monitoring:** Track input/prediction drift and delayed label performance with Evidently.
- **Online feature store:** Compute real-time per-card rolling windows (`24h`, `30d`) in Redis or Feast to eliminate caller-side skew.
- **Leaner, hardened container:** Move EDA/training packages (`duckdb`, `matplotlib`, `seaborn`, `scikit-learn`) out of serving dependencies and run as a non-root user.
- **CI pipeline:** Add GitHub Actions to run `uv run pytest`, `game` TypeScript/Vite checks, and `docker build` on every pull request.
