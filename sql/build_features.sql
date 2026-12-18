-- sql/build_features.sql
-- Phase 2 (Steps 2A + 2B-1): Temporal split + single-row base features.
-- Paths are relative to the project root (RedFlag/), where src/features.py will run.
WITH
    -- =========================================================================
    -- CTE #1: raw_events
    -- Loads both raw CSVs directly via DuckDB, drops PII/junk columns (first,
    -- last, street, row index), casts date/time strings to proper types, and
    -- assigns a strict chronological split ('train', 'val', or 'test') before
    -- stacking them into one timeline with UNION ALL so rolling windows in CTE #3
    -- can carry card history forward across splits without gaps.
    -- =========================================================================
    raw_events AS (
        SELECT
            -- Split fraudTrain.csv by date: before March 2020 is 'train', on/after is 'val'
            CASE
                WHEN CAST(trans_date_trans_time AS TIMESTAMP) < TIMESTAMP '2020-03-01 00:00:00' THEN 'train'
                ELSE 'val'
            END AS split,
            trans_num,                                          -- Unique transaction ID (used later for tie-breaking)
            cc_num,                                             -- Cardholder ID (used only to partition history windows)
            CAST(trans_date_trans_time AS TIMESTAMP) AS trans_ts, -- Convert text timestamp to real TIMESTAMP
            unix_time,                                          -- Transaction time in Unix seconds (for fast range windows)
            amt,                                                -- Transaction dollar amount
            category,                                           -- Merchant category (e.g., grocery_pos, shopping_net)
            merchant,                                           -- Merchant name
            gender,                                             -- Cardholder gender
            city_pop,                                           -- Population of cardholder's home city
            CAST(dob AS DATE) AS dob,                           -- Convert text birth date to DATE
            lat,                                                -- Cardholder home latitude
            long,                                               -- Cardholder home longitude
            merch_lat,                                          -- Merchant latitude
            merch_long,                                         -- Merchant longitude
            is_fraud                                            -- Target label: 1 = fraud, 0 = legitimate
        FROM
            'data/raw/fraudTrain.csv'                           -- Read raw training CSV directly
        UNION ALL                                               -- Stack test rows below train/val without slow deduplication
        SELECT
            'test' AS split,                                    -- Label every row from fraudTest.csv as 'test'
            trans_num,                                          -- Unique transaction ID
            cc_num,                                             -- Cardholder ID
            CAST(trans_date_trans_time AS TIMESTAMP) AS trans_ts, -- Convert text timestamp to real TIMESTAMP
            unix_time,                                          -- Transaction time in Unix seconds
            amt,                                                -- Transaction dollar amount
            category,                                           -- Merchant category
            merchant,                                           -- Merchant name
            gender,                                             -- Cardholder gender
            city_pop,                                           -- Population of cardholder's home city
            CAST(dob AS DATE) AS dob,                           -- Convert text birth date to DATE
            lat,                                                -- Cardholder home latitude
            long,                                               -- Cardholder home longitude
            merch_lat,                                          -- Merchant latitude
            merch_long,                                         -- Merchant longitude
            is_fraud                                            -- Target label: 1 = fraud, 0 = legitimate
        FROM
            'data/raw/fraudTest.csv'                            -- Read raw test CSV directly
    ),
    -- =========================================================================
    -- CTE #2: base_features
    -- Derives single-row ML signals from each individual transaction without
    -- looking at any other rows: time-of-day flags, point-in-time cardholder
    -- age, and approximate km distance between cardholder home and merchant.
    -- =========================================================================
    base_features AS (
        SELECT
            *,                                                  -- Keep all columns from raw_events
            EXTRACT(HOUR FROM trans_ts) AS tx_hour,             -- Hour of the swipe (0-23)
            EXTRACT(DOW FROM trans_ts) AS tx_dayofweek,         -- Day of week (0 = Sunday .. 6 = Saturday)
            -- Flag late-night swipes (10 PM - 3:59 AM), where fraud rates are higher
            CASE
                WHEN EXTRACT(HOUR FROM trans_ts) >= 22
                  OR EXTRACT(HOUR FROM trans_ts) <= 3 THEN 1
                ELSE 0
            END AS is_late_night,
            DATE_DIFF('year', dob, trans_ts) AS age_years,      -- Cardholder age at the exact time of the swipe
            -- Approximate straight-line distance (km) from home to merchant (1 deg lat ~ 111 km; adjust lon by cos(lat))
            SQRT(
                POWER((merch_lat - lat) * 111.0, 2) +
                POWER((merch_long - long) * 111.0 * COS(RADIANS(lat)), 2)
            ) AS dist_home_merch_km
        FROM
            raw_events                                          -- Read from CTE #1
    ),
    -- =========================================================================
    -- CTE #3: window_features
    -- Computes strictly backward-looking behavioral history per cardholder.
    -- Every window uses PARTITION BY cc_num (isolates each card) and stops at
    -- 1 PRECEDING (never includes the current swipe or any future swipe) so
    -- there is zero data leakage.
    -- =========================================================================
    window_features AS (
        SELECT
            *,                                                      -- Keep all columns from base_features
            -- 1. Seconds since this card's previous swipe (NULL on a card's very first swipe)
            unix_time - LAG(unix_time) OVER (
                PARTITION BY cc_num                                 -- Separate timeline per cardholder
                ORDER BY unix_time, trans_num                       -- Sort oldest -> newest (trans_num breaks ties)
            ) AS secs_since_last_txn,

            -- 2. Number of swipes on this card in the past 24 hours (86,400 seconds)
            COUNT(*) OVER (
                PARTITION BY cc_num                                 -- Separate timeline per cardholder
                ORDER BY unix_time                                  -- Order by Unix timestamp (seconds)
                RANGE BETWEEN 86400 PRECEDING AND 1 PRECEDING       -- Look strictly backward 24h, excluding current second
            ) AS txn_count_24h,

            -- 3. Total dollars spent on this card in the past 24 hours (0.0 if no prior swipes)
            COALESCE(
                SUM(amt) OVER (
                    PARTITION BY cc_num                             -- Separate timeline per cardholder
                    ORDER BY unix_time                              -- Order by Unix timestamp (seconds)
                    RANGE BETWEEN 86400 PRECEDING AND 1 PRECEDING   -- Look strictly backward 24h, excluding current second
                ),
                0.0                                                 -- Replace NULL sum with $0.00 when count is 0
            ) AS amt_sum_24h,

            -- 4. Card's average swipe amount over the past 30 days (2,592,000 seconds; NULL if cold start)
            AVG(amt) OVER (
                PARTITION BY cc_num                                 -- Separate timeline per cardholder
                ORDER BY unix_time                                  -- Order by Unix timestamp (seconds)
                RANGE BETWEEN 2592000 PRECEDING AND 1 PRECEDING     -- Look strictly backward 30d, excluding current second
            ) AS avg_amt_30d
        FROM
            base_features                                           -- Read from CTE #2
    )
-- =============================================================================
-- Final Feature Table
-- Outputs all 1.85M rows with 3 metadata/target columns + 15 leak-free features.
-- Drops raw IDs (cc_num, trans_num) and raw fields already engineered (dob, lat/long).
-- =============================================================================
SELECT
    -- Metadata & target
    split,                                                  -- 'train', 'val', or 'test'
    trans_ts,                                               -- Swipe timestamp (for leakage checks & sorting)
    is_fraud,                                               -- Target label (0 or 1)

    -- Raw transaction & cardholder context (5 features)
    amt,                                                    -- Swipe dollar amount
    category,                                               -- Merchant category
    merchant,                                               -- Merchant name
    gender,                                                 -- Cardholder gender
    city_pop,                                               -- Cardholder home city population

    -- Single-row engineered features from CTE #2 (5 features)
    tx_hour,                                                -- Hour of swipe (0-23)
    tx_dayofweek,                                           -- Day of week (0-6)
    is_late_night,                                          -- Late-night flag (0 or 1)
    age_years,                                              -- Point-in-time cardholder age
    dist_home_merch_km,                                     -- Distance from home to merchant (km)

    -- Past-only window features from CTE #3 (5 features)
    secs_since_last_txn,                                    -- Seconds since previous swipe on this card
    txn_count_24h,                                          -- Prior 24h swipe count
    amt_sum_24h,                                            -- Prior 24h dollar spend
    avg_amt_30d,                                            -- Prior 30d average swipe amount
    amt / NULLIF(avg_amt_30d, 0) AS amt_to_avg_30d_ratio    -- Current swipe relative to 30d norm
FROM
    window_features