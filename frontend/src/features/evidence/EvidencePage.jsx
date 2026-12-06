import { Empty, PageHeader } from "../../shared/ui";

export default function EvidencePage() {
  return (
    <div data-testid="evidence-page">
      <PageHeader kicker="Integrity" title="Evidence" />
      <Empty title="No evidence uploaded yet" testId="evidence-empty">
        Uploaded supporting files with their SHA-256 fingerprints will be listed here.
      </Empty>
    </div>
  );
}
