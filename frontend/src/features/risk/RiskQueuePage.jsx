import { Fragment, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Play } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { Empty, ErrorNote, PageHeader, Pager, Spinner, Tag, humanize } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { BAND_TONE, DetectorCard, ScoreBar, detectorLabel } from "./RiskPanel";

const BANDS = ["", "CRITICAL", "HIGH", "MEDIUM", "LOW", "NOT_ASSESSED"];

function QueueRow({ item, rank, open, onToggle }) {
  return (
    <Fragment>
      <tr className="clickable" onClick={onToggle} data-testid={`queue-row-${item.project.source_project_id}`}>
        <td className="right num">{rank}</td>
        <td className="mono small">{item.project.source_project_id}</td>
        <td><Link to={`/projects/${item.project_id}`} className="row-link" onClick={(e) => e.stopPropagation()} data-testid={`queue-project-link-${item.project.source_project_id}`}>{item.project.title}</Link>
          <div className="muted small">{item.project.district_name}</div></td>
        <td><ScoreBar value={item.overall_risk_score} /></td>
        <td><Tag tone={BAND_TONE[item.risk_band]}>{humanize(item.risk_band)}</Tag><div className="small muted">{item.review_priority}</div></td>
        <td className="small">{item.triggered_signals.length ? item.triggered_signals.map(detectorLabel).join(", ") : <span className="muted">None above medium</span>}</td>
        <td className="right num">{Math.round(Number(item.coverage_score) * 100)}%</td>
        <td className="right num">{Math.round(item.data_completeness.score * 100)}%</td>
      </tr>
      {open && (
        <tr className="expand"><td colSpan={8}>
          <div className="detector-grid" data-testid="queue-row-detail">{item.detectors.map((d) => <DetectorCard key={d.detector_type} d={d} weight={item.weights?.[d.detector_type]} />)}</div>
          {item.limitations.length > 0 && <ul className="caveats small" data-testid="queue-limitations">{item.limitations.map((l) => <li key={l}>{l}</li>)}</ul>}
        </td></tr>
      )}
    </Fragment>
  );
}

export default function RiskQueuePage() {
  const api = useApi();
  const can = useCan();
  const [band, setBand] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const [running, setRunning] = useState(false);
  const [runInfo, setRunInfo] = useState(null);

  const canView = can("risk.view");
  const load = useCallback(() => {
    if (!canView) return;
    api.get("/risk-queue", { params: { page, page_size: 25, ...(band ? { risk_band: band } : {}) } })
      .then((r) => { setResult(r.data); setError(null); }).catch((e) => setError(errorMessage(e)));
  }, [api, page, band, canView]);
  useEffect(load, [load]);

  const run = async () => {
    setRunning(true);
    try {
      const r = await api.post("/risk-assessments", {});
      setRunInfo(r.data.data);
      load();
    } catch (e) { setError(errorMessage(e)); } finally { setRunning(false); }
  };

  if (!can("risk.view") && !can("risk.run")) return <div className="page"><Empty title="Your role does not include the risk queue" testId="risk-forbidden" /></div>;
  return (
    <div className="page" data-testid="risk-queue-page">
      <PageHeader kicker="Human review queue" title="Projects ranked by review priority">
        <select value={band} onChange={(e) => { setBand(e.target.value); setPage(1); }} data-testid="queue-band-filter">
          {BANDS.map((b) => <option key={b} value={b}>{b ? humanize(b) : "All priorities"}</option>)}
        </select>
        {can("risk.run") && <button className="btn btn-primary" onClick={run} disabled={running} data-testid="run-analysis-btn"><Play size={14} /> {running ? "Running…" : "Run analysis"}</button>}
      </PageHeader>
      <p className="notice" data-testid="queue-disclaimer">For auditor review only. Scores rank what to look at first; they are not probabilities, findings or grounds for action. Benchmarks and data are synthetic.</p>
      {runInfo && <p className="notice ok" data-testid="run-result-note">Assessed {runInfo.assessed} projects with configuration {runInfo.scoring_config_version}.</p>}
      <ErrorNote error={error} />
      {!can("risk.view") && <Empty title="Analysis can be run, but the queue view is not part of your role" />}
      {can("risk.view") && !result && !error && <Spinner />}
      {can("risk.view") && result && result.data.length === 0 && <Empty title="No assessments yet" testId="queue-empty">Run analysis to create the first assessments.</Empty>}
      {result && result.data.length > 0 && (
        <div className="table-wrap">
          <table className="table" data-testid="risk-queue-table">
            <thead><tr><th className="right">#</th><th>Source ID</th><th>Project</th><th>Score</th><th>Priority</th><th>Triggered signals</th><th className="right">Coverage</th><th className="right">Completeness</th></tr></thead>
            <tbody>
              {result.data.map((it, i) => (
                <QueueRow key={it.id} item={it} rank={(result.meta.page - 1) * result.meta.page_size + i + 1} open={open === it.id} onToggle={() => setOpen(open === it.id ? null : it.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result && <Pager meta={result.meta} onPage={setPage} />}
    </div>
  );
}
