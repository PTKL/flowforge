import { ChevronRight, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { duration, timeAgo } from '../utils.js';
import StatusBadge from './StatusBadge.jsx';

function StepRow({ step, label }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={`step step-${step.status}`}>
      <button className="step-head" onClick={() => setOpen(!open)}>
        <ChevronRight size={14} className={open ? 'rotate' : ''} />
        <span className="step-name">
          {label}
          <span className="muted mono small"> {step.node_id}</span>
        </span>
        <StatusBadge status={step.status} />
      </button>
      <div className="step-meta muted small">
        {step.attempts > 1 && <span>attempt {step.attempts} · </span>}
        {step.branch && <span>branch “{step.branch}” · </span>}
        {step.status === 'waiting' && step.scheduled_for && <span>resumes {new Date(step.scheduled_for).toLocaleTimeString()} · </span>}
        {step.started_at && <span>{duration(step.started_at, step.finished_at)}</span>}
      </div>
      {step.error && <div className="error-box small">{step.error}</div>}
      {open && <pre className="json">{JSON.stringify(step.output, null, 2) ?? 'null'}</pre>}
    </li>
  );
}

export default function RunsPanel({ runs, selectedRun, selectedRunId, onSelect, onRefresh, labelFor }) {
  return (
    <div className="panel-body">
      <div className="row space-between">
        <h3>Runs</h3>
        <button className="btn btn-ghost btn-sm" onClick={onRefresh} title="Refresh">
          <RefreshCw size={14} />
        </button>
      </div>

      {runs.length === 0 && <p className="muted small">No runs yet. Hit “Test run”, or call the webhook once the workflow is active.</p>}

      <ul className="runs">
        {runs.map((run) => (
          <li key={run.id}>
            <button className={`run-row ${run.id === selectedRunId ? 'is-selected' : ''}`} onClick={() => onSelect(run.id)}>
              <StatusBadge status={run.status} />
              <span className="small">{run.trigger_type}</span>
              <span className="muted small run-time">
                {timeAgo(run.started_at)} · {duration(run.started_at, run.finished_at)}
              </span>
            </button>

            {run.id === selectedRunId && selectedRun && (
              <div className="run-detail">
                {selectedRun.error && <div className="error-box small">{selectedRun.error}</div>}
                <ol className="steps">
                  {selectedRun.steps.map((step) => (
                    <StepRow key={step.node_id} step={step} label={labelFor(step.node_type)} />
                  ))}
                </ol>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
