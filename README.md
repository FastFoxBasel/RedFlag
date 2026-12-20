# RedFlag — Real-Time Credit Card Fraud Scoring

![Python 3.12](https://img.shields.io/badge/python-3.12-blue)
![FastAPI](https://img.shields.io/badge/FastAPI-serving-009688)

An end-to-end tabular ML and serving pipeline for credit card fraud detection built on the Sparkov dataset: **DuckDB SQL features → LightGBM → cost-tuned threshold → SHAP reason codes → FastAPI → Docker**.

> **Headline result:** On the untouched chronological test set (`555,719` transactions), the validation-tuned LightGBM model reduces fraud losses by **97.5%** (**$30,219** vs. **$1,186,950** for doing nothing) — saving **$44,356** more than using the default `0.50` threshold.

---

## Problem & Business Cost Contract

Fraud is heavily imbalanced (~0.5% positive rate). Accuracy and even ROC-AUC can look impressive on models that miss expensive fraud or drown operations in false alerts. RedFlag optimizes for **PR-AUC** (ranking quality on the minority class) and **real dollar loss**:

| Error Type | Business Event | Cost Formula |
| :--- | :--- | :--- |
| **False Negative (FN)** | Missed fraud (chargeback + ops overhead) | `amt + $25` |
| **False Positive (FP)** | False decline / manual review friction | `$10` |

Because a missed fraud typically costs an order of magnitude more than a false review (median fraud is `$396` vs. `$47` for legitimate transactions), the optimal decision threshold is **far below `0.50`**.

---

## Architecture

```mermaid
flowchart LR
    A["Raw CSVs (Sparkov)"] --> B["DuckDB SQL (3 CTEs)"]
    B --> C["Parquet Splits (train / val / test)"]
    C --> D["LightGBM + Threshold Tuning"]
    D --> E["Artifacts (lgbm_model.joblib, metadata.json)"]
    E --> F["FastAPI (/health, /predict + SHAP)"]
    F --> G["Docker Image (redflag-api)"]
```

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

## Results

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

## API

Interactive OpenAPI / Swagger documentation is auto-generated at **`http://localhost:8000/docs`**. Invalid inputs (e.g., negative `amt` or `tx_hour > 23`) are rejected automatically by Pydantic with **HTTP `422`** before reaching the model.

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Readiness probe reporting service status, model load state, and active threshold |
| `POST` | `/predict` | Scores one transaction (supports cold-start `null` history) and returns top-3 SHAP reasons |

### Example Request (`POST /predict` — Cold-Start Card)

**Bash / `curl.exe`:**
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

**PowerShell:**
```powershell
$body = @{
  amt = 250.0; city_pop = 45000; tx_hour = 23; tx_dayofweek = 5; is_late_night = 1
  age_years = 34; dist_home_merch_km = 12.5; txn_count_24h = 0; amt_sum_24h = 0.0
  secs_since_last_txn = $null; avg_amt_30d = $null; amt_to_avg_30d_ratio = $null
  category = "grocery_pos"; merchant = "fraud_Rippin, Kub and Mann"; gender = "M"
} | ConvertTo-Json

Invoke-RestMethod -Method Post -Uri http://localhost:8000/predict -ContentType "application/json" -Body $body | ConvertTo-Json -Depth 5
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

## Quickstart

### Run Locally (with `uv`)

1. Install dependencies:
   ```bash
   uv sync
   ```
2. Download the Sparkov CSVs from Kaggle into `data/raw/fraudTrain.csv` and `data/raw/fraudTest.csv`.
3. Build leak-free features, train the model, and run the optional SHAP audit:
   ```bash
   uv run python -m src.features   # Runs sql/build_features.sql -> data/processed/{train,val,test}.parquet
   uv run python -m src.train      # Writes artifacts/lgbm_model.joblib + artifacts/metadata.json
   uv run python -m src.explain    # Optional global + local SHAP audit
   ```
4. Start the API:
   ```bash
   uv run uvicorn app.main:app --reload
   ```

### Run with Docker

> **Prerequisite:** Because `artifacts/` is gitignored, run the local training step above first so `artifacts/lgbm_model.joblib` and `artifacts/metadata.json` exist before building the image.

```bash
docker build -t redflag-api .
docker run -d --name redflag -p 8000:8000 redflag-api
```

Verify with `http://localhost:8000/health` or explore `http://localhost:8000/docs`. Stop and clean up with `docker stop redflag` and `docker rm redflag`.

### Run Tests

```bash
uv run pytest -v
```

Runs **6 automated tests**:
- Data pipeline tests (`tests/test_features.py`): Parquet existence, strict `trans_ts` temporal ordering, schema/leakage/NULL checks.
- API tests (`tests/test_api.py`): `GET /health`, valid cold-start `POST /predict`, and HTTP `422` validation rejection.

---

## Project Structure

```text
RedFlag/
├── app/
│   ├── main.py              # FastAPI app, lifespan artifact loader, /health & /predict
│   └── schemas.py           # Pydantic request/response contracts
├── src/
│   ├── features.py          # Executes DuckDB SQL pipeline -> Parquet splits
│   ├── train.py             # LogReg baseline, LightGBM training, cost-threshold tuning
│   └── explain.py           # Shared format_features(), SHAP audit & reason codes
├── sql/
│   └── build_features.sql   # 3-CTE leak-free temporal feature engineering SQL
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

## Key Design Decisions & Trade-Offs

- **DuckDB SQL over pandas for rolling windows:** Faster, lower-memory execution on 1.85M rows and explicit, auditable SQL window definitions.
- **LightGBM native categoricals:** Avoids high-cardinality one-hot explosion on `merchant` while preserving train-only category codes via `metadata.json`.
- **Cost-sensitive threshold (`0.02` vs. `0.50`):** Aligns the classifier decision boundary with asymmetric financial risk rather than arbitrary probability defaults.
- **Model baked into the Docker image:** Makes deployments immutable and self-contained (`image tag = model version`), simplifying rollbacks.
- **`uv` lockfile + Docker layer caching:** Installs pinned dependencies (`--frozen --no-dev`) before copying app code so code edits rebuild in seconds.
- **`python:3.12-slim` + `libgomp1`:** Smaller than full Python images while retaining `glibc` compatibility for `lightgbm`/`shap` wheels (unlike Alpine).

---

## Future Work

- **Experiment tracking & tuning:** Add MLflow for run/artifact versioning and Optuna for hyperparameter search.
- **Drift & performance monitoring:** Track input/prediction drift and delayed label performance with Evidently.
- **Online feature store:** Compute real-time per-card rolling windows (`24h`, `30d`) in Redis or Feast instead of passing precomputed values in the request payload.
- **Leaner, hardened container:** Move EDA/training packages (`duckdb`, `matplotlib`, `seaborn`, `scikit-learn`) out of serving dependencies and run as a non-root user.
- **CI pipeline:** Add GitHub Actions to run `uv run pytest` and `docker build` on every pull request.
