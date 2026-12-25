import type {
  AggregatedOccurrence,
  ProviderHealth,
  SeatCell,
  SeatFeature,
  SeatMapGrid,
  SourceRef,
  TransportMeta,
} from '../../shared/schema';
import { analyzeSeatMap, statusFromSeatSummary } from '../../shared/scoring';
import {
  buildAircraftSeatMap,
  buildTransportDemoData,
  resolveAreaAirport,
  type AircraftModelCode,
} from '../../shared/transportData';

interface DuffelElement {
  type?: string;
  designator?: string;
  name?: string;
  available_services?: Array<{ id?: string; total_amount?: string; total_currency?: string }>;
  disclosures?: string[];
}

interface DuffelRow {
  sections?: Array<{ elements?: DuffelElement[] }>;
}

interface DuffelCabin {
  cabin_class?: string;
  aisles?: number;
  wings?: { first_row_index?: number; last_row_index?: number };
  rows?: DuffelRow[];
}

function mapIcaoToModel(code: string | undefined): AircraftModelCode {
  const c = (code ?? '').toUpperCase();
  if (c.includes('789') || c.includes('788') || c.includes('78')) return 'B787-9';
  if (c.includes('38M') || c.includes('738') || c.includes('739') || c.includes('73')) return 'B737-MAX8';
  if (c.includes('E75') || c.includes('E175') || c.includes('E90')) return 'E175';
  return 'A321neo';
}

/**
 * Parse a Duffel `/air/seat_maps` response into BucketSeat's canonical SeatMapGrid.
 * Handles seat, empty, bassinet, exit_row, lavatory, galley, and wings row metadata.
 */
export function parseDuffelSeatMap(
  payload: unknown,
  source: SourceRef,
  metaOverrides?: Partial<TransportMeta>,
): SeatMapGrid | null {
  const root = payload as { data?: Array<{ id?: string; cabins?: DuffelCabin[] }> } | null;
  const mapObj = Array.isArray(root?.data) ? root.data[0] : (payload as { id?: string; cabins?: DuffelCabin[] } | null);
  const cabins = mapObj?.cabins;
  if (!Array.isArray(cabins) || cabins.length === 0) return null;

  const cells: SeatCell[] = [];
  const exitRows: number[] = [];
  const lavatoryRows: number[] = [];
  const galleyRows: number[] = [];
  const cabinZones: NonNullable<TransportMeta['cabinZones']> = [];
  let wingRowRange: [number, number] | undefined;
  let globalRow = 0;
  let maxCols = 0;
  let sampleLetters: string[] = [];

  for (const cabin of cabins) {
    const startRow = globalRow;
    const cabinClassRaw = (cabin.cabin_class ?? 'economy').toLowerCase();
    const cabinClass: SeatCell['cabinClass'] = cabinClassRaw.includes('first')
      ? 'first'
      : cabinClassRaw.includes('business')
        ? 'business'
        : cabinClassRaw.includes('premium')
          ? 'extra_legroom'
          : 'economy';

    if (cabin.wings?.first_row_index != null && cabin.wings?.last_row_index != null) {
      wingRowRange = [startRow + cabin.wings.first_row_index, startRow + cabin.wings.last_row_index];
    }

    const rows = cabin.rows ?? [];
    for (let ri = 0; ri < rows.length; ri++) {
      const row = rows[ri];
      const sections = row.sections ?? [];
      let col = 0;
      let seatNum = 1;
      const rowLetters: string[] = [];
      let rowLabel = String(globalRow + 1);
      let rowHasSeat = false;

      for (let si = 0; si < sections.length; si++) {
        if (si > 0) {
          rowLetters.push('');
          cells.push({
            id: `${globalRow + 1}-aisle-${col}`,
            rowLabel,
            rowIndex: globalRow,
            colIndex: col++,
            seatNumber: null,
            state: 'aisle',
            kind: 'standard',
          });
        }
        const elements = sections[si].elements ?? [];
        for (let ei = 0; ei < elements.length; ei++) {
          const el = elements[ei];
          const type = el.type ?? 'empty';
          if (type === 'exit_row' && !exitRows.includes(globalRow)) exitRows.push(globalRow);
          if (type === 'lavatory' && !lavatoryRows.includes(globalRow)) lavatoryRows.push(globalRow);
          if (type === 'galley' && !galleyRows.includes(globalRow)) galleyRows.push(globalRow);

          if (type === 'seat' && el.designator) {
            rowHasSeat = true;
            const m = /^(\d+)([A-Z])$/i.exec(el.designator);
            rowLabel = m ? m[1] : rowLabel;
            const letter = m ? m[2].toUpperCase() : String.fromCharCode(65 + ei);
            rowLetters.push(letter);

            const avail = Array.isArray(el.available_services) && el.available_services.length > 0;
            const svc = avail ? el.available_services![0] : undefined;
            const price = svc?.total_amount ? Math.round(Number(svc.total_amount)) : undefined;
            const isWindow = (si === 0 && ei === 0) || (si === sections.length - 1 && ei === elements.length - 1);
            const isAisle = !isWindow && (ei === 0 || ei === elements.length - 1);
            const isOverWing = wingRowRange ? globalRow >= wingRowRange[0] && globalRow <= wingRowRange[1] : false;
            const disclosures = (el.disclosures ?? []).join(' ').toLowerCase();

            const features: SeatFeature[] = ['power_outlet'];
            if (isWindow) features.push('window');
            if (isAisle) features.push('aisle');
            if (!isWindow && !isAisle) features.push('middle');
            if (isOverWing) features.push('over_wing');
            if (disclosures.includes('exit')) features.push('exit_row');
            if (disclosures.includes('limited recline')) features.push('limited_recline');

            const isNoWindow = disclosures.includes('no window') || disclosures.includes('missing window');
            const windowAlignment: SeatCell['windowAlignment'] = isWindow
              ? isNoWindow
                ? 'wall'
                : 'aligned'
              : isAisle
                ? 'aisle'
                : 'middle';

            const pitchInches =
              cabinClass === 'business'
                ? 44
                : cabinClass === 'first'
                  ? 38
                  : disclosures.includes('extra legroom') || disclosures.includes('exit')
                    ? 36
                    : 31;

            cells.push({
              id: el.designator.toUpperCase(),
              rowLabel,
              rowIndex: globalRow,
              colIndex: col++,
              seatNumber: seatNum++,
              seatLabel: el.designator.toUpperCase(),
              state: avail ? 'open' : 'taken',
              kind: cabinClass === 'economy' ? 'standard' : 'premium',
              price: Number.isFinite(price) ? price : undefined,
              cabinClass,
              pitchInches,
              windowAlignment,
              facing: 'forward',
              features,
            });
          } else {
            rowLetters.push('');
            cells.push({
              id: `${globalRow + 1}-empty-${col}`,
              rowLabel,
              rowIndex: globalRow,
              colIndex: col++,
              seatNumber: null,
              state: 'aisle',
              kind: 'standard',
            });
          }
        }
      }

      if (col > maxCols) maxCols = col;
      if (rowHasSeat && rowLetters.length > sampleLetters.length) sampleLetters = rowLetters;
      globalRow++;
    }

    cabinZones.push({
      label: cabinClassRaw.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
      startRow,
      endRow: Math.max(startRow, globalRow - 1),
    });
  }

  if (globalRow === 0 || maxCols === 0) return null;

  const modelCode = metaOverrides?.modelCode ?? 'A321neo';
  const routeLabel = metaOverrides?.routeLabel ?? 'LIVE → DEST';

  return {
    id: mapObj?.id ? `duffel-${mapObj.id}` : 'duffel-seat-map',
    rows: globalRow,
    cols: maxCols,
    screenLabel: `NOSE · ${modelCode} (${routeLabel})`,
    venueTemplate: 'aircraft',
    cells,
    source,
    transportMeta: {
      vehicleType: 'aircraft',
      modelCode,
      modelName: metaOverrides?.modelName ?? modelCode,
      operator: metaOverrides?.operator ?? source.fullName,
      routeLabel,
      wingRowRange: metaOverrides?.wingRowRange ?? wingRowRange,
      exitRows: metaOverrides?.exitRows ?? exitRows,
      lavatoryRows: metaOverrides?.lavatoryRows ?? lavatoryRows,
      galleyRows: metaOverrides?.galleyRows ?? galleyRows,
      columnLetters: metaOverrides?.columnLetters ?? sampleLetters,
      cabinZones: metaOverrides?.cabinZones ?? cabinZones,
    },
  };
}

export async function fetchLiveFlights(
  opts: { postalCode: string; partySize: number },
  env: { duffelApiKey?: string; airlabsApiKey?: string } = {
    duffelApiKey: process.env.DUFFEL_API_KEY,
    airlabsApiKey: process.env.AIRLABS_API_KEY,
  },
): Promise<{ items: AggregatedOccurrence[]; health: ProviderHealth }> {
  const checkedAt = new Date().toISOString();
  const airport = resolveAreaAirport(opts.postalCode);

  if (env.airlabsApiKey) {
    try {
      const url = `https://airlabs.co/api/v9/schedules?dep_iata=${encodeURIComponent(airport.iata)}&api_key=${encodeURIComponent(env.airlabsApiKey)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`AirLabs HTTP ${res.status}`);
      const json = (await res.json()) as {
        response?: Array<{
          flight_iata?: string;
          airline_iata?: string;
          arr_iata?: string;
          dep_time?: string;
          duration?: number;
          aircraft_icao?: string;
        }>;
      };
      const rows = (json.response ?? []).filter((r) => r.flight_iata && r.arr_iata).slice(0, 6);
      if (rows.length > 0) {
        const source: SourceRef = {
          providerId: 'airlabs',
          label: 'AirLabs',
          fullName: 'AirLabs Live Flight Schedules',
          supplied: ['live departures', 'aircraft ICAO type', 'estimated cabin map'],
          tier: 'seat_map',
          checkedAt,
          fromCache: false,
          sourceUrl: 'https://airlabs.co/docs/schedules',
          priceBasis: 'unknown',
          transport: 'api',
        };
        const items: AggregatedOccurrence[] = rows.map((r, i) => {
          const modelCode = mapIcaoToModel(r.aircraft_icao);
          const route = `${airport.iata} → ${r.arr_iata}`;
          const grid = buildAircraftSeatMap({
            id: `airlabs-${r.flight_iata}-${i}`,
            modelCode,
            operator: r.airline_iata ?? 'Airline',
            routeLabel: route,
            basePrice: 185,
            source,
          });
          const summary = analyzeSeatMap(grid, opts.partySize);
          const status = statusFromSeatSummary(summary, opts.partySize);
          const depLocal = r.dep_time ? r.dep_time.replace(' ', 'T') : `2026-12-17T0${8 + i}:00:00`;
          const startsAtLocal = depLocal.length === 16 ? `${depLocal}:00` : depLocal;
          return {
            id: `airlabs-${r.flight_iata}-${i}`,
            category: 'flight',
            title: `${route} · Flight ${r.flight_iata}`,
            subtitle: `${grid.transportMeta?.modelName} · Live schedule + cabin estimate`,
            runtimeMinutes: r.duration ?? 180,
            formatTags: [modelCode, 'Live schedule'],
            venue: {
              id: `air-${airport.iata.toLowerCase()}`,
              name: `${airport.name} (${airport.iata})`,
              chain: r.airline_iata,
              address: `Departing ${airport.iata}`,
              city: airport.city,
              state: airport.state,
              postalCode: opts.postalCode,
              lat: airport.lat,
              lng: airport.lng,
              distanceMiles: 6.8,
              venueTemplate: 'aircraft',
            },
            startsAtLocal,
            startsAtUtc: `${startsAtLocal}Z`,
            dateKey: startsAtLocal.slice(0, 10),
            metadataSource: source,
            offers: [
              {
                providerId: 'airlabs',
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
                bookingUrl: 'https://airlabs.co/docs/schedules',
                checkedAt,
                source,
              },
            ],
            bestStatus: status,
            bestMinPrice: null,
            bestPriceOfferId: 'airlabs',
            meetsPartySize: summary.maxAdjacentRun >= opts.partySize,
            hasConflict: false,
          };
        });
        return {
          items,
          health: {
            providerId: 'airlabs',
            label: 'AirLabs',
            fullName: 'AirLabs Live Flight Schedules',
            state: 'live',
            transport: 'api',
            checkedAt,
          },
        };
      }
    } catch (err) {
      const demo = buildTransportDemoData({ postalCode: opts.postalCode, partySize: opts.partySize, category: 'flight' });
      return {
        items: demo.occurrences,
        health: {
          providerId: 'airlabs',
          label: 'AirLabs',
          fullName: 'AirLabs Live Flight Schedules',
          state: 'degraded',
          transport: 'api',
          checkedAt,
          message: err instanceof Error ? err.message : 'AirLabs unavailable; showing demo flights',
        },
      };
    }
  }

  const demo = buildTransportDemoData({ postalCode: opts.postalCode, partySize: opts.partySize, category: 'flight' });
  const hasDuffel = Boolean(env.duffelApiKey);
  return {
    items: demo.occurrences,
    health: {
      providerId: 'duffel',
      label: 'Duffel',
      fullName: hasDuffel ? 'Duffel Air Seat Maps (Offer lookup ready)' : 'Duffel Air Seat Maps (Sandbox)',
      state: hasDuffel ? 'cached' : 'demo',
      transport: hasDuffel ? 'api' : 'demo',
      checkedAt,
      message: hasDuffel
        ? 'DUFFEL_API_KEY configured; pass an offer_id for live NDC cabins. Showing sandbox aircraft layouts.'
        : 'Showing sample A321neo, 787-9, 737 MAX 8 & E175 seat maps. Set DUFFEL_API_KEY on server for live NDC cabins.',
    },
  };
}
