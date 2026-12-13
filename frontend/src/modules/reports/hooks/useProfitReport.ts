import { useQuery } from '@tanstack/react-query';
import { profitApi, type ProfitReportParams } from '../api/profit.api';

export function useProfitReport(params: ProfitReportParams) {
  return useQuery({
    queryKey: ['reports', 'profit', params],
    queryFn: () => profitApi.get(params),
  });
}
