import type { AggregatedOccurrence, ProviderHealth, SourceRef } from '../../shared/schema';
import { analyzeSeatMap, statusFromSeatSummary } from '../../shared/scoring';
import { buildTrainSeatMap, buildTransportDemoData, type TrainModelCode } from '../../shared/transportData';

interface AmtrakStationStop {
  code?: string;
  name?: string;
  schDep?: string;
  schArr?: string;
}

interface AmtrakTrainRecord {
  trainNum?: string | number;
  routeName?: string;
  origCode?: string;
  destCode?: string;
  origName?: string;
  destName?: string;
  stations?: AmtrakStationStop[];
}

function classifyTrainModel(routeName: string): TrainModelCode {
  const lower = routeName.toLowerCase();
  if (lower.includes('acela')) return 'ACELA';
  if (lower.includes('eagle') || lower.includes('zephyr') || lower.includes('chief') || lower.includes('coast') || lower.includes('super')) {
    return 'SUPERLINER';
  }
  return 'REGIONAL';
}

/**
 * Parse public Amtrak GTFS / Amtraker JSON trains payload into normalized `train` occurrences
 * paired with matching Acela, Regional, or Superliner railcar seat maps.
 */
export function parseAmtrakTrainsPayload(
  payload: unknown,
  partySize: number,
  nowIso: string,
): AggregatedOccurrence[] {
  const source: SourceRef = {
    providerId: 'amtrak_gtfs',
    label: 'Amtrak GTFS',
    fullName: 'Amtrak Public Schedule Feed',
    supplied: ['live schedule metadata', 'railcar seat map estimate', 'facing & 4-top tables'],
    tier: 'seat_map',
    checkedAt: nowIso,
    fromCache: false,
    sourceUrl: 'https://mobilitydatabase.org/feeds/gtfs/mdb-11',
    priceBasis: 'unknown',
    transport: 'api',
  };

  const records: AmtrakTrainRecord[] = [];
  if (Array.isArray(payload)) {
    records.push(...(payload as AmtrakTrainRecord[]));
  } else if (payload && typeof payload === 'object') {
    for (const val of Object.values(payload as Record<string, unknown>)) {
      if (Array.isArray(val)) records.push(...(val as AmtrakTrainRecord[]));
      else if (val && typeof val === 'object') records.push(val as AmtrakTrainRecord);
    }
  }

  const out: AggregatedOccurrence[] = [];
  for (let i = 0; i < records.length && out.length < 6; i++) {
    const rec = records[i];
    const num = rec.trainNum != null ? String(rec.trainNum) : '';
    const routeName = rec.routeName?.trim() || 'Amtrak Service';
    if (!num) continue;

    const orig = rec.origCode || rec.stations?.[0]?.code || 'WAS';
    const dest = rec.destCode || rec.stations?.[rec.stations.length - 1]?.code || 'NYP';
    const routeLabel = `${orig} → ${dest}`;
    const modelCode = classifyTrainModel(routeName);
    const id = `amtrak-${num}-${i}`;
    const grid = buildTrainSeatMap({
      id,
      modelCode,
      operator: 'Amtrak',
      routeLabel,
      basePrice: modelCode === 'ACELA' ? 129 : 78,
      quietCar: modelCode === 'ACELA',
      source,
    });
    const summary = analyzeSeatMap(grid, partySize);
    const status = statusFromSeatSummary(summary, partySize);

    const rawDep = rec.stations?.[0]?.schDep;
    const startsAtLocal = rawDep && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawDep)
      ? rawDep.slice(0, 19)
      : '2026-12-17T09:05:00';
    const startsAtUtc = rawDep && rawDep.endsWith('Z') ? rawDep : `${startsAtLocal}Z`;

    out.push({
      id,
      category: 'train',
      title: `${routeLabel} · ${routeName} #${num}`,
      subtitle: `${grid.transportMeta?.modelName} · Live schedule + car estimate`,
      formatTags: [modelCode, routeName],
      venue: {
        id: `trn-${orig.toLowerCase()}`,
        name: rec.origName || `${orig} Station`,
        chain: 'Amtrak',
        address: routeLabel,
        city: orig,
        state: 'US',
        postalCode: '20002',
        lat: 38.8977,
        lng: -77.0063,
        distanceMiles: 5.1,
        venueTemplate: 'train',
      },
      startsAtLocal,
      startsAtUtc,
      dateKey: startsAtLocal.slice(0, 10),
      metadataSource: source,
      offers: [
        {
          providerId: 'amtrak_gtfs',
          providerName: source.fullName,
          tier: 'seat_map',
          status,
          listingCount: summary.openSeats,
          seatSummary: summary,
          seatMapId: grid.id,
          seatMap: grid,
          minPrice: null,
          maxPrice: null,
          medianPrice: null,
          priceBasis: 'unknown',
          currency: 'USD',
          bookingUrl: 'https://mobilitydatabase.org/feeds/gtfs/mdb-11',
          checkedAt: nowIso,
          source,
        },
      ],
      bestStatus: status,
      bestMinPrice: null,
      bestPriceOfferId: 'amtrak_gtfs',
      meetsPartySize: summary.maxAdjacentRun >= partySize,
      hasConflict: false,
    });
  }

  return out;
}

export async function fetchLiveTrains(
  opts: { postalCode: string; partySize: number },
  liveEnabled: boolean = process.env.ENABLE_LIVE_AMTRAK === '1',
): Promise<{ items: AggregatedOccurrence[]; health: ProviderHealth }> {
  const checkedAt = new Date().toISOString();

  if (liveEnabled) {
    try {
      const res = await fetch('https://api-v3.amtraker.com/v3/trains', { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`Amtrak feed HTTP ${res.status}`);
      const json = await res.json();
      const parsed = parseAmtrakTrainsPayload(json, opts.partySize, checkedAt);
      if (parsed.length > 0) {
        return {
          items: parsed,
          health: {
            providerId: 'amtrak_gtfs',
            label: 'Amtrak GTFS',
            fullName: 'Amtrak Public Schedule Feed',
            state: 'live',
            transport: 'api',
            checkedAt,
          },
        };
      }
    } catch (err) {
      const demo = buildTransportDemoData({ postalCode: opts.postalCode, partySize: opts.partySize, category: 'train' });
      return {
        items: demo.occurrences,
        health: {
          providerId: 'amtrak_gtfs',
          label: 'Amtrak GTFS',
          fullName: 'Amtrak Public Schedule Feed',
          state: 'degraded',
          transport: 'api',
          checkedAt,
          message: err instanceof Error ? err.message : 'Amtrak feed unavailable; showing demo consists',
        },
      };
    }
  }

  const demo = buildTransportDemoData({ postalCode: opts.postalCode, partySize: opts.partySize, category: 'train' });
  return {
    items: demo.occurrences,
    health: {
      providerId: 'amtrak_gtfs',
      label: 'Amtrak GTFS',
      fullName: 'Amtrak Public GTFS Feed',
      state: 'demo',
      transport: 'demo',
      checkedAt,
      message: 'Showing sample Acela, Regional & Superliner consists. Set ENABLE_LIVE_AMTRAK=1 for live public feed.',
    },
  };
}
