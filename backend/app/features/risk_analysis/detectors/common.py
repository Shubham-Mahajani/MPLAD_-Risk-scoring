"""Shared detector output shape and helpers. Detectors are pure: plain inputs in, DetectorOutput out."""
from dataclasses import asdict, dataclass, field
from decimal import ROUND_HALF_UP, Decimal


@dataclass
class DetectorOutput:
    detector_type: str
    detector_version: str
    available: bool
    reason: str
    normalised_score: float | None = None
    severity: str = "NOT_ASSESSED"
    confidence: str = "NONE"
    raw_metric: dict = field(default_factory=dict)
    evidence_refs: list = field(default_factory=list)
    calculation_metadata: dict = field(default_factory=dict)

    def as_dict(self) -> dict:
        return asdict(self)


def unavailable(detector_type: str, version: str, reason: str, **metadata) -> DetectorOutput:
    return DetectorOutput(detector_type, version, False, reason, calculation_metadata=metadata)


def clamp(v: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, v))


def r2(v) -> float:
    return float(Decimal(str(v)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def band_for(score: float | None, bands: list) -> str:
    if score is None:
        return "NOT_ASSESSED"
    for b in bands:
        if b["min"] <= score <= b["max"]:
            return b["band"]
    return bands[-1]["band"]


def quantiles(values: list[float]) -> tuple[float, float, float]:
    """Q1, median, Q3 by linear interpolation (deterministic, inclusive method)."""
    xs = sorted(values)

    def q(p):
        pos = (len(xs) - 1) * p
        lo, hi = int(pos), min(int(pos) + 1, len(xs) - 1)
        return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)
    return q(0.25), q(0.5), q(0.75)
