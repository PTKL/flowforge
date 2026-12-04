import { Check, Copy, Trash2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { metaFor } from '../nodeMeta.js';
import { copyText } from '../utils.js';

function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-ghost btn-sm"
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        }
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? 'Copied' : label}
    </button>
  );
}

function isValidJson(text) {
  if (!String(text ?? '').trim()) return true;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function Field({ field, value, onChange }) {
  const common = { id: `f-${field.key}`, value: value ?? '', placeholder: field.placeholder ?? '' };
  let input;
  switch (field.type) {
    case 'select':
      input = (
        <select {...common} onChange={(e) => onChange(e.target.value)}>
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      );
      break;
    case 'number':
      input = (
        <input
          {...common}
          type="number"
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        />
      );
      break;
    case 'textarea':
      input = <textarea {...common} rows={4} onChange={(e) => onChange(e.target.value)} />;
      break;
    case 'json':
      input = (
        <>
          <textarea
            {...common}
            rows={6}
            className={`mono ${isValidJson(value) ? '' : 'invalid'}`}
            spellCheck={false}
            onChange={(e) => onChange(e.target.value)}
          />
          {!isValidJson(value) && <span className="field-error">Not valid JSON yet</span>}
        </>
      );
      break;
    default:
      input = <input {...common} type="text" onChange={(e) => onChange(e.target.value)} />;
  }

  return (
    <label className="field" htmlFor={common.id}>
      <span>{field.label}</span>
      {input}
      {field.help && <small className="muted">{field.help}</small>}
    </label>
  );
}

function WorkflowInfo({ workflow, triggerType, errors }) {
  const hookUrl = `${window.location.origin}/hooks/${workflow.webhook_token}`;
  const curl = `curl -X POST ${hookUrl} \\\n  -H "content-type: application/json" \\\n  -d '{"email":"jane@example.com","plan":"pro"}'`;

  return (
    <div className="panel-body">
      <h3>Workflow</h3>
      {triggerType === 'webhookTrigger' && (
        <section className="info-block">
          <div className="info-label">Webhook URL</div>
          <code className="code-line">{hookUrl}</code>
          <div className="row">
            <CopyButton text={hookUrl} label="Copy URL" />
            <CopyButton text={curl} label="Copy curl" />
          </div>
          {!workflow.active && <p className="muted small">Activate the workflow to start accepting requests.</p>}
        </section>
      )}
      {triggerType === 'scheduleTrigger' && (
        <section className="info-block">
          <div className="info-label">Schedule</div>
          <p className="muted small">
            {workflow.active ? 'Runs automatically on its cron schedule.' : 'Activate the workflow to start the schedule.'}
          </p>
        </section>
      )}

      <section className="info-block">
        <div className="info-label">Problems</div>
        {errors.length === 0 ? (
          <p className="ok-text small">
            <Check size={14} /> Ready to run
          </p>
        ) : (
          <ul className="problems">
            {errors.map((err) => (
              <li key={err}>
                <TriangleAlert size={13} /> {err}
              </li>
            ))}
          </ul>
        )}
        <p className="muted small">Checked when you save.</p>
      </section>

      <section className="info-block">
        <div className="info-label">Using data between steps</div>
        <p className="muted small">
          Reference earlier data in any field with <code>{'{{trigger.body.email}}'}</code> or{' '}
          <code>{'{{steps.setData_1.name}}'}</code>. Select a node to see its reference.
        </p>
      </section>
    </div>
  );
}

export default function SettingsPanel({ node, def, workflow, triggerType, errors, stepResult, onChange, onDelete }) {
  if (!node || !def) return <WorkflowInfo workflow={workflow} triggerType={triggerType} errors={errors} />;

  const { icon: Icon, color } = metaFor(node.type);
  const config = node.data?.config ?? {};
  const reference = def.isTrigger ? '{{trigger.body.yourField}}' : `{{steps.${node.id}.…}}`;

  return (
    <div className="panel-body">
      <div className="settings-head" style={{ '--accent': color }}>
        <span className="ff-node-icon">
          <Icon size={16} />
        </span>
        <div>
          <h3>{def.label}</h3>
          <div className="muted small mono">{node.id}</div>
        </div>
        <button className="btn btn-ghost btn-icon btn-danger-hover" onClick={onDelete} title="Delete node">
          <Trash2 size={16} />
        </button>
      </div>
      <p className="muted small">{def.description}</p>

      {def.fields.length === 0 && <p className="muted small">Nothing to configure.</p>}
      {def.fields.map((field) => (
        <Field key={field.key} field={field} value={config[field.key]} onChange={(value) => onChange(field.key, value)} />
      ))}

      <section className="info-block">
        <div className="info-label">Use this step's output</div>
        <code className="code-line">{reference}</code>
      </section>

      {stepResult && (
        <section className="info-block">
          <div className="info-label">Output from selected run</div>
          {stepResult.error && <div className="error-box small">{stepResult.error}</div>}
          <pre className="json">{JSON.stringify(stepResult.output, null, 2) ?? 'null'}</pre>
        </section>
      )}
    </div>
  );
}
