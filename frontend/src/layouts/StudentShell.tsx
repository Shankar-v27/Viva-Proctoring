import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { FileCheck2, GraduationCap, LayoutList, LogOut, Moon, Shield, Sun } from 'lucide-react';
import { useAuth } from '@/lib/auth/AuthContext';
import { useTheme } from '@/hooks/useTheme';
import { Badge } from '@/components/ui/Primitives';
import { cn } from '@/utils/cn';

export const StudentShell: React.FC = () => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/student/login', { replace: true });
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <header className="h-14 sticky top-0 z-20 border-b border-border bg-surface/90 backdrop-blur-md px-4 lg:px-8 flex items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
              <GraduationCap className="w-4 h-4 text-cyan-300" />
            </div>
            <div>
              <p className="text-xs font-bold tracking-wide text-ink">AI-ROUTE VIVA</p>
              <p className="text-[10px] text-muted">Student Examination Portal</p>
            </div>
          </div>

          <nav className="flex items-center gap-1.5">
            <NavLink
              to="/student/dashboard"
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                  isActive ? 'bg-cyan-500/15 text-ink border border-cyan-400/30' : 'text-muted hover:text-ink hover:bg-subtle'
                )
              }
            >
              <LayoutList className="w-3.5 h-3.5" />
              My Viva Sessions
            </NavLink>
            <NavLink
              to="/student/results"
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                  isActive ? 'bg-cyan-500/15 text-ink border border-cyan-400/30' : 'text-muted hover:text-ink hover:bg-subtle'
                )
              }
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              My Results
            </NavLink>
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <Badge variant="emerald" className="hidden sm:inline-flex">
            <Shield className="w-3 h-3 mr-1" />
            Local Proctoring
          </Badge>

          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-lg border border-border bg-elevated text-muted hover:text-ink transition-colors"
            aria-label="Toggle color theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs">
            <span className="font-medium text-ink">{user?.fullName || user?.username}</span>
            {user?.studentId && <Badge variant="cyan">{user.studentId}</Badge>}
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="ml-1 text-muted hover:text-rose-300 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 p-4 lg:p-6 max-w-6xl w-full mx-auto">
        <Outlet />
      </main>
    </div>
  );
};
