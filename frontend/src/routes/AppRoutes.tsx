import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/layouts/AppShell';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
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
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

export const AppRoutes: React.FC = () => (
  <Routes>
    <Route element={<AppShell />}>
      <Route
        path="/"
        element={
          <ErrorBoundary>
            <DashboardPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/sessions"
        element={
          <ErrorBoundary>
            <SessionsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/sessions/:sessionId"
        element={
          <ErrorBoundary>
            <SessionDetailPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/exam/:sessionId"
        element={
          <ErrorBoundary>
            <LiveExamPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/monitoring"
        element={
          <ErrorBoundary>
            <MonitoringPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/proctoring"
        element={
          <ErrorBoundary>
            <ProctoringPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/evaluation"
        element={
          <ErrorBoundary>
            <EvaluationPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/routing"
        element={
          <ErrorBoundary>
            <RoutingPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/analytics"
        element={
          <ErrorBoundary>
            <AnalyticsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/reports"
        element={
          <ErrorBoundary>
            <ReportsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/reports/:sessionId"
        element={
          <ErrorBoundary>
            <ReportsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="/settings"
        element={
          <ErrorBoundary>
            <SettingsPage />
          </ErrorBoundary>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Route>
  </Routes>
);
