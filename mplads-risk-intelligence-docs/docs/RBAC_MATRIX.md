# Role-Based Access Control

## Principles

Least privilege; backend enforcement; jurisdiction/agency scope on every
query; sensitive mutations audited; platform admin is a technical role,
not a government authority.

## Roles

-   **MP Office:** recommend works and view permitted progress. No
    sanction, IA assignment, contractor assignment, payment approval or
    formal investigation.
-   **District Authority / IDA:** feasibility/sanction workflow and IA
    designation where authorised; monitor works and reports.
-   **Implementing Agency:** view own assigned projects and submit
    progress/documents/payment-supporting information.
-   **District Auditor:** view scoped projects, risk queue and evidence;
    investigate, add notes, request information and record review
    outcome.
-   **Platform Admin:** manage accounts, roles, scopes and technical
    configuration; no government project decisions.

## Permission matrix

  ----------------------------------------------------------------------------------
  Capability       MP Office   District          IA          Auditor     Platform
                               Authority                                 Admin
  ---------------- ----------- ----------------- ----------- ----------- -----------
  Create           Yes         Optional          No          No          No
  recommendation                                                         

  View projects    Permitted   Scoped            Assigned    Scoped      Limited
                                                 only                    support

  Feasibility      No          Yes               No          No          No
  review                                                                 

  Record sanction  No          If authorised     No          No          No

  Assign IA        No          Yes               No          No          No

  Update progress  No          Oversight         Own works   No          No

  Upload project   Limited     Yes               Own works   Evidence    No
  docs                                                       requests    

  Run risk         No          Optional          No          Yes         Test only
  analysis                                                               

  View risk queue  No          Oversight         No          Yes         No by
                                                                         default

  Create           No          Refer/oversight   No          Yes         No
  investigation                                                          

  Record outcome   No          Oversight         No          Yes         No

  Manage users     No          No                No          No          Yes
  ----------------------------------------------------------------------------------

## Scope

District Authority/auditor: assigned districts. IA: current agency
assignments only. MP Office: configured constituency/MP scope. Admin
access should be purpose-limited and logged.

## Request authorisation sequence

Authenticate → load active role/scope from trusted server-side identity
→ check action → check record scope → validate state transition →
execute → append audit event.

## Required tests

IA A cannot read IA B project; District A auditor cannot access District
B case; MP cannot call sanction/assignment route; auditor cannot edit
payments; admin cannot record sanction; unauthenticated and disabled
users are denied.
