import React, { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  CalendarClock,
  ChevronDown,
  Cpu,
  FileText,
  HelpCircle,
  Home,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  Power,
  Settings,
  Shield,
  ShieldAlert,
  Sliders,
  Sun,
  User,
  X,
  Zap,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';
import { resolveActiveNavTarget } from '../../utils/navigation';
import { ConnectionIndicator } from '../domain/ConnectionIndicator';
import { ConfirmationDialog } from '../ui/ConfirmationDialog';

export const DashboardLayout: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const {
    notifications,
    unreadCount,
    criticalUnreadCount,
    activeCriticalAlertsCount,
    wsState,
    wsFailureReason,
    refreshNotifications,
    retryRealtimeConnection,
  } = useDashboard();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const topbarActionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!bellOpen && !userMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (topbarActionsRef.current && !topbarActionsRef.current.contains(event.target as Node)) {
        setBellOpen(false);
        setUserMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBellOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [bellOpen, userMenuOpen]);

  const links = [
    { to: '/app', label: 'Home', icon: Home },
    { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/app/devices', label: 'My Devices', icon: Cpu },
    { to: '/app/devices/add', label: 'Add Device', icon: PlusCircle },
    { to: '/app/control', label: 'Charging Control', icon: Power },
    { to: '/app/optimization', label: 'Charging Optimization', icon: Zap },
    { to: '/app/tariff-planner', label: 'Tariff Planner', icon: CalendarClock },
    { to: '/app/automation', label: 'Automation Settings', icon: Sliders },
    { to: '/app/schedules', label: 'Charging Schedules', icon: CalendarClock },
    { to: '/app/history', label: 'Charging History', icon: Activity },
    { to: '/app/analytics', label: 'Charging Analytics', icon: BarChart3 },
    { to: '/app/energy', label: 'Energy & Tariffs', icon: Zap },
    { to: '/app/reports', label: 'Reports & Cost', icon: FileText },
    { to: '/app/firmware/history', label: 'Firmware Updates', icon: Cpu },
    { to: '/app/notifications', label: 'Notification Center', icon: Bell, badge: unreadCount },
    {
      to: '/app/alerts',
      label: 'Critical Alerts',
      icon: ShieldAlert,
      badge: activeCriticalAlertsCount,
      dangerBadge: activeCriticalAlertsCount > 0,
    },
    { to: '/app/help', label: 'Help & Support', icon: HelpCircle },
    { to: '/app/support', label: 'Complaints / Contact Support', icon: LifeBuoy },
    { to: '/app/profile', label: 'Account Profile', icon: User },
    { to: '/app/security', label: 'Security Settings', icon: Shield },
    { to: '/app/preferences', label: 'Preferences', icon: Settings },
  ];

  const activeNavTarget = resolveActiveNavTarget(
    links.map((item) => item.to),
    location.pathname,
    '/app'
  );

  const handleConfirmLogout = async () => {
    setLogoutDialogOpen(false);
    await logout();
    navigate('/');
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
      <aside className={`dash-sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard Navigation">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 6px' }}>
          <Link to="/app" className="brand-mark" aria-label="SMART SWITCH Home" onClick={() => setSidebarOpen(false)}>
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
                {item.badge !== undefined && item.badge > 0 && (
                  <span className={`badge ${'dangerBadge' in item && item.dangerBadge ? 'badge-danger' : 'badge-info'}`}>
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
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
          <div className="dash-topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Open sidebar"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={18} />
            </button>
            <Link
              to="/app"
              className="brand-mark dash-mobile-brand"
              aria-label="SMART SWITCH Home"
            >
              <span className="brand-icon">
                <Zap size={16} />
              </span>
              <span>SMART SWITCH</span>
            </Link>
            <div className="dash-topbar-sync">
              <ConnectionIndicator wsState={wsState} onRetry={retryRealtimeConnection} />
            </div>
          </div>

          <div ref={topbarActionsRef} className="dash-topbar-actions">
            <button
              type="button"
              className="topbar-notif-btn"
              aria-label="Notification Center Menu"
              aria-expanded={bellOpen}
              onClick={() => {
                setUserMenuOpen(false);
                setBellOpen((prev) => !prev);
              }}
            >
              <Bell size={16} color={criticalUnreadCount > 0 || activeCriticalAlertsCount > 0 ? 'var(--danger)' : undefined} />
              {unreadCount > 0 && (
                <span className={`topbar-notif-count ${criticalUnreadCount > 0 ? 'is-critical' : ''}`}>
                  {unreadCount}
                </span>
              )}
            </button>

            {bellOpen && (
              <div
                className="card topbar-notif-popover"
                role="region"
                aria-label="Latest Notifications Preview"
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  <strong style={{ fontSize: 14 }}>Notifications ({unreadCount} unread)</strong>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={async () => {
                        const res = await webServices.notification.markAllRead();
                        if (res.ok) await refreshNotifications();
                      }}
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                {(criticalUnreadCount > 0 || activeCriticalAlertsCount > 0) && (
                  <Link
                    to="/app/alerts"
                    onClick={() => setBellOpen(false)}
                    style={{
                      display: 'block',
                      padding: 8,
                      borderRadius: 8,
                      background: 'var(--danger-soft)',
                      color: 'var(--danger)',
                      fontSize: 12,
                      fontWeight: 700,
                      marginBottom: 10,
                    }}
                  >
                    {activeCriticalAlertsCount} active critical safety alert(s) — Review now
                  </Link>
                )}

                {notifications.length === 0 ? (
                  <p style={{ margin: '8px 0', fontSize: 13, color: 'var(--text-muted)' }}>
                    No recent notifications.
                  </p>
                ) : (
                  <div style={{ display: 'grid', gap: 8, marginBottom: 10 }}>
                    {notifications.slice(0, 4).map((n) => (
                      <Link
                        key={n.id}
                        to={`/app/notifications/${encodeURIComponent(n.id)}`}
                        onClick={async () => {
                          setBellOpen(false);
                          if (!n.isRead) {
                            await webServices.notification.markRead(n.id);
                            await refreshNotifications();
                          }
                        }}
                        style={{
                          display: 'block',
                          padding: '9px 10px',
                          borderRadius: 8,
                          border: '1px solid var(--border)',
                          background: n.isRead ? 'transparent' : 'var(--accent-soft)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{n.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{n.body}</div>
                      </Link>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)', fontSize: 12.5 }}>
                  <Link to="/app/notifications" onClick={() => setBellOpen(false)} style={{ fontWeight: 600, color: 'var(--accent)' }}>
                    View all notifications
                  </Link>
                  <Link to="/app/notifications/settings" onClick={() => setBellOpen(false)} style={{ color: 'var(--text-secondary)' }}>
                    Settings
                  </Link>
                </div>
              </div>
            )}

            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
            {user && (
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="topbar-user-btn"
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                  aria-label="Account menu"
                  onClick={() => {
                    setBellOpen(false);
                    setUserMenuOpen((prev) => !prev);
                  }}
                >
                  <span className="topbar-user-avatar" aria-hidden="true">
                    {(user.fullName || user.email || 'U').trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="topbar-user-label">
                    {user.fullName || user.email}
                  </span>
                  <ChevronDown size={14} />
                </button>

                {userMenuOpen && (
                  <div className="topbar-user-menu" role="menu" aria-label="Account options">
                    <div style={{ padding: '6px 10px 8px', borderBottom: '1px solid var(--border)', marginBottom: 4 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {user.fullName || 'SMART SWITCH User'}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                        {user.email}
                      </div>
                    </div>
                    <Link
                      to="/app/profile"
                      role="menuitem"
                      className="topbar-user-menu-item"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <User size={15} /> Account Profile
                    </Link>
                    <Link
                      to="/app/security"
                      role="menuitem"
                      className="topbar-user-menu-item"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <Shield size={15} /> Security Settings
                    </Link>
                    <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                    <button
                      type="button"
                      role="menuitem"
                      className="topbar-user-menu-item danger"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setLogoutDialogOpen(true);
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
          {wsState === 'FAILED' && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                padding: '10px 14px',
                marginBottom: 16,
                borderRadius: 10,
                background: 'var(--warning-soft, rgba(245, 158, 11, 0.12))',
                border: '1px solid var(--border)',
                fontSize: 13,
              }}
            >
              <span>
                <strong>Realtime channel paused:</strong>{' '}
                {wsFailureReason || 'Live updates could not reconnect automatically.'} REST dashboard controls and manual refresh remain active.
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={retryRealtimeConnection}
              >
                Retry Realtime
              </button>
            </div>
          )}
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
