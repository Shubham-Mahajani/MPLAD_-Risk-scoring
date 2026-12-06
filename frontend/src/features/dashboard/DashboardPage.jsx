import { Empty, PageHeader } from "../../shared/ui";

export default function DashboardPage() {
  return (
    <div data-testid="dashboard-page">
      <PageHeader kicker="Overview" title="Dashboard" />
      <Empty title="Dashboard coming soon" testId="dashboard-empty">
        Summary counts for permitted projects, risk bands and open reviews will appear here.
      </Empty>
    </div>
  );
}
