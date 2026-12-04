import { LogOut, Workflow } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

export default function TopBar({ children }) {
  const { user, signOut } = useAuth();
  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <span className="brand-mark">
          <Workflow size={16} />
        </span>
        FlowForge
      </Link>
      <div className="topbar-middle">{children}</div>
      <div className="topbar-user">
        <span className="muted small">{user?.email}</span>
        <button className="btn btn-ghost btn-icon" onClick={signOut} title="Sign out">
          <LogOut size={16} />
        </button>
      </div>
    </header>
  );
}
