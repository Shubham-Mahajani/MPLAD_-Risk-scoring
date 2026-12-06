"""Idempotent seed of the demo scoring configuration and clearly labelled SYNTHETIC benchmarks."""
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.features.project_management.models import Jurisdiction
from app.features.risk_analysis.models import BenchmarkReference, PriceIndex, ScoringConfig
from app.shared.enums import JurisdictionType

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
# Specification-scoped synthetic references (only match projects whose specifications.specification_key equals the key).
# (category, unit, specification_key, reference_code, unit_rate, district_override)
SYNTHETIC_SPEC_BENCHMARKS = [
    ("Roads", "km", "bt-road-5.5m", "SYN-ROAD-BT-5.5", Decimal("2650000.00"), False),
    ("Roads", "km", "bt-road-5.5m", "SYN-ROAD-BT-5.5-D", Decimal("2850000.00"), True),
    ("Energy", "nos", "led-street-light-9w", "SYN-ENERGY-LED-9W", Decimal("29500.00"), False),
]
INDEX_NAME = "SYNTHETIC Construction Cost Index"
INDEX_LABEL = "SYNTHETIC DEMO PRICE INDEX — illustrative values, not an official index"
INDEX_FIRST_YEAR, INDEX_LAST_YEAR = 2022, 2026


def synthetic_index_value(year: int, quarter: int) -> Decimal:
    """Deterministic illustrative series: 100.0000 at 2022-Q1, +1.2% per quarter compounded."""
    n = (year - INDEX_FIRST_YEAR) * 4 + (quarter - 1)
    return (Decimal("100") * (Decimal("1.012") ** n)).quantize(Decimal("0.0001"))


def seed_risk_config(db: Session) -> list[str]:
    created = []
    if db.scalar(select(ScoringConfig).where(ScoringConfig.version == DEMO_CONFIG["version"])) is None:
        db.execute(update(ScoringConfig).values(is_active=False))
        db.add(ScoringConfig(**DEMO_CONFIG, is_active=True))
        created.append(f"scoring_config {DEMO_CONFIG['version']} (now active)")
    for category, unit, rate in SYNTHETIC_BENCHMARKS:
        exists = db.scalar(select(BenchmarkReference.id).where(
            func.lower(BenchmarkReference.category) == category.lower(),
            func.lower(BenchmarkReference.unit_of_measure) == unit.lower(),
            BenchmarkReference.district_id.is_(None), BenchmarkReference.specification_key.is_(None),
            BenchmarkReference.valid_from == date(2024, 1, 1)))
        if not exists:
            db.add(BenchmarkReference(category=category, unit_of_measure=unit, unit_rate=rate,
                                      valid_from=date(2024, 1, 1), source_label=SYNTHETIC_LABEL, is_synthetic=True))
            created.append(f"benchmark {category}/{unit}")
    district = db.scalar(select(Jurisdiction).where(Jurisdiction.jurisdiction_type == JurisdictionType.DISTRICT)
                         .order_by(Jurisdiction.name, Jurisdiction.id).limit(1))
    for category, unit, spec, code, rate, override in SYNTHETIC_SPEC_BENCHMARKS:
        district_id = district.id if override and district else None
        if override and not district:
            continue
        exists = db.scalar(select(BenchmarkReference.id).where(
            func.lower(BenchmarkReference.category) == category.lower(),
            func.lower(BenchmarkReference.unit_of_measure) == unit.lower(),
            func.lower(BenchmarkReference.specification_key) == spec.lower(), BenchmarkReference.valid_from == date(2024, 1, 1),
            BenchmarkReference.district_id.is_(None) if district_id is None else BenchmarkReference.district_id == district_id))
        if not exists:
            db.add(BenchmarkReference(category=category, unit_of_measure=unit, specification_key=spec, reference_code=code,
                                      district_id=district_id, unit_rate=rate, valid_from=date(2024, 1, 1),
                                      source_label=SYNTHETIC_LABEL, is_synthetic=True))
            created.append(f"benchmark {category}/{unit}/{spec}" + (" (district override)" if district_id else ""))
    have = {(r.period_year, r.period_quarter) for r in db.scalars(select(PriceIndex).where(
        PriceIndex.index_name == INDEX_NAME, PriceIndex.category == ""))}
    added = 0
    for year in range(INDEX_FIRST_YEAR, INDEX_LAST_YEAR + 1):
        for quarter in range(1, 5):
            if (year, quarter) not in have:
                db.add(PriceIndex(index_name=INDEX_NAME, category="", period_year=year, period_quarter=quarter,
                                  index_value=synthetic_index_value(year, quarter), source_label=INDEX_LABEL,
                                  is_synthetic=True))
                added += 1
    if added:
        created.append(f"{added} synthetic price index values")
    db.commit()
    return created
