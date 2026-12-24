import { ReportsPage } from './pages/ReportsPage';
import { ReportsLivePage } from './pages/ReportsLivePage';
import { ProfitReportPage } from './pages/ProfitReportPage';
import { ContributionScorePage } from './pages/ContributionScorePage';
import { RoleGuard } from '@/app/guards/RoleGuard';

export const reportsRoutes = [
  { path: 'reports', element: <ReportsPage /> },
  { path: 'reports/summary', element: <ReportsLivePage /> },
  { path: 'reports/profit', element: <ProfitReportPage /> },
  {
    path: 'reports/contribution',
    element: (
      <RoleGuard allowedRoles={['director']} requiredPermission="report.contribution">
        <ContributionScorePage />
      </RoleGuard>
    ),
  },
];
