# Team Workflow and GitHub Collaboration

## Repository

Create one private repository: `mplads-risk-intelligence`. Invite the
other two collaborators. One person owns repository administration and
integration.

## Branches

-   `main`: stable/demoable.
-   `feature/risk-engine`: detector logic and tests.
-   `feature/frontend`: UI, dashboard and project/upload views.
-   `feature/ai-evidence`: evidence workflow, AI assistant and
    reporting. Use short-lived `fix/...` and `docs/...` branches when
    needed.

## Git commands

``` bash
git clone https://github.com/<owner>/mplads-risk-intelligence.git
cd mplads-risk-intelligence
git switch -c feature/risk-engine
```

Before syncing:

``` bash
git switch main
git pull origin main
git switch feature/risk-engine
git merge main
```

Commit/push:

``` bash
git status
git add <your-feature-files>
git commit -m "feat(risk): add payment progress detector"
git push -u origin feature/risk-engine
```

Then open a Pull Request into `main`.

## Suggested ownership

-   Project lead: risk analysis, benchmark engine, detector algorithms,
    scoring and tests.
-   Swarup: frontend features, dashboard, project views and ingestion
    UI.
-   Shubham: evidence management, investigator assistant and reporting.
    One integration owner controls central router, app entrypoint,
    shared schemas, dependencies, migrations and deployment. Reassign by
    skills if needed, but retain one primary owner per feature.

## Protected shared files

`main.py`, central API router, DB connection/config, shared
models/enums, OpenAPI, dependency manifests/lockfiles, migration history
and deployment config. Feature contributors expose routers/services;
integration owner registers centrally.

## Contract-first rules

Agree endpoint paths, methods, request/response shapes, IDs, enums,
errors, auth/scope and service signatures before parallel work. OpenAPI
is source of truth. No unilateral renaming of shared fields.

## PR checklist

Purpose/scope, files changed, tests and results, UI screenshots,
API/schema changes, migrations and known limitations. Review secrets,
unrelated rewrites, contract compatibility, backend permissions and
duplicate registration.

## Conflict prevention

Small PRs; one owner per shared file; frequent pulls; no generated
caches or private datasets; coordinate dependency/migration changes;
resolve conflicts locally and test; avoid force-pushes to shared
branches.

## Emergent workflow

Standard supports Save to GitHub. Treat it as an intentional snapshot,
not a normal Git merge workflow. Current Emergent help says existing
code import is available when starting a new job and there is no mid-job
pull/in-platform merge. Use one canonical Emergent workspace/integration
owner. If parallel editing is not supported in your workspace, build
feature branches locally in Antigravity/VS Code. Verify each Emergent
save by checking the GitHub commit. Never save a stale workspace
snapshot over teammates' work.

## Secrets and data

Ignore `.env`; commit placeholder-only `.env.example`; never paste keys
into prompts/source/screenshots; use synthetic demo data. Rotate any
secret accidentally committed.
