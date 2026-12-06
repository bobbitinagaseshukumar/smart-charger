import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { Menu, Moon, Sun, X, Zap } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useAdmin } from '../../context/AdminContext';
import { warmBackendServer } from '../../services/webServices';

export const PublicLayout: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { isAuthenticated, otpVerified } = useAuth();
  const { adminSession } = useAdmin();
  const [mobileOpen, setMobileOpen] = useState(false);

  const logoDestination =
    isAuthenticated && otpVerified ? (adminSession ? '/admin/home' : '/app') : '/';

  useEffect(() => {
    warmBackendServer();
  }, []);

  const navItems = [
    { to: '/product', label: 'Product' },
    { to: '/how-it-works', label: 'How It Works' },
    { to: '/features', label: 'Features' },
    { to: '/compatibility', label: 'Compatibility' },
    { to: '/security', label: 'Security & Safety' },
    { to: '/help', label: 'Help Center' },
    { to: '/faq', label: 'FAQ' },
    { to: '/support', label: 'Support' },
  ];

  return (
    <div className="public-shell" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="site-header">
        <div className="container site-header-inner">
          <Link to={logoDestination} className="brand-mark" aria-label="SMART SWITCH Home" onClick={() => setMobileOpen(false)}>
            <span className="brand-icon">
              <Zap size={18} />
            </span>
            <span>SMART SWITCH</span>
          </Link>

          <nav className="nav-links" aria-label="Primary navigation">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="nav-actions">
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              onClick={toggleTheme}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            <div className="desktop-only">
              {isAuthenticated ? (
                <Link to={adminSession ? '/admin/dashboard' : '/app/dashboard'} className="btn btn-primary btn-sm">
                  Open Dashboard
                </Link>
              ) : (
                <>
                  <Link to="/login" className="btn btn-outline btn-sm">
                    Login
                  </Link>
                  <Link to="/register" className="btn btn-primary btn-sm">
                    Create Account
                  </Link>
                </>
              )}
            </div>

            <div className="mobile-only-actions">
              {isAuthenticated ? (
                <Link to={adminSession ? '/admin/dashboard' : '/app/dashboard'} className="btn btn-primary btn-sm" onClick={() => setMobileOpen(false)}>
                  Dashboard
                </Link>
              ) : (
                <Link to="/login" className="btn btn-primary btn-sm" onClick={() => setMobileOpen(false)}>
                  Login
                </Link>
              )}
            </div>

            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((o) => !o)}
            >
              {mobileOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="mobile-nav-drawer">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setMobileOpen(false)}
              >
                {item.label}
              </NavLink>
            ))}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              {isAuthenticated ? (
                <Link to={adminSession ? '/admin/dashboard' : '/app/dashboard'} className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => setMobileOpen(false)}>
                  Open Dashboard
                </Link>
              ) : (
                <>
                  <Link to="/login" className="btn btn-outline btn-sm" style={{ flex: '1 1 120px' }} onClick={() => setMobileOpen(false)}>
                    Login
                  </Link>
                  <Link to="/register" className="btn btn-primary btn-sm" style={{ flex: '1 1 120px' }} onClick={() => setMobileOpen(false)}>
                    Register
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main style={{ flex: 1, minWidth: 0 }}>
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <Link to={logoDestination} className="brand-mark" aria-label="SMART SWITCH Home" style={{ marginBottom: 12 }}>
                <span className="brand-icon">
                  <Zap size={18} />
                </span>
                <span>SMART SWITCH</span>
              </Link>
              <p style={{ fontSize: 14, color: 'var(--text-muted)', margin: 0, maxWidth: 280 }}>
                Intelligent charging control combining mobile battery automation, Bluetooth
                provisioning, Wi-Fi cloud access, and hardware-enforced safety.
              </p>
            </div>

            <div>
              <h4 className="footer-heading">Product</h4>
              <div className="footer-links">
                <Link to="/product">Product Overview</Link>
                <Link to="/how-it-works">How It Works</Link>
                <Link to="/features">Features</Link>
                <Link to="/compatibility">Compatibility</Link>
                <Link to="/security">Security & Safety</Link>
              </div>
            </div>

            <div>
              <h4 className="footer-heading">Account & Support</h4>
              <div className="footer-links">
                <Link to="/login">Login</Link>
                <Link to="/register">Register</Link>
                <Link to="/forgot-password">Password Recovery</Link>
                <Link to="/faq">FAQ</Link>
                <Link to="/support">Contact & Support</Link>
              </div>
            </div>

            <div>
              <h4 className="footer-heading">Legal</h4>
              <div className="footer-links">
                <Link to="/privacy">Privacy Policy</Link>
                <Link to="/terms">Terms &amp; Conditions</Link>
                <Link to="/app/dashboard">Web Dashboard</Link>
              </div>
            </div>
          </div>

          <div
            style={{
              marginTop: 32,
              paddingTop: 20,
              borderTop: '1px solid var(--border)',
              fontSize: 13,
              color: 'var(--text-muted)',
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <span>© {new Date().getFullYear()} SMART SWITCH. All rights reserved.</span>
            <span>Commercial IoT Charging Control Ecosystem</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
