import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronRight,
  Cpu,
  FileText,
  GitBranch,
  Layers,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCircle2,
  X,
} from 'lucide-react';
import { cn, formatTimestamp } from '@/utils/cn';
import { useInfraHealth } from '@/hooks/useInfraHealth';
import { useTheme } from '@/hooks/useTheme';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { Badge, StatusDot } from '@/components/ui/Primitives';
import { CommandPalette } from '@/components/ui/CommandPalette';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/sessions', label: 'Viva Sessions', icon: Layers },
  { to: '/monitoring', label: 'Live Monitoring', icon: Activity },
  { to: '/proctoring', label: 'Proctoring', icon: ShieldCheck },
  { to: '/evaluation', label: 'AI Evaluation', icon: Sparkles },
  { to: '/routing', label: 'Routing Intelligence', icon: GitBranch },
  { to: '/analytics', label: 'System Analytics', icon: BarChart3 },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const ROUTE_TITLES: Record<string, string> = {
  '': 'Overview',
  sessions: 'Viva Sessions',
  exam: 'Live Examination',
  monitoring: 'Live Monitoring',
  proctoring: 'Proctoring',
  evaluation: 'AI Evaluation',
  routing: 'Routing Intelligence',
  analytics: 'System Analytics',
  reports: 'Reports',
  settings: 'Settings',
};

export const AppShell: React.FC = () => {
  const location = useLocation();
  const health = useInfraHealth();
  const { theme, toggleTheme } = useTheme();
  const { events, clearEvents } = useVivaSocket();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    return typeof window !== 'undefined' && window.localStorage.getItem('airoute_sidebar_collapsed') === 'true';
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [operatorRole, setOperatorRole] = useState<'Proctor & Examiner' | 'Infrastructure Admin'>('Proctor & Examiner');

  useEffect(() => {
    window.localStorage.setItem('airoute_sidebar_collapsed', String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const breadcrumbs = useMemo(() => {
    const segments = location.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return [{ label: 'Overview', to: '/' }];
    return segments.map((seg, idx) => ({
      label: ROUTE_TITLES[seg] || seg,
      to: '/' + segments.slice(0, idx + 1).join('/'),
    }));
  }, [location.pathname]);

  const wsDotState =
    health.wsStatus === 'CONNECTED'
      ? 'online'
      : health.wsStatus === 'CONNECTING'
      ? 'connecting'
      : 'offline';

  return (
    <div className="min-h-screen flex bg-canvas text-ink">
      {/* Desktop Sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 72 : 244 }}
        transition={{ duration: 0.2, ease: 'easeInOut' }}
        className="hidden lg:flex flex-col shrink-0 border-r border-border bg-surface sticky top-0 h-screen z-30 no-print"
      >
        <div className="h-14 flex items-center justify-between px-3.5 border-b border-border">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-violet-500/25 via-cyan-500/15 to-blue-500/25 border border-violet-400/30 flex items-center justify-center shrink-0">
              <Cpu className="w-4 h-4 text-violet-300" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-xs font-bold tracking-wide text-ink truncate">AI-ROUTE VIVA</p>
                <p className="text-[10px] text-muted truncate">Multimodal Infra</p>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle transition-colors"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors',
                    isActive ? 'text-ink' : 'text-muted hover:text-ink hover:bg-subtle',
                    collapsed && 'justify-center px-0'
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="sidebar-active-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-violet-500/12 border border-violet-500/25"
                      />
                    )}
                    <Icon className={cn('relative z-10 w-4 h-4 shrink-0', isActive && 'text-violet-300')} />
                    {!collapsed && <span className="relative z-10 truncate">{item.label}</span>}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2" title={`Go Router ${health.goRouterUp ? 'UP' : 'DOWN'}`}>
              <StatusDot state={health.goRouterUp ? 'online' : 'offline'} pulse={health.goRouterUp} />
              <StatusDot state={health.pythonAiUp ? 'online' : 'offline'} />
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-elevated/70 p-2.5 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-muted">Spring + Go Router</span>
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <StatusDot state={health.springBootUp && health.goRouterUp ? 'online' : 'offline'} pulse />
                  {health.springBootUp && health.goRouterUp ? 'LIVE' : 'DOWN'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Python Inference</span>
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <StatusDot state={health.pythonAiUp ? 'online' : 'offline'} />
                  {health.pythonAiUp ? 'READY' : 'UNAVAILABLE'}
                </span>
              </div>
            </div>
          )}
        </div>
      </motion.aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 lg:hidden bg-black/60 backdrop-blur-sm no-print"
            onClick={() => setMobileOpen(false)}
          >
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="w-64 h-full bg-surface border-r border-border flex flex-col"
            >
              <div className="h-14 flex items-center justify-between px-4 border-b border-border">
                <span className="text-xs font-bold tracking-wide text-ink">AI-ROUTE VIVA</span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-1 text-muted hover:text-ink"
                  aria-label="Close navigation menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium',
                          isActive
                            ? 'bg-violet-500/15 text-ink border border-violet-500/25'
                            : 'text-muted hover:text-ink hover:bg-subtle'
                        )
                      }
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-14 sticky top-0 z-20 border-b border-border bg-canvas/85 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-border bg-surface text-muted hover:text-ink"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="text-muted hidden sm:inline">Control Plane</span>
              {breadcrumbs.map((bc, idx) => (
                <React.Fragment key={bc.to}>
                  <ChevronRight className="w-3.5 h-3.5 text-muted/60 hidden sm:inline shrink-0" />
                  <Link
                    to={bc.to}
                    className={cn(
                      'truncate',
                      idx === breadcrumbs.length - 1 ? 'font-semibold text-ink' : 'text-muted hover:text-ink'
                    )}
                  >
                    {bc.label}
                  </Link>
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Command Palette trigger */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden md:flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-muted hover:text-ink hover:border-slate-500/40 transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search routes or session...</span>
              <kbd className="rounded bg-elevated px-1.5 py-0.5 text-[10px] font-mono text-muted border border-border">
                Ctrl K
              </kbd>
            </button>

            {/* Real backend status pills */}
            <Link to="/settings" className="hidden sm:flex items-center gap-1.5">
              <Badge variant={health.springBootUp ? 'emerald' : 'rose'}>
                <StatusDot state={health.springBootUp ? 'online' : 'offline'} pulse={health.springBootUp} />
                API {health.springBootUp ? '8080' : 'DOWN'}
              </Badge>
              <Badge variant={health.pythonAiUp ? 'cyan' : 'amber'}>
                <StatusDot state={health.pythonAiUp ? 'online' : 'offline'} />
                AI {health.pythonAiUp ? '8001' : 'DOWN'}
              </Badge>
              <Badge variant={health.wsStatus === 'CONNECTED' ? 'violet' : 'amber'}>
                <StatusDot state={wsDotState} />
                WS
              </Badge>
            </Link>

            {/* Notification center */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="relative p-2 rounded-lg border border-border bg-surface text-muted hover:text-ink transition-colors"
                aria-label="Live event notifications"
              >
                <Bell className="w-4 h-4" />
                {events.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-cyan-400" />
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="absolute right-0 mt-2 w-80 rounded-xl border border-border bg-surface shadow-2xl p-3 z-40"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-border">
                      <span className="text-xs font-semibold text-ink">STOMP Event Stream</span>
                      {events.length > 0 && (
                        <button
                          type="button"
                          onClick={clearEvents}
                          className="text-[11px] text-muted hover:text-ink"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-border mt-1">
                      {events.length === 0 ? (
                        <p className="text-xs text-muted py-6 text-center">No WebSocket events received yet.</p>
                      ) : (
                        events.slice(0, 12).map((ev, i) => (
                          <div key={`${ev.timestamp}-${i}`} className="py-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] text-cyan-300">{ev.eventType}</span>
                              <span className="text-[10px] text-muted">{formatTimestamp(ev.timestamp)}</span>
                            </div>
                            {ev.sessionId && (
                              <p className="text-[11px] text-muted mt-0.5 truncate">Session: {ev.sessionId}</p>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-border bg-surface text-muted hover:text-ink transition-colors"
              aria-label="Toggle color theme"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Profile dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-ink hover:bg-elevated transition-colors"
              >
                <UserCircle2 className="w-4 h-4 text-violet-300" />
                <span className="hidden xl:inline">{operatorRole}</span>
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="absolute right-0 mt-2 w-56 rounded-xl border border-border bg-surface shadow-2xl p-2 z-40"
                  >
                    <div className="px-2.5 py-2 border-b border-border">
                      <p className="text-xs font-semibold text-ink">Local Console Operator</p>
                      <p className="text-[11px] text-muted">No auth token required in local profile</p>
                    </div>
                    <div className="pt-1.5 space-y-1">
                      {(['Proctor & Examiner', 'Infrastructure Admin'] as const).map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => {
                            setOperatorRole(role);
                            setProfileOpen(false);
                          }}
                          className={cn(
                            'w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors',
                            operatorRole === role
                              ? 'bg-violet-500/15 text-ink'
                              : 'text-muted hover:text-ink hover:bg-subtle'
                          )}
                        >
                          {role}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
};
