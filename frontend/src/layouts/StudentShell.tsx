import React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { FileCheck2, GraduationCap, LayoutList, LogOut, Moon, Shield, Sun } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useTheme } from '@/hooks/useTheme';
import { Badge } from '@/components/ui/Primitives';
import { cn } from '@/utils/cn';

export const StudentShell: React.FC = () => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const isExamActive = location.pathname.startsWith('/student/viva/');

  const handleLogout = async () => {
    await logout();
    navigate('/student/login', { replace: true });
  };

  return (
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-canvas text-ink print:h-auto print:overflow-visible">
      <header className="h-[60px] w-full shrink-0 z-20 border-b border-border bg-surface px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-3 no-print">
        <div className="flex items-center gap-3 sm:gap-6 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="h-8 w-8 rounded-md bg-brand text-white flex items-center justify-center">
              <GraduationCap className="w-4 h-4" />
            </div>
            <div className="leading-tight">
              <p className="text-[13px] font-semibold tracking-tight text-ink">AI-ROUTE VIVA</p>
              <p className="text-[11px] text-muted hidden sm:block">Student Examination Portal</p>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1" aria-label="Student navigation">
            <NavLink
              to="/student/dashboard"
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  isActive ? 'bg-brand-soft text-brand' : 'text-ink-secondary hover:text-ink hover:bg-subtle'
                )
              }
            >
              <LayoutList className="w-4 h-4" />
              My Viva Sessions
            </NavLink>
            <NavLink
              to="/student/results"
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  isActive ? 'bg-brand-soft text-brand' : 'text-ink-secondary hover:text-ink hover:bg-subtle'
                )
              }
            >
              <FileCheck2 className="w-4 h-4" />
              My Results
            </NavLink>
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Badge variant="success" className="hidden sm:inline-flex">
            <Shield className="w-3 h-3" />
            Local Proctoring
          </Badge>

          <button
            type="button"
            onClick={toggleTheme}
            className="h-8 w-8 flex items-center justify-center rounded-md border border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink transition-colors"
            aria-label="Toggle color theme"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>

          <div className="flex items-center gap-2 h-8 rounded-md border border-border bg-surface px-2.5 text-xs">
            <span className="font-medium text-ink max-w-[110px] truncate hidden sm:inline">
              {user?.fullName || user?.username}
            </span>
            {user?.studentId && <Badge variant="brand">{user.studentId}</Badge>}
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="p-0.5 text-muted hover:text-state-critical transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className={cn('flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-5 lg:p-6 print:overflow-visible print:h-auto', !isExamActive && 'pb-20 md:pb-6')}>
        <div className="max-w-6xl w-full mx-auto min-w-0">
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom navigation for Student Portal (hidden during active exam) */}
      {!isExamActive && (
        <nav
          aria-label="Mobile student navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-20 border-t border-border bg-surface grid grid-cols-2 no-print"
        >
          <NavLink
            to="/student/dashboard"
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center py-2.5 text-[11px] font-medium gap-1 transition-colors',
                isActive ? 'text-brand bg-brand-soft/60' : 'text-muted'
              )
            }
          >
            <LayoutList className="w-4 h-4" />
            <span>Sessions</span>
          </NavLink>
          <NavLink
            to="/student/results"
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center py-2.5 text-[11px] font-medium gap-1 transition-colors',
                isActive ? 'text-brand bg-brand-soft/60' : 'text-muted'
              )
            }
          >
            <FileCheck2 className="w-4 h-4" />
            <span>Results</span>
          </NavLink>
        </nav>
      )}
    </div>
  );
};
