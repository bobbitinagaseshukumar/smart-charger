import React, { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileSearch,
  HeartPulse,
  HelpCircle,
  Home,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useAdmin } from '../../context/AdminContext';
import { resolveActiveNavTarget } from '../../utils/navigation';
import { ConfirmationDialog } from '../ui/ConfirmationDialog';

const ROUTE_BREADCRUMBS: Record<string, string> = {
  '/admin/home': 'Smart Charging Home',
  '/admin/dashboard': 'Platform Dashboard',
  '/admin/overview': 'Platform Dashboard',
  '/admin/users': 'User Management',
  '/admin/devices': 'Device Management',
  '/admin/charging': 'Charging Activity',
  '/admin/notifications': 'Notifications & Brevo',
  '/admin/support': 'Complaints & Support Desk',
  '/admin/help': 'Help & Support Center',
  '/admin/firmware': 'Firmware & OTA',
  '/admin/simulator': 'Hardware Simulator',
  '/admin/activity': 'System Activity Feed',
  '/admin/system-health': 'System Health',
  '/admin/settings': 'Settings & Permissions',
  '/admin/audit-logs': 'Audit Logs',
};

export const AdminLayout: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { logout } = useAuth();
  const { adminSession, hasPermission, clearAdminSession } = useAdmin();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');

  const links = [
    { to: '/admin/home', label: 'Home', icon: Home, visible: true },
    { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: hasPermission('users:read') },
    { to: '/admin/users', label: 'Users', icon: Users, visible: hasPermission('users:read') },
    { to: '/admin/devices', label: 'Devices', icon: Cpu, visible: hasPermission('devices:read') },
    { to: '/admin/charging', label: 'Charging Activity', icon: Zap, visible: hasPermission('charging:read') },
    { to: '/admin/notifications', label: 'Notifications & Email', icon: Bell, visible: hasPermission('notifications:read') },
    { to: '/admin/support', label: 'Complaints & Support', icon: LifeBuoy, visible: hasPermission('support:read') },
    { to: '/admin/help', label: 'Help Center', icon: HelpCircle, visible: true },
    { to: '/admin/firmware', label: 'Firmware & OTA', icon: Cpu, visible: hasPermission('settings:read') },
    { to: '/admin/simulator', label: 'Hardware Simulator', icon: Zap, visible: hasPermission('settings:read') },
    { to: '/admin/activity', label: 'Platform Activity', icon: Activity, visible: hasPermission('devices:read') },
    { to: '/admin/system-health', label: 'System Health', icon: HeartPulse, visible: hasPermission('settings:read') },
    { to: '/admin/settings', label: 'Settings & RBAC', icon: Settings, visible: hasPermission('settings:read') },
    { to: '/admin/audit-logs', label: 'Audit Logs', icon: FileSearch, visible: hasPermission('audit:read') },
  ].filter((item) => item.visible);

  const currentBreadcrumb = ROUTE_BREADCRUMBS[location.pathname] ?? 'Administration';

  const activeNavTarget = resolveActiveNavTarget(
    links.map((item) => item.to),
    location.pathname,
    '/admin/home'
  );

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    if (q.toUpperCase().startsWith('SUP-')) {
      navigate(`/admin/support?q=${encodeURIComponent(q)}`);
    } else if (q.includes('@')) {
      navigate(`/admin/users?q=${encodeURIComponent(q)}`);
    } else {
      navigate(`/admin/devices?q=${encodeURIComponent(q)}`);
    }
    setQuickQuery('');
  };

  return (
    <div className="dash-shell">
      {sidebarOpen && (
        <div
          className="drawer-backdrop"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={`dash-sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Admin Navigation">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 6px' }}>
          <Link to="/admin/home" className="brand-mark" aria-label="SMART SWITCH Admin Home" onClick={() => setSidebarOpen(false)}>
            <span className="brand-icon" style={{ background: '#0f172a', color: '#38bdf8' }}>
              <ShieldCheck size={18} />
            </span>
            <span>ADMIN PORTAL</span>
          </Link>
          <button
            type="button"
            className="mobile-menu-btn"
            aria-label="Close admin sidebar"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div
          style={{
            margin: '12px 6px 4px',
            padding: '8px 10px',
            borderRadius: 10,
            background: 'var(--surface-muted)',
            border: '1px solid var(--border)',
            fontSize: 12,
          }}
        >
          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{adminSession?.roleLabel ?? 'Admin'}</div>
          <div style={{ color: 'var(--text-muted)', wordBreak: 'break-all' }}>{adminSession?.email}</div>
        </div>

        <nav className="dash-nav-group">
          {links.map((item) => {
            const Icon = item.icon;
            const isActive = activeNavTarget === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={isActive ? 'page' : undefined}
                className={`dash-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setSidebarOpen(false)}
              >
                <Icon size={17} />
                <span style={{ flex: 1 }}>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div style={{ marginTop: 'auto', paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <button
            type="button"
            className="dash-nav-item"
            style={{ width: '100%', background: 'transparent', border: 'none', cursor: 'pointer' }}
            onClick={() => setLogoutOpen(true)}
          >
            <LogOut size={17} />
            <span>Sign out Admin</span>
          </button>
        </div>
      </aside>

      <div className="dash-main">
        <header className="dash-topbar" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Open admin sidebar"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={18} />
            </button>
            <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 13 }}>
              <Link to="/admin/home" style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                Admin
              </Link>
              <ChevronRight size={14} color="var(--text-muted)" />
              <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{currentBreadcrumb}</span>
            </nav>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', maxWidth: '100%' }}>
            <form onSubmit={handleQuickSearch} style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 160px', maxWidth: '100%' }}>
              <div style={{ position: 'relative', width: '100%', maxWidth: 220 }}>
                <input
                  type="search"
                  className="input"
                  placeholder="Jump: email, SUP-..., device"
                  aria-label="Admin quick search"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  style={{ height: 34, minHeight: 34, paddingLeft: 28, width: '100%', fontSize: 12 }}
                />
                <Search
                  size={14}
                  style={{ position: 'absolute', left: 9, top: 10, color: 'var(--text-muted)', pointerEvents: 'none' }}
                />
              </div>
            </form>

            <Link to="/admin/home" className="btn btn-primary btn-sm">
              Connect Device
            </Link>

            <Link to="/admin/support" className="btn btn-ghost btn-sm" aria-label="Support Inbox">
              <Bell size={16} />
            </Link>

            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Toggle admin theme"
              onClick={toggleTheme}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            {adminSession && (
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="topbar-user-btn"
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                  aria-label="Admin account menu"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                >
                  <span className="topbar-user-avatar" aria-hidden="true">
                    {(adminSession.email || 'A').trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="topbar-user-label">
                    {adminSession.email}
                  </span>
                  <ChevronDown size={14} />
                </button>

                {userMenuOpen && (
                  <div className="topbar-user-menu" role="menu" aria-label="Admin account options">
                    <div style={{ padding: '6px 10px 8px', borderBottom: '1px solid var(--border)', marginBottom: 4 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {adminSession.roleLabel}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                        {adminSession.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      className="topbar-user-menu-item danger"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setLogoutOpen(true);
                      }}
                    >
                      <LogOut size={15} /> Log out
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="dash-content">
          <Outlet />
        </main>
      </div>

      <ConfirmationDialog
        open={logoutOpen}
        title="Sign Out of Admin Portal?"
        message="This will end your administrative session and clear local access tokens."
        confirmLabel="Sign Out"
        onCancel={() => setLogoutOpen(false)}
        onConfirm={async () => {
          setLogoutOpen(false);
          clearAdminSession();
          await logout();
          navigate('/');
        }}
      />
    </div>
  );
};
