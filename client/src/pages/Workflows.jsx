import { LayoutTemplate, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import StatusBadge from '../components/StatusBadge.jsx';
import TopBar from '../components/TopBar.jsx';
import { timeAgo } from '../utils.js';

export default function Workflows() {
  const navigate = useNavigate();
  const [workflows, setWorkflows] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [confirmId, setConfirmId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api('/workflows'), api('/templates')])
      .then(([list, tpl]) => {
        setWorkflows(list);
        setTemplates(tpl);
      })
      .catch((err) => setError(err.message));
  }, []);

  async function create(template) {
    try {
      const workflow = await api('/workflows', { method: 'POST', body: { template } });
      navigate(`/workflows/${workflow.id}`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(id) {
    if (confirmId !== id) {
      setConfirmId(id);
      return;
    }
    await api(`/workflows/${id}`, { method: 'DELETE' });
    setWorkflows((list) => list.filter((w) => w.id !== id));
    setConfirmId(null);
  }

  return (
    <div className="page">
      <TopBar />
      <main className="container">
        <div className="page-head">
          <div>
            <h1>Workflows</h1>
            <p className="muted">Each workflow starts from a trigger and runs its steps on the job queue.</p>
          </div>
          <button className="btn btn-primary" onClick={() => create('blank')}>
            <Plus size={16} /> New workflow
          </button>
        </div>

        {error && <div className="error-box">{error}</div>}

        {templates.filter((t) => t.id !== 'blank').length > 0 && (
          <section className="templates">
            {templates
              .filter((t) => t.id !== 'blank')
              .map((t) => (
                <button key={t.id} className="template-card" onClick={() => create(t.id)}>
                  <LayoutTemplate size={18} />
                  <div>
                    <strong>Start from “{t.name}”</strong>
                    <span className="muted small">{t.description}</span>
                  </div>
                </button>
              ))}
          </section>
        )}

        {workflows === null && !error && <p className="muted">Loading…</p>}
        {workflows?.length === 0 && (
          <div className="empty">
            <p>No workflows yet.</p>
            <p className="muted small">Create one from scratch or start from the template above.</p>
          </div>
        )}

        <div className="grid">
          {workflows?.map((w) => (
            <Link key={w.id} to={`/workflows/${w.id}`} className="wf-card">
              <div className="wf-card-head">
                <strong>{w.name}</strong>
                <span className={`pill ${w.active ? 'pill-on' : ''}`}>{w.active ? 'Active' : 'Draft'}</span>
              </div>
              <div className="muted small">
                {w.node_count} steps · {w.run_count} runs · edited {timeAgo(w.updated_at)}
              </div>
              <div className="wf-card-foot">
                {w.last_run_status ? (
                  <span className="small">
                    <StatusBadge status={w.last_run_status} /> <span className="muted">{timeAgo(w.last_run_at)}</span>
                  </span>
                ) : (
                  <span className="muted small">Never run</span>
                )}
                <button
                  className={`btn btn-ghost btn-sm ${confirmId === w.id ? 'btn-danger' : ''}`}
                  onClick={(e) => {
                    e.preventDefault();
                    remove(w.id);
                  }}
                  onMouseLeave={() => setConfirmId(null)}
                  title="Delete workflow"
                >
                  <Trash2 size={14} /> {confirmId === w.id ? 'Delete?' : ''}
                </button>
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
