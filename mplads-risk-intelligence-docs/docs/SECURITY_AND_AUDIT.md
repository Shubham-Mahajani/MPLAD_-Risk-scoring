# Security, Evidence Integrity and Auditability

## Security baseline

Backend authentication/RBAC; jurisdiction/agency scope on every query;
validate uploads and requests; secrets in secret manager/environment;
`.env` ignored; HTTPS in deployment; file size/type limits; no sensitive
content or credentials in logs.

## RBAC versus hashing

RBAC answers who may view/change a record. Hashing checks whether bytes
still match a previously recorded fingerprint. They solve different
problems.

## What to hash

MVP priority: 1. Original workbooks and supporting files (PDFs, images,
bills, measurement extracts). 2. Canonical input snapshot for a risk
assessment. 3. Important audit events if implementing a simple hash
chain.

Use SHA-256 and store algorithm, hash, file size, original filename,
uploader and timestamp.

## File integrity workflow

Receive → validate → hash original bytes → store original → persist
metadata → optionally recompute on retrieval/export → report mismatch
and preserve versions.

A matching hash proves byte equality with the recorded fingerprint, not
that the original document was truthful or authentic.

## Audit events

Record upload/replacement, import preview/confirmation, record
correction, assessment run/config version, investigation
creation/assignment/status, evidence addition, outcome/rationale,
role/scope change and scoring-config change.

Event fields: actor, action, entity_type, entity_id, timestamp,
request_id, metadata, previous_hash, event_hash. Ordinary users cannot
edit/delete audit events through app APIs.

## Hash chain

`event_hash_N = SHA256(canonical_event_N + event_hash_(N-1))` Canonical
serialisation must be deterministic. A chain makes changes detectable
within the chain but does not stop an administrator with full control
from rewriting the whole chain. External anchoring is future work.

## MVP priority

Must: RBAC, secret handling, source-file SHA-256, append-only
application audit events. Should: assessment snapshot hash and simple
hash chain. Defer: Merkle tree, blockchain and public anchoring.
