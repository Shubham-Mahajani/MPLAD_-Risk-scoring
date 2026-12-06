"""Idempotent seed of the demo scoring configuration and clearly labelled SYNTHETIC benchmarks."""
from datetime import date
from decimal import Decimal

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.features.risk_analysis.models import BenchmarkReference, ScoringConfig

DEMO_CONFIG = {
    "version": "demo-v2",
    "weights": {"COST_OUTLIER": 35, "PAYMENT_PROGRESS_GAP": 30, "DUPLICATE_SCOPE": 20, "CONTRACTOR_CONCENTRATION": 15},
    "parameters": {"iqr_k": 1.5, "min_peers": 5, "min_peers_medium_confidence": 10, "gap_tolerance": 0.10,
                   "gap_full_score": 0.50, "stale_progress_days": 180, "radius_km": 2.0,
                   "duplicate_weights": {"text": 0.4, "geo": 0.3, "scope": 0.2, "time": 0.1},
                   "min_cohort_projects": 5, "far_multiplier": 5, "far_score_cap": 20.0},
    "bands": [{"band": "LOW", "min": 0, "max": 24.99}, {"band": "MEDIUM", "min": 25, "max": 49.99},
              {"band": "HIGH", "min": 50, "max": 74.99}, {"band": "CRITICAL", "min": 75, "max": 100}],
    "min_coverage": Decimal("0.5"),
    "notes": "demo-v2: adds far-apart cap for duplicate scope. Demo defaults from RISK_ENGINE.md. Not statistically calibrated policy; bands are not official thresholds.",
}
SYNTHETIC_LABEL = "SYNTHETIC DEMO BENCHMARK — not an official Schedule of Rates"
SYNTHETIC_BENCHMARKS = [("Roads", "km", Decimal("2400000.00")), ("Energy", "nos", Decimal("32000.00"))]


def seed_risk_config(db: Session) -> list[str]:
    created = []
    if db.scalar(select(ScoringConfig).where(ScoringConfig.version == DEMO_CONFIG["version"])) is None:
        db.execute(update(ScoringConfig).values(is_active=False))
        db.add(ScoringConfig(**DEMO_CONFIG, is_active=True))
        created.append(f"scoring_config {DEMO_CONFIG['version']} (now active)")
    for category, unit, rate in SYNTHETIC_BENCHMARKS:
        exists = db.scalar(select(BenchmarkReference.id).where(BenchmarkReference.category == category,
                                                               BenchmarkReference.unit_of_measure == unit))
        if not exists:
            db.add(BenchmarkReference(category=category, unit_of_measure=unit, unit_rate=rate,
                                      valid_from=date(2024, 1, 1), source_label=SYNTHETIC_LABEL, is_synthetic=True))
            created.append(f"benchmark {category}/{unit}")
    db.commit()
    return created
