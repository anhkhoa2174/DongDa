import { ReportsPage } from './pages/ReportsPage';
import { ReportsLivePage } from './pages/ReportsLivePage';
import { ProfitReportPage } from './pages/ProfitReportPage';

export const reportsRoutes = [
  { path: 'reports', element: <ReportsPage /> },
  { path: 'reports/summary', element: <ReportsLivePage /> },
  { path: 'reports/profit', element: <ProfitReportPage /> },
];
