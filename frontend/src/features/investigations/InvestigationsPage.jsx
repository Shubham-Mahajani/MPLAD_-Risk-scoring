import { Empty, PageHeader } from "../../shared/ui";

export default function InvestigationsPage() {
  return (
    <div data-testid="investigations-page">
      <PageHeader kicker="Human review" title="Investigations" />
      <Empty title="No investigations yet" testId="investigations-empty">
        Review cases opened from the risk queue will be listed here.
      </Empty>
    </div>
  );
}
