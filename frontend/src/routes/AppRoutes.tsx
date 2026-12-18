import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ManagementShell } from '@/layouts/ManagementShell';
import { StudentShell } from '@/layouts/StudentShell';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { PortalGatewayPage } from '@/features/auth/PortalGatewayPage';
import { ManagementLoginPage } from '@/features/auth/ManagementLoginPage';
import { StudentLoginPage } from '@/features/auth/StudentLoginPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { StudentsPage } from '@/features/students/StudentsPage';
import { QuestionBankPage } from '@/features/question-bank/QuestionBankPage';
import { AdminUsersPage } from '@/features/users/AdminUsersPage';
import { SessionsPage } from '@/features/sessions/SessionsPage';
import { SessionDetailPage } from '@/features/sessions/SessionDetailPage';
import { LiveExamPage } from '@/features/examination/LiveExamPage';
import { MonitoringPage } from '@/features/monitoring/MonitoringPage';
import { ProctoringPage } from '@/features/proctoring/ProctoringPage';
import { EvaluationPage } from '@/features/evaluation/EvaluationPage';
import { RoutingPage } from '@/features/routing/RoutingPage';
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { StudentDashboardPage } from '@/features/student-portal/StudentDashboardPage';
import { StudentResultsPage } from '@/features/student-portal/StudentResultsPage';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

export const AppRoutes: React.FC = () => (
  <Routes>
    <Route path="/" element={<PortalGatewayPage />} />
    <Route path="/management/login" element={<ManagementLoginPage />} />
    <Route path="/student/login" element={<StudentLoginPage />} />

    {/* Management Portal (ADMIN & TEACHER) */}
    <Route
      path="/management"
      element={
        <ProtectedRoute allowedRoles={['ADMIN', 'TEACHER']} loginPath="/management/login">
          <ManagementShell />
        </ProtectedRoute>
      }
    >
      <Route index element={<Navigate to="/management/dashboard" replace />} />
      <Route
        path="dashboard"
        element={
          <ErrorBoundary>
            <DashboardPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="students"
        element={
          <ErrorBoundary>
            <StudentsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="question-bank"
        element={
          <ErrorBoundary>
            <QuestionBankPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="sessions"
        element={
          <ErrorBoundary>
            <SessionsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="sessions/:sessionId"
        element={
          <ErrorBoundary>
            <SessionDetailPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="monitoring"
        element={
          <ErrorBoundary>
            <MonitoringPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="proctoring"
        element={
          <ErrorBoundary>
            <ProctoringPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="evaluation"
        element={
          <ErrorBoundary>
            <EvaluationPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="routing"
        element={
          <ErrorBoundary>
            <RoutingPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="analytics"
        element={
          <ErrorBoundary>
            <AnalyticsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="reports"
        element={
          <ErrorBoundary>
            <ReportsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="reports/:sessionId"
        element={
          <ErrorBoundary>
            <ReportsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="settings"
        element={
          <ErrorBoundary>
            <SettingsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="users"
        element={
          <ProtectedRoute allowedRoles={['ADMIN']} loginPath="/management/login">
            <ErrorBoundary>
              <AdminUsersPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/management/dashboard" replace />} />
    </Route>

    {/* Student Portal (STUDENT only) */}
    <Route
      path="/student"
      element={
        <ProtectedRoute allowedRoles={['STUDENT']} loginPath="/student/login">
          <StudentShell />
        </ProtectedRoute>
      }
    >
      <Route index element={<Navigate to="/student/dashboard" replace />} />
      <Route
        path="dashboard"
        element={
          <ErrorBoundary>
            <StudentDashboardPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="viva/:sessionId"
        element={
          <ErrorBoundary>
            <LiveExamPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="results"
        element={
          <ErrorBoundary>
            <StudentResultsPage />
          </ErrorBoundary>
        }
      />
      <Route path="*" element={<Navigate to="/student/dashboard" replace />} />
    </Route>

    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
);
