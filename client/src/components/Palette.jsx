import { CATEGORY_LABELS, metaFor } from '../nodeMeta.js';

export const DRAG_TYPE = 'application/flowforge-node';

/** Left sidebar: drag a node onto the canvas, or click to drop it below the last one. */
export default function Palette({ defs, onAdd }) {
  const groups = ['trigger', 'action', 'logic'].map((category) => ({
    category,
    items: defs.filter((d) => d.category === category),
  }));

  return (
    <aside className="palette">
      {groups.map(({ category, items }) => (
        <div key={category} className="palette-group">
          <div className="palette-title">{CATEGORY_LABELS[category]}</div>
          {items.map((def) => {
            const { icon: Icon, color } = metaFor(def.type);
            return (
              <button
                key={def.type}
                className="palette-item"
                style={{ '--accent': color }}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_TYPE, def.type);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onClick={() => onAdd(def.type)}
                title={def.description}
              >
                <span className="palette-icon">
                  <Icon size={14} />
                </span>
                {def.label}
              </button>
            );
          })}
        </div>
      ))}
      <p className="palette-hint muted small">Drag onto the canvas. Connect a node's bottom dot to the next node's top dot.</p>
    </aside>
  );
}
