// Live trust data for the homepage (GET /home/trust, fetched on the server,
// cached 15 s so the admin review switch applies almost at once): rating summary, latest reviews with text, the cleaner's pay
// share and the free cancellation window. Null when the API is unreachable –
// the sections that depend on it are then simply not rendered.
import type { HomeTrust } from '@/lib/types';
import { serverApiGet } from '../(site)/_shared/server-api';

/** Show whatever real reviews exist; with none the review sections are hidden */
export const MIN_REVIEWS_FOR_RATING = 1;

export const fetchHomeTrust = () => serverApiGet<HomeTrust>('/home/trust', { revalidate: 0 });

/** Rating summary to display, or null when it must stay hidden */
export function visibleRating(trust: HomeTrust | null) {
  const rating = trust?.rating;
  if (!rating || rating.average == null || rating.count < MIN_REVIEWS_FOR_RATING) return null;
  return { average: rating.average, count: rating.count };
}
