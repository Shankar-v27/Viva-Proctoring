import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Bell,
  BookOpen,
  ChevronRight,
  ClipboardCheck,
  Cpu,
  FileText,
  Gauge,
  GitBranch,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Search,
  ShieldCheck,
  Sun,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { cn, formatTimestamp } from '@/utils/cn';
import { useInfraHealth } from '@/hooks/useInfraHealth';
import { useTheme } from '@/hooks/useTheme';
import { useAuth } from '@/lib/auth/AuthContext';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';
import { Badge, StatusDot } from '@/components/ui/Primitives';
import { CommandPalette } from '@/components/ui/CommandPalette';

interface NavEntry {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
  matchTab?: string;
}

interface NavGroup {
  heading: string;
  items: NavEntry[];
}

const ROUTE_TITLES: Record<string, string> = {
  management: 'Management',
  dashboard: 'Overview',
  students: 'Students',
  'question-bank': 'Question Bank',
  sessions: 'Viva Sessions',
  monitoring: 'Live Monitoring',
  proctoring: 'Proctoring',
  evaluation: 'AI Evaluation',
  routing: 'AI Infrastructure',
  reports: 'Reports',
  users: 'User Accounts',
};

export const ManagementShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const health = useInfraHealth();
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const { events, clearEvents } = useVivaSocket();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    return typeof window !== 'undefined' && window.localStorage.getItem('airoute_sidebar_collapsed') === 'true';
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const navGroups: NavGroup[] = useMemo(() => {
    const groups: NavGroup[] = [
      {
        heading: 'Overview',
        items: [{ to: '/management/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true }],
      },
      {
        heading: 'Exam Management',
        items: [
          { to: '/management/sessions', label: 'Viva Sessions', icon: Layers },
          { to: '/management/students', label: 'Students', icon: Users },
          { to: '/management/question-bank', label: 'Question Bank', icon: BookOpen },
          { to: '/management/monitoring', label: 'Live Monitoring', icon: Activity },
          { to: '/management/proctoring', label: 'Proctoring', icon: ShieldCheck },
          { to: '/management/evaluation', label: 'AI Evaluation', icon: ClipboardCheck },
          { to: '/management/reports', label: 'Reports', icon: FileText },
        ],
      },
      {
        heading: 'AI Infrastructure',
        items: [
          { to: '/management/routing', label: 'AI Router', icon: GitBranch, matchTab: 'PIPELINE' },
          { to: '/management/routing?tab=ADAPTIVE', label: 'Adaptive Profiles', icon: Gauge, matchTab: 'ADAPTIVE' },
          { to: '/management/routing?tab=SCHEDULER', label: 'Fair Scheduler', icon: Scale, matchTab: 'SCHEDULER' },
        ],
      },
    ];
    if (user?.role === 'ADMIN') {
      groups.push({
        heading: 'Administration',
        items: [{ to: '/management/users', label: 'User Accounts', icon: UserCog }],
      });
    }
    return groups;
  }, [user?.role]);

  useEffect(() => {
    window.localStorage.setItem('airoute_sidebar_collapsed', String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
    setNotifOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const currentTab = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return (params.get('tab') || 'PIPELINE').toUpperCase();
  }, [location.search]);

  const isNavActive = (entry: NavEntry, routerActive: boolean) => {
    if (entry.matchTab) {
      return location.pathname.startsWith('/management/routing') && currentTab === entry.matchTab;
    }
    return routerActive;
  };

  const breadcrumbs = useMemo(() => {
    const segments = location.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return [{ label: 'Dashboard', to: '/management/dashboard' }];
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

  const handleLogout = async () => {
    await logout();
    navigate('/management/login', { replace: true });
  };

  const userInitials = (user?.fullName || user?.username || 'M')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="h-dvh w-full overflow-hidden flex bg-canvas text-ink print:h-auto print:overflow-visible">
      {/* Desktop Fixed Sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 68 : 248 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        className="hidden lg:flex flex-col shrink-0 border-r border-border bg-surface h-full overflow-hidden z-30 no-print"
      >
        <div className="h-[60px] shrink-0 flex items-center justify-between px-3.5 border-b border-border">
          <Link to="/management/dashboard" className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-md bg-brand text-white flex items-center justify-center shrink-0">
              <Cpu className="w-4 h-4" />
            </div>
            {!collapsed && (
              <div className="min-w-0 leading-tight">
                <p className="text-[13px] font-semibold tracking-tight text-ink truncate">AI-ROUTE VIVA</p>
                <p className="text-[11px] text-muted truncate">Management Console</p>
              </div>
            )}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle transition-colors"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-3 space-y-5" aria-label="Main navigation">
          {navGroups.map((group) => (
            <div key={group.heading} className="space-y-0.5">
              {!collapsed && (
                <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-disabled">
                  {group.heading}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) => {
                      const active = isNavActive(item, isActive);
                      return cn(
                        'relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-brand-soft text-brand'
                          : 'text-ink-secondary hover:text-ink hover:bg-subtle',
                        collapsed && 'justify-center px-0 py-2'
                      );
                    }}
                  >
                    {({ isActive }) => {
                      const active = isNavActive(item, isActive);
                      return (
                        <>
                          {active && !collapsed && (
                            <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-brand" />
                          )}
                          <Icon className={cn('w-4 h-4 shrink-0', active ? 'text-brand' : 'text-muted')} />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </>
                      );
                    }}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="shrink-0 p-2.5 border-t border-border space-y-2">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2 py-1">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle transition-colors"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
              <StatusDot state={health.goRouterUp && health.springBootUp ? 'online' : 'offline'} pulse />
            </div>
          ) : (
            <div className="rounded-md border border-border bg-elevated/60 px-3 py-2 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-muted">Control Plane + Router</span>
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <StatusDot state={health.springBootUp && health.goRouterUp ? 'online' : 'offline'} pulse />
                  {health.springBootUp && health.goRouterUp ? 'Live' : 'Offline'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Local AI Engine</span>
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <StatusDot state={health.pythonAiUp ? 'online' : 'offline'} />
                  {health.pythonAiUp ? 'Ready' : 'Offline'}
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
            className="fixed inset-0 z-50 lg:hidden bg-ink/35 no-print"
            onClick={() => setMobileOpen(false)}
          >
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className="w-[272px] max-w-[85vw] h-full bg-surface border-r border-border flex flex-col shadow-dropdown"
            >
              <div className="h-[60px] flex items-center justify-between px-4 border-b border-border">
                <div className="flex items-center gap-2.5">
                  <div className="h-7 w-7 rounded-md bg-brand text-white flex items-center justify-center">
                    <Cpu className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-semibold text-ink">AI-ROUTE VIVA</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle"
                  aria-label="Close navigation menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-5 overflow-y-auto">
                {navGroups.map((group) => (
                  <div key={group.heading} className="space-y-0.5">
                    <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-disabled">
                      {group.heading}
                    </p>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          className={({ isActive }) => {
                            const active = isNavActive(item, isActive);
                            return cn(
                              'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
                              active ? 'bg-brand-soft text-brand' : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                            );
                          }}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                ))}
              </nav>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden print:h-auto print:overflow-visible">
        <header className="h-[60px] w-full shrink-0 z-20 border-b border-border bg-surface px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-3 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden shrink-0 p-2 rounded-md border border-border-strong bg-surface text-ink-secondary hover:bg-subtle"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0 overflow-hidden">
              {breadcrumbs.map((bc, idx) => (
                <React.Fragment key={bc.to}>
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-disabled hidden sm:inline shrink-0" />}
                  <Link
                    to={bc.to}
                    className={cn(
                      'truncate',
                      idx === breadcrumbs.length - 1
                        ? 'font-semibold text-ink'
                        : 'text-muted hover:text-ink hidden sm:inline'
                    )}
                  >
                    {bc.label}
                  </Link>
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="md:hidden h-8 w-8 flex items-center justify-center rounded-md border border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink transition-colors"
              aria-label="Quick search"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden md:flex items-center gap-2 h-8 rounded-md border border-border-strong bg-canvas px-2.5 text-xs text-muted hover:text-ink hover:border-border-strong transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search…</span>
              <kbd className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-mono text-muted border border-border">
                Ctrl K
              </kbd>
            </button>

            <Link to="/management/routing" className="hidden md:flex items-center gap-1.5 shrink-0" title="Open AI Infrastructure Console">
              <Badge variant={health.springBootUp ? 'success' : 'critical'}>
                <StatusDot state={health.springBootUp ? 'online' : 'offline'} pulse={health.springBootUp} />
                API
              </Badge>
              <Badge variant={health.pythonAiUp ? 'brand' : 'warning'}>
                <StatusDot state={health.pythonAiUp ? 'online' : 'offline'} />
                AI
              </Badge>
              <Badge variant={health.wsStatus === 'CONNECTED' ? 'success' : 'warning'}>
                <StatusDot state={wsDotState} />
                WS
              </Badge>
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative h-8 w-8 flex items-center justify-center rounded-md border border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink transition-colors"
                aria-label="Live event notifications"
              >
                <Bell className="w-4 h-4" />
                {events.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-brand" />
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-surface shadow-dropdown p-3 z-40"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-border">
                      <span className="text-xs font-semibold text-ink">Live Event Stream</span>
                      {events.length > 0 && (
                        <button type="button" onClick={clearEvents} className="text-xs text-muted hover:text-ink">
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-border-subtle mt-1">
                      {events.length === 0 ? (
                        <p className="text-xs text-muted py-6 text-center">No live events received yet.</p>
                      ) : (
                        events.slice(0, 12).map((ev, i) => (
                          <div key={`${ev.timestamp}-${i}`} className="py-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-medium text-brand">{ev.eventType}</span>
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

            <button
              type="button"
              onClick={toggleTheme}
              className="h-8 w-8 flex items-center justify-center rounded-md border border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink transition-colors"
              aria-label="Toggle color theme"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <div className="flex items-center gap-2 h-8 rounded-md border border-border bg-surface pl-1.5 pr-2 text-xs">
              <span className="h-5 w-5 rounded bg-brand-soft text-brand font-semibold text-[10px] flex items-center justify-center shrink-0">
                {userInitials}
              </span>
              <span className="hidden lg:inline font-medium text-ink max-w-[120px] truncate">
                {user?.fullName || user?.username}
              </span>
              <Badge variant={user?.role === 'ADMIN' ? 'brand' : 'neutral'} className="hidden sm:inline-flex">
                {user?.role}
              </Badge>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="ml-0.5 p-0.5 text-muted hover:text-state-critical transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-5 lg:p-6 print:overflow-visible print:h-auto">
          <div className="max-w-[1440px] w-full mx-auto min-w-0">
            <Outlet />
          </div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
};
