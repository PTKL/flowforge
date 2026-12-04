import {
  addEdge,
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import { ArrowLeft, Play, Save, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { api, tokenStore } from '../api.js';
import FlowNode, { DefsContext } from '../components/FlowNode.jsx';
import Palette, { DRAG_TYPE } from '../components/Palette.jsx';
import RunsPanel from '../components/RunsPanel.jsx';
import SettingsPanel from '../components/SettingsPanel.jsx';
import TopBar from '../components/TopBar.jsx';
import { metaFor } from '../nodeMeta.js';
import { storage } from '../utils.js';

const DEFAULT_PAYLOAD = '{\n  "firstName": "Jane",\n  "lastName": "Doe",\n  "email": "jane@example.com",\n  "plan": "pro"\n}';

const decorateEdge = (edge) => ({
  ...edge,
  type: 'smoothstep',
  label: edge.sourceHandle === 'true' || edge.sourceHandle === 'false' ? edge.sourceHandle : undefined,
  className: edge.sourceHandle ? `edge-${edge.sourceHandle}` : undefined,
});

/** Only what the server stores: React Flow's runtime fields stay in the browser. */
const toGraph = (nodes, edges) => ({
  nodes: nodes.map(({ id, type, position, data }) => ({ id, type, position, data: { config: data.config ?? {} } })),
  edges: edges.map(({ id, source, target, sourceHandle }) => ({ id, source, target, sourceHandle: sourceHandle ?? null })),
});

function nextNodeId(type, nodes) {
  const used = nodes.map((n) => n.id).filter((id) => id.startsWith(`${type}_`));
  const max = used.reduce((m, id) => Math.max(m, Number(id.split('_').pop()) || 0), 0);
  return `${type}_${max + 1}`;
}

function useToast() {
  const [toast, setToast] = useState(null);
  const timer = useRef();
  const show = useCallback((message, kind = 'info') => {
    clearTimeout(timer.current);
    setToast({ message, kind });
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);
  return [toast, show];
}

export default function Editor() {
  const { id } = useParams();
  const { screenToFlowPosition } = useReactFlow();

  const [workflow, setWorkflow] = useState(null);
  const [defs, setDefs] = useState([]);
  const [nodes, setNodes, onNodesChangeBase] = useNodesState([]);
  const [edges, setEdges, onEdgesChangeBase] = useEdgesState([]);
  const [errors, setErrors] = useState([]);
  const [name, setName] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [tab, setTab] = useState('settings');
  const [runs, setRuns] = useState([]);
  const [selectedRunId, setSelectedRunId] = useState(null);
  const [selectedRun, setSelectedRun] = useState(null);
  const [showTestRun, setShowTestRun] = useState(false);
  const [payload, setPayload] = useState(() => storage.get(`flowforge.payload.${id}`, DEFAULT_PAYLOAD));
  const [loadError, setLoadError] = useState('');
  const [toast, showToast] = useToast();

  const defsByType = useMemo(() => Object.fromEntries(defs.map((d) => [d.type, d])), [defs]);
  const nodeTypes = useMemo(() => Object.fromEntries(defs.map((d) => [d.type, FlowNode])), [defs]);
  const selectedNode = nodes.find((n) => n.id === selectedNodeId);
  const trigger = nodes.find((n) => defsByType[n.type]?.isTrigger);

  // ---------- loading ----------

  useEffect(() => {
    Promise.all([api(`/workflows/${id}`), api('/node-types'), api(`/workflows/${id}/runs`)])
      .then(([wf, types, runList]) => {
        setDefs(types);
        setWorkflow(wf);
        setName(wf.name);
        setErrors(wf.errors);
        setNodes(wf.graph.nodes.map((n) => ({ ...n, data: { config: n.data?.config ?? {} } })));
        setEdges(wf.graph.edges.map(decorateEdge));
        setRuns(runList);
      })
      .catch((err) => setLoadError(err.message));
  }, [id, setNodes, setEdges]);

  const refreshRuns = useCallback(() => api(`/workflows/${id}/runs`).then(setRuns).catch(() => {}), [id]);
  const refreshRun = useCallback((runId) => {
    if (!runId) return;
    api(`/runs/${runId}`)
      .then(setSelectedRun)
      .catch(() => {});
  }, []);

  useEffect(() => {
    setSelectedRun(null);
    refreshRun(selectedRunId);
  }, [selectedRunId, refreshRun]);

  // ---------- live updates ----------

  const selectedRunRef = useRef(selectedRunId);
  selectedRunRef.current = selectedRunId;

  useEffect(() => {
    const socket = io({ auth: { token: tokenStore.get() } });
    let timer;
    socket.on('connect', () => socket.emit('subscribe', { workflowId: id }));
    socket.on('run-event', (event) => {
      // Events arrive in bursts; batch them into one refresh.
      clearTimeout(timer);
      timer = setTimeout(() => {
        refreshRuns();
        if (event.runId === selectedRunRef.current) refreshRun(event.runId);
      }, 120);
    });
    return () => {
      clearTimeout(timer);
      socket.disconnect();
    };
  }, [id, refreshRuns, refreshRun]);

  // ---------- editing ----------

  const onNodesChange = useCallback(
    (changes) => {
      onNodesChangeBase(changes);
      if (changes.some((c) => c.type === 'remove' || (c.type === 'position' && c.dragging === false))) setDirty(true);
    },
    [onNodesChangeBase],
  );

  const onEdgesChange = useCallback(
    (changes) => {
      onEdgesChangeBase(changes);
      if (changes.some((c) => c.type === 'remove')) setDirty(true);
    },
    [onEdgesChangeBase],
  );

  const isValidConnection = useCallback(
    (conn) => {
      if (conn.source === conn.target) return false;
      const target = nodes.find((n) => n.id === conn.target);
      if (!target || defsByType[target.type]?.isTrigger) return false;
      return !edges.some((e) => e.target === conn.target); // one parent per node
    },
    [nodes, edges, defsByType],
  );

  const onConnect = useCallback(
    (params) => {
      const edgeId = `e_${params.source}_${params.target}_${Date.now().toString(36)}`;
      setEdges((eds) => addEdge(decorateEdge({ ...params, id: edgeId }), eds));
      setDirty(true);
    },
    [setEdges],
  );

  const addNode = useCallback(
    (type, position) => {
      const def = defsByType[type];
      if (!def) return;
      if (def.isTrigger && trigger) {
        showToast('A workflow has one trigger. Delete the current one first.', 'error');
        return;
      }
      const config = Object.fromEntries(def.fields.map((f) => [f.key, f.default ?? '']));
      const lowest = nodes.reduce((max, n) => Math.max(max, n.position.y), 0);
      const node = {
        id: nextNodeId(type, nodes),
        type,
        position: position ?? { x: 300, y: nodes.length ? lowest + 130 : 60 },
        data: { config },
      };
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...node, selected: true }]);
      setSelectedNodeId(node.id);
      setTab('settings');
      setDirty(true);
    },
    [defsByType, nodes, trigger, setNodes, showToast],
  );

  const onDrop = useCallback(
    (event) => {
      event.preventDefault();
      const type = event.dataTransfer.getData(DRAG_TYPE);
      if (!type) return;
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addNode(type, { x: point.x - 100, y: point.y - 30 });
    },
    [addNode, screenToFlowPosition],
  );

  const updateConfig = useCallback(
    (key, value) => {
      setNodes((ns) =>
        ns.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, config: { ...n.data.config, [key]: value } } } : n)),
      );
      setDirty(true);
    },
    [selectedNodeId, setNodes],
  );

  const deleteSelected = useCallback(() => {
    setNodes((ns) => ns.filter((n) => n.id !== selectedNodeId));
    setEdges((es) => es.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
    setDirty(true);
  }, [selectedNodeId, setNodes, setEdges]);

  // ---------- saving & running ----------

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const updated = await api(`/workflows/${id}`, { method: 'PUT', body: { name, graph: toGraph(nodes, edges) } });
      setWorkflow(updated);
      setErrors(updated.errors);
      setDirty(false);
      showToast(updated.errors.length ? `Saved with ${updated.errors.length} problem(s)` : 'Saved', updated.errors.length ? 'warn' : 'ok');
      return updated;
    } catch (err) {
      if (err.errors?.length) setErrors(err.errors);
      setSelectedNodeId(null);
      setTab('settings');
      showToast(err.message, 'error');
      return null;
    } finally {
      setSaving(false);
    }
  }, [id, name, nodes, edges, showToast]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  async function testRun() {
    let body;
    try {
      body = payload.trim() ? JSON.parse(payload) : {};
    } catch {
      showToast('Test payload must be valid JSON', 'error');
      return;
    }
    storage.set(`flowforge.payload.${id}`, payload);
    if (dirty && !(await save())) return;
    try {
      const { runId } = await api(`/workflows/${id}/run`, { method: 'POST', body: { payload: body } });
      setShowTestRun(false);
      setTab('runs');
      setSelectedRunId(runId);
      refreshRuns();
    } catch (err) {
      if (err.errors?.length) setErrors(err.errors);
      showToast(err.message, 'error');
    }
  }

  async function toggleActive() {
    if (dirty && !(await save())) return;
    try {
      const updated = await api(`/workflows/${id}/activate`, { method: 'POST', body: { active: !workflow.active } });
      setWorkflow(updated);
      setErrors(updated.errors);
      showToast(updated.active ? 'Workflow is live' : 'Workflow paused', 'ok');
    } catch (err) {
      if (err.errors?.length) setErrors(err.errors);
      setSelectedNodeId(null);
      setTab('settings');
      showToast(err.message, 'error');
    }
  }

  // ---------- run highlighting ----------

  const stepByNode = useMemo(
    () => Object.fromEntries((selectedRun?.steps ?? []).map((s) => [s.node_id, s])),
    [selectedRun],
  );
  const displayNodes = useMemo(
    () => (selectedRun ? nodes.map((n) => ({ ...n, data: { ...n.data, runStatus: stepByNode[n.id]?.status } })) : nodes),
    [nodes, selectedRun, stepByNode],
  );

  if (loadError) {
    return (
      <div className="page">
        <TopBar />
        <div className="container">
          <div className="error-box">{loadError}</div>
          <Link to="/">Back to workflows</Link>
        </div>
      </div>
    );
  }
  if (!workflow) return <div className="center-screen muted">Loading workflow…</div>;

  return (
    <DefsContext.Provider value={defsByType}>
      <div className="editor">
        <TopBar>
          <Link to="/" className="btn btn-ghost btn-icon" title="All workflows">
            <ArrowLeft size={16} />
          </Link>
          <input
            className="name-input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
            aria-label="Workflow name"
          />
          {dirty && <span className="muted small">Unsaved</span>}
          <div className="spacer" />
          <label className="switch" title="Active workflows run on their trigger">
            <input type="checkbox" checked={workflow.active} onChange={toggleActive} />
            <span className="switch-track" />
            <span className="small">{workflow.active ? 'Active' : 'Inactive'}</span>
          </label>
          <button className="btn" onClick={() => setShowTestRun(true)}>
            <Play size={15} /> Test run
          </button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save'}
          </button>
        </TopBar>

        <div className="editor-body">
          <Palette defs={defs} onAdd={(type) => addNode(type)} />

          <div className="canvas" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
            <ReactFlow
              nodes={displayNodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              isValidConnection={isValidConnection}
              onSelectionChange={({ nodes: selected }) => {
                const next = selected[0]?.id ?? null;
                setSelectedNodeId(next);
                if (next) setTab('settings');
              }}
              colorMode="dark"
              fitView
              fitViewOptions={{ padding: 0.3, maxZoom: 1.1 }}
              defaultEdgeOptions={{ type: 'smoothstep' }}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={20} size={1} />
              <Controls showInteractive={false} />
              <MiniMap
                pannable
                zoomable
                style={{ width: 140, height: 96 }}
                nodeColor={(n) => metaFor(n.type).color}
                maskColor="rgba(10,12,20,0.7)"
              />
            </ReactFlow>
            {selectedRun && (
              <button className="run-overlay" onClick={() => setSelectedRunId(null)}>
                Showing run {selectedRun.id.slice(0, 8)} · {selectedRun.status} <X size={13} />
              </button>
            )}
          </div>

          <aside className="side-panel">
            <div className="tabs tabs-panel">
              <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
                {selectedNode ? 'Step settings' : 'Workflow'}
              </button>
              <button className={tab === 'runs' ? 'active' : ''} onClick={() => setTab('runs')}>
                Runs {runs.length > 0 && <span className="count">{runs.length}</span>}
              </button>
            </div>
            {tab === 'settings' ? (
              <SettingsPanel
                node={selectedNode}
                def={selectedNode && defsByType[selectedNode.type]}
                workflow={workflow}
                triggerType={trigger?.type}
                errors={errors}
                stepResult={selectedNode ? stepByNode[selectedNode.id] : null}
                onChange={updateConfig}
                onDelete={deleteSelected}
              />
            ) : (
              <RunsPanel
                runs={runs}
                selectedRun={selectedRun}
                selectedRunId={selectedRunId}
                onSelect={(runId) => setSelectedRunId(runId === selectedRunId ? null : runId)}
                onRefresh={() => {
                  refreshRuns();
                  refreshRun(selectedRunId);
                }}
                labelFor={(type) => defsByType[type]?.label ?? type}
              />
            )}
          </aside>
        </div>

        {showTestRun && (
          <div className="modal-backdrop" onClick={() => setShowTestRun(false)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <h3>Test run</h3>
              <p className="muted small">
                This JSON is used as the trigger's request body, so <code>{'{{trigger.body.email}}'}</code> works exactly as it
                will for a real webhook call.
              </p>
              <textarea className="mono" rows={9} value={payload} onChange={(e) => setPayload(e.target.value)} spellCheck={false} />
              <div className="row end">
                <button className="btn btn-ghost" onClick={() => setShowTestRun(false)}>
                  Cancel
                </button>
                <button className="btn btn-primary" onClick={testRun}>
                  <Play size={15} /> Run now
                </button>
              </div>
            </div>
          </div>
        )}

        {toast && <div className={`toast toast-${toast.kind}`}>{toast.message}</div>}
      </div>
    </DefsContext.Provider>
  );
}
