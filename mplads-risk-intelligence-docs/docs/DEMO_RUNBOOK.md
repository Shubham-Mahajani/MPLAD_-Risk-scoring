# Demo Runbook

## Objective

Show an authorised reviewer importing synthetic public-works data,
seeing explainable signals, inspecting evidence and recording a human
review outcome.

## Disclaimer

"This demonstration uses synthetic data. Risk indicators are
decision-support signals for human review, not findings of fraud or
wrongdoing. The application is not connected to live government
systems."

## Sequence

1.  Sign in as District Auditor.
2.  Show dashboard and synthetic-data banner.
3.  Upload sample workbook.
4.  Show validation preview/import summary.
5.  Open project register.
6.  Run risk analysis.
7.  Open flagged project.
8.  Explain payment-progress gap, unit-cost peer comparison, potential
    scope overlap and contractor concentration.
9.  Show coverage and missing-data caveats.
10. Create investigation and add note/evidence reference.
11. Show AI draft if implemented.
12. Record human outcome and rationale.
13. Show audit timeline/file hash.
14. Switch to IA role and demonstrate scoped access.
15. Attempt prohibited action and show backend denial.

## Synthetic scenarios

Include ordinary project; payment-progress gap; high unit cost with
enough comparable peers; possible duplicate; contractor concentration;
incomplete record; and a legitimate explanation such as staged payment
or special specification. Do not make every anomaly a bad-actor example.

## Readiness

-   [ ] Deployment works
-   [ ] Demo accounts ready
-   [ ] Synthetic-data banner visible
-   [ ] Valid workbook uploads
-   [ ] Invalid workbook errors are clear
-   [ ] Risk assessment reruns
-   [ ] Calculations match explanations
-   [ ] Investigation works
-   [ ] Role restrictions work
-   [ ] Audit events appear
-   [ ] No secrets in repo/browser
-   [ ] Backup of repo and dataset exists
