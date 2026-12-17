import { apiRequest } from '@/api/client';
import type { VenueDetails } from '@/types/api';

/** Everything known about one venue (#372): opening hours, prices, setting, diets and access. */
export function getVenue(id: string | number, signal?: AbortSignal) {
  return apiRequest<VenueDetails>(`/api/venues/${encodeURIComponent(String(id))}`, { signal });
}
