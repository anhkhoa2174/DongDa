import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { contributionApi, type ContributionParams } from '../api/contribution.api';

export function useContributionReport(params: ContributionParams) {
  return useQuery({
    queryKey: ['reports', 'contribution', params],
    queryFn: () => contributionApi.get(params),
    placeholderData: keepPreviousData,
  });
}
