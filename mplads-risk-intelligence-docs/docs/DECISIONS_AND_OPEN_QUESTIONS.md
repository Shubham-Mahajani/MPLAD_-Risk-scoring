# Decisions and Open Questions

## Confirmed product decisions

-   Audit-triage/risk-intelligence layer, not replacement for official
    systems.
-   No autonomous fraud finding, sanction, payment freeze or
    blacklisting.
-   Excel primary upload and CSV alternative.
-   Four deterministic detectors: cost 35%, payment-progress 30%,
    duplicate scope 20%, contractor concentration 15%.
-   Missing data is not zero risk.
-   Project and investigation lifecycles are separate.
-   SHA-256 source-file hashing and audit trail are MVP trust features.
-   One GitHub repo, feature branches and PRs.
-   Modular monolith, not microservices.
-   Synthetic demo data.

## Must confirm before implementation

### Database

Choose exactly one after inspecting Emergent scaffold. PostgreSQL is
preferred for relational integrity; MongoDB is pragmatic if the scaffold
is tightly coupled to it. Do not build dual database support.

### Emergent collaboration

Verify whether shared editing is available in your actual workspace. If
not, one integration owner plus local IDE feature branches is safer.
Test Save-to-GitHub branch behaviour first.

### Authentication

Choose the simplest secure method supported by scaffold. Keep role and
jurisdiction scope in application domain model.

### Cost benchmark

Real deployment requires applicable SOR/engineering estimates and
comparable project data. Demo uses synthetic benchmark values and
discloses them.

### Workbook definitions

Confirm actual column names, unit definitions, progress verification,
payment milestone meaning and contractor identity matching. Do not
assume fields exist without source evidence.

### Risk bands

Demo thresholds are configurable defaults, not official policy.

## Risks

  -----------------------------------------------------------------------
  Risk                                Mitigation
  ----------------------------------- -----------------------------------
  Incomparable cost data              Peer matching, unit costs, sample
                                      size, caveats

  Payment timing mismatch             Milestones/dates and human review

  False duplicate matches             Text, geography, scope and time
                                      signals

  Concentration misread               Cohort context; no collusion
                                      inference

  Missing data                        Explicit unavailable result and
                                      coverage

  AI hallucination                    Evidence-grounded output and human
                                      approval

  Merge conflicts                     File ownership, contracts,
                                      branches, PRs

  Emergent sync mismatch              One integration workspace; verify
                                      snapshots

  Data exposure                       Synthetic demo data, RBAC and
                                      secret management
  -----------------------------------------------------------------------

## Official-process verification

For real deployment, confirm institutional roles and procedures against
current official MPLADS guidelines and applicable state/district rules.
