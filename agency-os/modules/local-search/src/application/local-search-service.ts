import { createAreaGeoService, type AreaGeoService } from './area-geo-service.js';
import type { LocalSearchDependencies } from './context.js';
import { createListingsService, type ListingsService } from './listings-service.js';
import { createPerformanceService, type PerformanceService } from './performance-service.js';
import { createRequestsService, type RequestsService } from './requests-service.js';
import { createReviewsService, type ReviewsService } from './reviews-service.js';

/**
 * The Local Search engine's use cases (ADR 0050, 0074): listings, ratings and performance, the brand's own reviews
 * and replies, review requests, area pages and GEO fact checks.
 */
export type LocalSearchService = ListingsService &
  PerformanceService &
  ReviewsService &
  RequestsService &
  AreaGeoService;

export function createLocalSearchService(deps: LocalSearchDependencies): LocalSearchService {
  return {
    ...createListingsService(deps),
    ...createPerformanceService(deps),
    ...createReviewsService(deps),
    ...createRequestsService(deps),
    ...createAreaGeoService(deps),
  };
}
