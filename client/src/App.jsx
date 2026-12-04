import { ReactFlowProvider } from '@xyflow/react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import Editor from './pages/Editor.jsx';
import Login from './pages/Login.jsx';
import Workflows from './pages/Workflows.jsx';

function Protected({ children }) {
  const { user, ready } = useAuth();
  if (!ready) return <div className="center-screen muted">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/"
            element={
              <Protected>
                <Workflows />
              </Protected>
            }
          />
          <Route
            path="/workflows/:id"
            element={
              <Protected>
                <ReactFlowProvider>
                  <Editor />
                </ReactFlowProvider>
              </Protected>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
