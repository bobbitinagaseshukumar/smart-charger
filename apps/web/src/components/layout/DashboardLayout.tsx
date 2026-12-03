import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  CalendarClock,
  Cpu,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  Power,
  Settings,
  Shield,
  Sliders,
  Sun,
  User,
  X,
  Zap,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useDashboard } from '../../context/DashboardContext';
import { ConnectionIndicator } from '../domain/ConnectionIndicator';
import { ConfirmationDialog } from '../ui/ConfirmationDialog';

export const DashboardLayout: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const { unreadCount, wsState } = useDashboard();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);

  const links = [
    { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/app/devices', label: 'My Devices', icon: Cpu },
    { to: '/app/devices/add', label: 'Add Device', icon: PlusCircle },
    { to: '/app/control', label: 'Charging Control', icon: Power },
    { to: '/app/automation', label: 'Automation Settings', icon: Sliders },
    { to: '/app/schedules', label: 'Charging Schedules', icon: CalendarClock },
    { to: '/app/history', label: 'Charging History', icon: Activity },
    { to: '/app/notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { to: '/app/profile', label: 'Account Profile', icon: User },
    { to: '/app/security', label: 'Security Settings', icon: Shield },
    { to: '/app/preferences', label: 'Preferences', icon: Settings },
    { to: '/app/support', label: 'Help & Support', icon: HelpCircle },
  ];

  const handleConfirmLogout = async () => {
    setLogoutDialogOpen(false);
    await logout();
    navigate('/login');
  };

  return (
    <div className="dash-shell">
      <aside className={`dash-sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard Navigation">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 6px' }}>
          <Link to="/" className="brand-mark">
            <span className="brand-icon">
              <Zap size={18} />
            </span>
            <span>SMART SWITCH</span>
          </Link>
          <button
            type="button"
            className="mobile-menu-btn"
            aria-label="Close sidebar"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <nav className="dash-nav-group">
          {links.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `dash-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setSidebarOpen(false)}
              >
                <Icon size={17} />
                <span style={{ flex: 1 }}>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="badge badge-info">{item.badge}</span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div style={{ marginTop: 'auto', paddingTop: 20, borderTop: '1px solid var(--border)' }}>
          <button
            type="button"
            className="dash-nav-item"
            style={{ width: '100%', background: 'transparent', border: 'none', cursor: 'pointer' }}
            onClick={() => setLogoutDialogOpen(true)}
          >
            <LogOut size={17} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      <div className="dash-main">
        <header className="dash-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Open sidebar"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={18} />
            </button>
            <ConnectionIndicator wsState={wsState} />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
            {user && (
              <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>
                {user.fullName || user.email}
              </span>
            )}
          </div>
        </header>

        <main className="dash-content">
          <Outlet />
        </main>
      </div>

      <ConfirmationDialog
        open={logoutDialogOpen}
        title="Sign out of SMART SWITCH?"
        message="You will need to sign back in to manage your devices remotely."
        confirmLabel="Sign Out"
        variant="primary"
        onConfirm={handleConfirmLogout}
        onCancel={() => setLogoutDialogOpen(false)}
      />
    </div>
  );
};
