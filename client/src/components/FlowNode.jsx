import { Handle, Position } from '@xyflow/react';
import { createContext, memo, useContext } from 'react';
import { metaFor, summarize } from '../nodeMeta.js';

// Node type definitions from the API, shared with every node on the canvas.
export const DefsContext = createContext({});

function FlowNode({ id, type, data, selected }) {
  const defs = useContext(DefsContext);
  const def = defs[type];
  const { icon: Icon, color } = metaFor(type);
  const outputs = def?.outputs ?? ['default'];
  const status = data.runStatus;

  return (
    <div className={`ff-node ${selected ? 'is-selected' : ''} ${status ? `run-${status}` : ''}`} style={{ '--accent': color }}>
      {!def?.isTrigger && <Handle type="target" position={Position.Top} />}

      <div className="ff-node-head">
        <span className="ff-node-icon">
          <Icon size={14} />
        </span>
        <span className="ff-node-title">{def?.label ?? type}</span>
        {status && <span className={`ff-node-status dot-${status}`} title={status} />}
      </div>
      <div className="ff-node-sub">{summarize(type, data.config)}</div>
      <div className="ff-node-id">{id}</div>

      {outputs.length > 1 ? (
        outputs.map((handle, i) => (
          <Handle
            key={handle}
            id={handle}
            type="source"
            position={Position.Bottom}
            className={`handle-${handle}`}
            style={{ left: `${((i + 1) * 100) / (outputs.length + 1)}%` }}
            title={`"${handle}" branch`}
          />
        ))
      ) : (
        <Handle type="source" position={Position.Bottom} />
      )}
    </div>
  );
}

export default memo(FlowNode);
