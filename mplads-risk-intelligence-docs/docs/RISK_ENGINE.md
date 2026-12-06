# Risk Engine Specification

## Purpose

Prioritise projects for human review. Scores are not fraud probabilities
and do not establish wrongdoing. Calculations must be deterministic,
explainable, versioned and reproducible.

## Initial detectors and weights

  Detector                         Weight
  ------------------------------ --------
  Cost outlier                        35%
  Payment vs physical progress        30%
  Duplicate scope                     20%
  Contractor concentration            15%
  Total                              100%

These are initial MVP configuration weights, not statistically
calibrated policy.

## Common output

Each detector returns detector_type, available, raw_metric,
normalised_score (0--100 or null), severity, confidence, reason,
evidence_refs, calculation_metadata and detector_version. Unavailable is
not zero.

## Cost outlier (35%)

Compare unit costs against genuinely comparable work. Benchmark
hierarchy: 1. Applicable engineering estimate / state or department
Schedule of Rates (SOR) for matching item/specification. 2. Historical
comparable projects in same district/category/specification/period. 3.
Regional peer group with sufficient comparable observations. 4. Robust
statistics only if peer quality is acceptable.

`unit_cost = comparable_cost / quantity`

Example: ₹15,00,000 / 500 metres = ₹3,000/metre. Compare only with
matching road type, width, thickness, material, terrain and relevant
period.

For peer group, calculate median and IQR. A configurable upper threshold
such as `Q3 + k * IQR` may be used after domain review; k is a detector
parameter, not an official rule.

Where a reliable applicable index exists:
`adjusted_historical_cost = historical_cost * (current_index / historical_index)`

Do not invent index/SOR values. If unavailable, disclose that no time
adjustment was made. Show unit cost, peer range, peer count, matching
criteria, SOR reference and caveats.

## Payment-progress gap (30%)

`payment_ratio = cumulative_recorded_payments / sanctioned_amount`
`physical_progress_ratio = latest_verified_progress / 100`
`gap = payment_ratio - physical_progress_ratio`

Example: 80% payments and 45% physical progress gives a 35
percentage-point gap. Staged payments, mobilisation advances, retention,
milestones and reporting lag can explain a gap. Compare dates and
milestones where possible. If progress is missing/stale, mark
unavailable or low confidence, not 0%.

## Duplicate scope (20%)

Combine: - text similarity (e.g. TF-IDF cosine); - geographic proximity
(Haversine where coordinates valid); - category/specification/quantity
similarity; - overlapping dates or same physical asset.

`candidate_score = w_text*T + w_geo*G + w_scope*S + w_time*D`, with
components 0--1 and configured weights summing to 1. Display component
scores, matched project, distance and reasons. Say "potential overlap
requiring verification", never definitive duplicate fraud.

## Contractor concentration (15%)

For a defined district/period/category cohort:
`share_i = contractor_value_i / total_cohort_value`
`HHI = sum(share_i ** 2)`

Also calculate project-count share. Compare with relevant peer cohort or
prior period if sample is sufficient. High concentration may reflect
legitimate market structure or specialisation; it is not proof of
collusion.

## Composite and coverage

For available detectors:
`overall_score = sum(weight_i * score_i) / sum(available weights)`
`coverage = sum(available weights) / sum(all configured weights)`

Show both. If coverage is below configured minimum, show
`INSUFFICIENT_DATA` or a prominent caveat. Demo bands may be LOW 0--24,
MEDIUM 25--49, HIGH 50--74, CRITICAL 75--100; these are not official
thresholds and require validation.

## Data quality

Track completeness, valid references, date consistency, duplicates,
evidence availability and freshness separately from risk.

## Tests

Normal case; valid SOR explanation; missing benchmark; staged payment;
stale progress; nearby overlapping scope; similar text far away;
concentration in small cohort; missing contractor; all detectors
unavailable; repeatability with same inputs/config.
