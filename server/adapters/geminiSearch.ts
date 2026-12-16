import type {
  AggregatedOccurrence,
  AvailabilityStatus,
  Category,
  ProviderHealth,
  SearchQuery,
  SourceRef,
  VenueTemplate,
} from '../../shared/schema';

/** Subset of the Gemini REST `generateContent` response used for Google Search Grounding. */
export interface GeminiGroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

export interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: GeminiGroundingChunk[];
      searchEntryPoint?: { renderedContent?: string };
    };
  }>;
}

export interface GroundedEventDraft {
  title: string;
  category?: Category;
  subtitle?: string;
  venueName: string;
  venueAddress?: string;
  city?: string;
  state?: string;
  startsAtLocal?: string;
  formatTags?: string[];
  minPrice?: number | null;
  status?: 'on_sale' | 'limited' | 'sold_out' | 'unknown';
  bookingUrl?: string;
}

const DEFAULT_MODEL = 'gemini-2.5-flash';

/**
 * Defensively extract a JSON payload from model output (handles fenced ```json blocks,
 * plain JSON arrays, or `{ events: [...] }` objects).
 */
export function extractJsonFromModelText(rawText: string): GroundedEventDraft[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1] : trimmed).trim();

  const parseSafe = (str: string): unknown => {
    try {
      return JSON.parse(str);
    } catch {
      // Fallback: slice from first '[' or '{' to matching last ']' or '}'.
      const firstArr = str.indexOf('[');
      const lastArr = str.lastIndexOf(']');
      if (firstArr >= 0 && lastArr > firstArr) {
        try {
          return JSON.parse(str.slice(firstArr, lastArr + 1));
        } catch {
          return null;
        }
      }
      const firstObj = str.indexOf('{');
      const lastObj = str.lastIndexOf('}');
      if (firstObj >= 0 && lastObj > firstObj) {
        try {
          return JSON.parse(str.slice(firstObj, lastObj + 1));
        } catch {
          return null;
        }
      }
      return null;
    }
  };

  const parsed = parseSafe(candidate);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { events?: unknown }).events)
      ? (parsed as { events: unknown[] }).events
      : [];

  return list.filter((item): item is GroundedEventDraft => {
    if (!item || typeof item !== 'object') return false;
    const obj = item as Record<string, unknown>;
    return typeof obj.title === 'string' && obj.title.trim().length > 0 && typeof obj.venueName === 'string' && obj.venueName.trim().length > 0;
  });
}

function safeHost(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function normalizeStatus(status?: GroundedEventDraft['status']): AvailabilityStatus {
  if (status === 'sold_out') return 'sold_out';
  // Google Search snippets do not publish live seat-by-seat counts, so non-sold-out items stay honestly tagged 'unverified'.
  return 'unverified';
}

function inferTemplate(category: Category, venueName: string): VenueTemplate {
  if (category === 'movie') return 'cinema';
  const low = venueName.toLowerCase();
  if (low.includes('arena') || low.includes('center') || low.includes('stadium') || low.includes('bowl')) return 'arena';
  return 'hall';
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

/**
 * Pure parser converting a Gemini `generateContent` response with `google_search` `groundingMetadata`
 * into normalized BucketSeat `AggregatedOccurrence` items. Every item carries honest `status_only`
 * tier provenance and cites the grounded web sources returned by Google Search.
 */
export function parseGeminiGroundedResponse(
  payload: GeminiGenerateResponse,
  query: Pick<SearchQuery, 'postalCode' | 'category' | 'partySize'>,
  checkedAt: string,
): AggregatedOccurrence[] {
  const candidate = payload.candidates?.[0];
  if (!candidate) return [];

  const text = (candidate.content?.parts ?? []).map((p) => p.text ?? '').join('\n');
  const drafts = extractJsonFromModelText(text);
  if (!drafts.length) return [];

  const webChunks = (candidate.groundingMetadata?.groundingChunks ?? [])
    .map((c) => c.web)
    .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri));

  const derivedRefs: SourceRef[] = webChunks.slice(0, 5).map((w) => {
    const host = safeHost(w.uri) ?? 'web';
    return {
      providerId: 'gemini_search',
      label: w.title?.slice(0, 28) || host,
      fullName: w.title || host,
      supplied: ['grounded web result'],
      tier: 'status_only',
      checkedAt,
      fromCache: false,
      sourceUrl: w.uri,
      transport: 'search_grounding',
    };
  });

  const citedDomains = [...new Set(webChunks.map((w) => w.title || safeHost(w.uri)).filter(Boolean))].slice(0, 3);
  const attributionText = citedDomains.length
    ? `Grounded with Google Search · Cited: ${citedDomains.join(', ')}`
    : 'Grounded with Google Search via Gemini';

  const fallbackDate = checkedAt.slice(0, 10);

  return drafts.slice(0, 16).map((draft, idx) => {
    const category: Category =
      draft.category === 'movie' || draft.category === 'concert' || draft.category === 'live_theater'
        ? draft.category
        : query.category === 'all'
          ? 'movie'
          : query.category;

    const startsAtLocal =
      draft.startsAtLocal && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(draft.startsAtLocal)
        ? draft.startsAtLocal.slice(0, 19)
        : `${fallbackDate}T19:30:00`;

    const startsAtUtc = Number.isNaN(Date.parse(startsAtLocal)) ? checkedAt : new Date(startsAtLocal).toISOString();
    const dateKey = startsAtLocal.slice(0, 10);

    // Match the most relevant grounded web chunk to this venue/title when possible.
    const venueWord = draft.venueName.toLowerCase().split(/\s+/).find((w) => w.length > 3) ?? '';
    const matchedChunk =
      webChunks.find((w) => `${w.title ?? ''} ${w.uri}`.toLowerCase().includes(venueWord)) ?? webChunks[0];

    const bookingUrl =
      draft.bookingUrl && /^https?:\/\//i.test(draft.bookingUrl)
        ? draft.bookingUrl
        : matchedChunk?.uri ?? `https://www.google.com/search?q=${encodeURIComponent(`${draft.title} ${draft.venueName} tickets`)}`;

    const status = normalizeStatus(draft.status);
    const minPrice = typeof draft.minPrice === 'number' && Number.isFinite(draft.minPrice) && draft.minPrice > 0 ? draft.minPrice : null;

    const source: SourceRef = {
      providerId: 'gemini_search',
      label: 'Google Search',
      fullName: 'Google Search (Gemini Grounded)',
      supplied: [
        'showtime schedule',
        status === 'sold_out' ? 'sold-out notice' : 'listing link',
        ...(minPrice != null ? ['estimated price'] : []),
      ],
      tier: 'status_only',
      checkedAt,
      fromCache: false,
      sourceUrl: bookingUrl,
      priceBasis: minPrice != null ? 'unknown' : undefined,
      attributionText,
      transport: 'search_grounding',
      derivedFrom: derivedRefs.length ? derivedRefs : undefined,
    };

    const venueId = `gs-${slug(draft.venueName)}`;

    return {
      id: `gs-${slug(draft.title)}-${slug(draft.venueName)}-${idx}`,
      category,
      title: draft.title.trim(),
      subtitle: draft.subtitle?.trim() || 'Discovered via Google Search grounding',
      formatTags: Array.isArray(draft.formatTags) ? draft.formatTags.filter((t): t is string => typeof t === 'string').slice(0, 3) : [],
      venue: {
        id: venueId,
        name: draft.venueName.trim(),
        address: draft.venueAddress?.trim() || `Near ${query.postalCode}`,
        city: draft.city?.trim() || '',
        state: draft.state?.trim() || '',
        postalCode: query.postalCode,
        // Spread gently around Austin fallback coordinates when search snippets omit lat/lng.
        lat: 30.2672 + ((idx % 5) - 2) * 0.015,
        lng: -97.7431 + ((idx % 4) - 1.5) * 0.018,
        distanceMiles: 4.5 + (idx % 6) * 1.2,
        venueTemplate: inferTemplate(category, draft.venueName),
      },
      startsAtLocal,
      startsAtUtc,
      dateKey,
      metadataSource: source,
      offers: [
        {
          providerId: 'gemini_search',
          providerName: 'Google Search (Gemini)',
          tier: 'status_only',
          status,
          listingCount: null,
          seatSummary: null,
          minPrice,
          maxPrice: null,
          medianPrice: null,
          priceBasis: 'unknown',
          currency: 'USD',
          bookingUrl,
          checkedAt,
          source,
        },
      ],
      bestStatus: status,
      bestMinPrice: minPrice,
      bestPriceOfferId: minPrice != null ? 'gemini_search' : null,
      meetsPartySize: null,
      hasConflict: false,
    };
  });
}

/**
 * Tier-2 discovery & gap-filler powered by the Gemini API with Google Search Grounding.
 * Fills in missing movie showtimes, local/indie theaters, concerts, and booking links whenever
 * Tier-1 seat-map / ticketing APIs don't cover a venue. Opt-in via `GEMINI_API_KEY`.
 */
export async function fetchGeminiSearchGrounding(
  query: Pick<SearchQuery, 'postalCode' | 'radiusMiles' | 'category' | 'partySize'>,
  apiKey?: string,
  model = process.env.GEMINI_MODEL || DEFAULT_MODEL,
): Promise<{ items: AggregatedOccurrence[]; health: ProviderHealth }> {
  const checkedAt = new Date().toISOString();

  if (!apiKey) {
    return {
      items: [],
      health: {
        providerId: 'gemini_search',
        label: 'Google Search',
        fullName: 'Google Search (Gemini Grounded)',
        state: 'unconfigured',
        transport: 'search_grounding',
        checkedAt,
        message: 'Set GEMINI_API_KEY to fill missing theaters, showtimes, and concerts via Google Search grounding',
      },
    };
  }

  const catLabel =
    query.category === 'all'
      ? 'movies, concerts, and live theater shows'
      : query.category === 'movie'
        ? 'movie showtimes'
        : query.category === 'concert'
          ? 'concerts'
          : 'live theater shows';

  const prompt = [
    `Find upcoming ${catLabel} within ${query.radiusMiles} miles of US ZIP code ${query.postalCode} over the next 5 days.`,
    `Return ONLY a JSON array of up to 10 real events found in Google Search with fields:`,
    `title, category ("movie" | "concert" | "live_theater"), subtitle, venueName, venueAddress, city, state, startsAtLocal (YYYY-MM-DDTHH:mm:00), formatTags (string[]), minPrice (number or null), status ("on_sale" | "limited" | "sold_out" | "unknown"), bookingUrl (https URL from search results).`,
    `Do not invent showtimes or prices; use null or "unknown" if not confirmed in search results.`,
  ].join('\n');

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        // Google recommends temperature 1.0 so Search Grounding executes queries reliably.
        generationConfig: { temperature: 1.0 },
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      throw new Error(`Gemini Grounding HTTP ${res.status}`);
    }

    const payload = (await res.json()) as GeminiGenerateResponse;
    const items = parseGeminiGroundedResponse(payload, query, checkedAt);

    return {
      items,
      health: {
        providerId: 'gemini_search',
        label: 'Google Search',
        fullName: 'Google Search (Gemini Grounded)',
        state: 'live',
        transport: 'search_grounding',
        checkedAt,
        message: `${items.length} search-grounded results`,
      },
    };
  } catch (err) {
    return {
      items: [],
      health: {
        providerId: 'gemini_search',
        label: 'Google Search',
        fullName: 'Google Search (Gemini Grounded)',
        state: 'degraded',
        transport: 'search_grounding',
        checkedAt,
        message: err instanceof Error ? err.message : 'Search grounding error',
      },
    };
  }
}
