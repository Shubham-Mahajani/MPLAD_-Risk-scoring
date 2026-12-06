import { useParams } from "react-router-dom";
import { Empty, PageHeader } from "../../shared/ui";

export default function InvestigationDetailPage() {
  const { investigationId } = useParams();
  return (
    <div data-testid="investigation-detail-page">
      <PageHeader kicker="Investigation" title={investigationId} />
      <Empty title="Investigation detail coming soon" testId="investigation-detail-empty">
        Notes, status history, evidence and the recorded outcome will appear here.
      </Empty>
    </div>
  );
}
