const LABELS = {
  success: 'Success',
  failed: 'Failed',
  running: 'Running',
  retrying: 'Retrying',
  queued: 'Queued',
  waiting: 'Waiting',
  skipped: 'Skipped',
};

export default function StatusBadge({ status }) {
  if (!status) return null;
  return (
    <span className={`badge badge-${status}`}>
      <span className="badge-dot" />
      {LABELS[status] ?? status}
    </span>
  );
}
