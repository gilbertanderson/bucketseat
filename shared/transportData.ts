import { analyzeSeatMap, statusFromSeatSummary } from './scoring';
import type {
  AggregatedOccurrence,
  ProviderHealth,
  SearchQuery,
  SeatCell,
  SeatFeature,
  SeatMapGrid,
  SourceRef,
  TransportMeta,
} from './schema';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface AirportInfo {
  iata: string;
  name: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
}

export function resolveAreaAirport(postalCode: string): AirportInfo {
  const zip = postalCode.trim();
  if (zip.startsWith('201') || zip.startsWith('200') || zip.startsWith('22')) {
    return {
      iata: 'IAD',
      name: 'Washington Dulles International',
      city: 'Dulles',
      state: 'VA',
      lat: 38.9531,
      lng: -77.4565,
    };
  }
  if (zip.startsWith('100') || zip.startsWith('101') || zip.startsWith('11')) {
    return {
      iata: 'JFK',
      name: 'John F. Kennedy International',
      city: 'New York',
      state: 'NY',
      lat: 40.6413,
      lng: -73.7781,
    };
  }
  if (zip.startsWith('941') || zip.startsWith('940') || zip.startsWith('94')) {
    return {
      iata: 'SFO',
      name: 'San Francisco International',
      city: 'San Francisco',
      state: 'CA',
      lat: 37.6213,
      lng: -122.379,
    };
  }
  return {
    iata: 'AUS',
    name: 'Austin-Bergstrom International',
    city: 'Austin',
    state: 'TX',
    lat: 30.1975,
    lng: -97.6664,
  };
}

export type AircraftModelCode = 'A321neo' | 'B787-9' | 'B737-MAX8' | 'E175';
export type TrainModelCode = 'ACELA' | 'REGIONAL' | 'SUPERLINER';

export function buildAircraftSeatMap(opts: {
  id: string;
  modelCode: AircraftModelCode;
  operator: string;
  routeLabel: string;
  basePrice: number;
  source: SourceRef;
}): SeatMapGrid {
  const rand = mulberry32(hash(opts.id));
  const cells: SeatCell[] = [];

  const isWide = opts.modelCode === 'B787-9';
  const isE175 = opts.modelCode === 'E175';
  const isMax8 = opts.modelCode === 'B737-MAX8';

  const rowCount = isWide ? 12 : isE175 ? 12 : 14;
  const colLetters = isWide
    ? ['A', 'B', 'C', '', 'D', 'E', 'F', '', 'G', 'H', 'J']
    : isE175
      ? ['A', 'B', '', 'C', 'D']
      : ['A', 'B', 'C', '', 'D', 'E', 'F'];

  const wingRowRange: [number, number] = isWide ? [4, 9] : isE175 ? [4, 8] : [5, 10];
  const exitRows = isWide ? [6] : isE175 ? [6] : [7];
  const lavatoryRows = [rowCount - 1];
  const galleyRows = [0];
  const firstEnd = isWide ? 2 : isE175 ? 1 : 2;
  const extraStart = firstEnd + 1;
  const extraEnd = isWide ? 4 : isE175 ? 3 : 4;

  const cabinZones: TransportMeta['cabinZones'] = [
    { label: isWide ? 'Business Class (1-2-1)' : 'First Class (2-2)', startRow: 0, endRow: firstEnd },
    { label: 'Extra Legroom', startRow: extraStart, endRow: extraEnd },
    { label: isWide ? 'Economy (3-3-3)' : isE175 ? 'Main Cabin (2-2)' : 'Economy (3-3)', startRow: extraEnd + 1, endRow: rowCount - 1 },
  ];

  const modelName =
    opts.modelCode === 'A321neo'
      ? 'Airbus A321neo'
      : opts.modelCode === 'B787-9'
        ? 'Boeing 787-9 Dreamliner'
        : opts.modelCode === 'B737-MAX8'
          ? 'Boeing 737 MAX 8'
          : 'Embraer E175';

  // Misaligned fuselage wall rows (no window directly beside the seat)
  const wallWindowRows =
    opts.modelCode === 'A321neo'
      ? new Set([5])
      : opts.modelCode === 'B737-MAX8'
        ? new Set([8])
        : opts.modelCode === 'B787-9'
          ? new Set([5])
          : new Set([4]);

  const limitedReclineRows = isMax8 ? new Set([6, rowCount - 1]) : new Set([rowCount - 1]);

  for (let r = 0; r < rowCount; r++) {
    const rowLabel = String(r + 1);
    const isPremiumFront = r <= firstEnd;
    const isExtra = r >= extraStart && r <= extraEnd;
    const isExit = exitRows.includes(r);
    const isOverWing = r >= wingRowRange[0] && r <= wingRowRange[1];
    const isNearLav = Math.abs(r - lavatoryRows[0]) <= 1;
    const isLimitedRecline = limitedReclineRows.has(r);

    // Widebody Business uses 1-2-1 inside the 11-slot grid; Narrowbody First uses 2-2 inside the 7-slot grid
    const seatLettersForRow =
      isPremiumFront && isWide
        ? ['A', '', '', '', 'D', '', 'F', '', '', '', 'J']
        : isPremiumFront && !isE175
          ? ['A', '', 'C', '', 'D', '', 'F']
          : colLetters;

    let seatNum = 1;
    for (let c = 0; c < seatLettersForRow.length; c++) {
      const letter = seatLettersForRow[c];
      if (!letter) {
        cells.push({
          id: `${rowLabel}-aisle-${c}`,
          rowLabel,
          rowIndex: r,
          colIndex: c,
          seatNumber: null,
          state: 'aisle',
          kind: 'standard',
        });
        continue;
      }

      const num = seatNum++;
      const seatLabel = `${rowLabel}${letter}`;
      const isLeftWindow = c === 0;
      const isRightWindow = c === seatLettersForRow.length - 1;
      const isWindow = isLeftWindow || isRightWindow;
      const leftAdjacent = c > 0 ? seatLettersForRow[c - 1] : '';
      const rightAdjacent = c < seatLettersForRow.length - 1 ? seatLettersForRow[c + 1] : '';
      const isAisle = !isWindow && (!leftAdjacent || !rightAdjacent);
      const isMiddle = !isWindow && !isAisle;

      const features: SeatFeature[] = ['power_outlet'];
      if (isWindow) features.push('window');
      if (isAisle) features.push('aisle');
      if (isMiddle) features.push('middle');
      if (isExit) features.push('exit_row');
      if (isOverWing) features.push('over_wing');
      if (r === 0 || r === extraStart) features.push('bulkhead');
      if (isLimitedRecline) features.push('limited_recline');
      if (isNearLav) features.push('near_lavatory');

      const windowAlignment: SeatCell['windowAlignment'] = isWindow
        ? wallWindowRows.has(r)
          ? 'wall'
          : isOverWing && r === wingRowRange[0]
            ? 'partial'
            : 'aligned'
        : isMiddle
          ? 'middle'
          : 'aisle';

      const cabinClass: SeatCell['cabinClass'] = isPremiumFront
        ? isWide
          ? 'business'
          : 'first'
        : isExtra || isExit
          ? 'extra_legroom'
          : 'economy';

      const pitchInches = isPremiumFront
        ? isWide
          ? 44
          : 38
        : isExit
          ? 36
          : isExtra
            ? 34
            : isMax8
              ? 30
              : 31;

      const kind: SeatCell['kind'] = isPremiumFront
        ? 'premium'
        : isExtra || isExit
          ? 'premium'
          : 'standard';

      const price = Math.round(
        opts.basePrice * (isPremiumFront ? (isWide ? 3.2 : 2.1) : isExtra || isExit ? 1.28 : 1),
      );

      // Deterministic occupancy with guaranteed open showcase seats (window, misaligned wall, exit, first class)
      let state: SeatCell['state'] = rand() < 0.44 ? 'taken' : 'open';
      if (
        (r === 1 && isWindow) ||
        (r === 3 && (isWindow || isAisle)) ||
        (wallWindowRows.has(r) && isWindow) ||
        (isExit && isWindow) ||
        (r === wingRowRange[0] + 1 && isWindow)
      ) {
        state = 'open';
      }

      cells.push({
        id: seatLabel,
        rowLabel,
        rowIndex: r,
        colIndex: c,
        seatNumber: num,
        seatLabel,
        state,
        kind,
        price,
        section: isPremiumFront ? (isWide ? 'Business' : 'First') : isExtra ? 'Extra Legroom' : 'Economy',
        cabinClass,
        pitchInches,
        windowAlignment,
        facing: 'forward',
        features,
      });
    }
  }

  return {
    id: opts.id,
    rows: rowCount,
    cols: colLetters.length,
    screenLabel: `NOSE · ${opts.modelCode} (${opts.routeLabel})`,
    venueTemplate: 'aircraft',
    cells,
    source: opts.source,
    transportMeta: {
      vehicleType: 'aircraft',
      modelCode: opts.modelCode,
      modelName,
      operator: opts.operator,
      routeLabel: opts.routeLabel,
      wingRowRange,
      exitRows,
      lavatoryRows,
      galleyRows,
      columnLetters: colLetters,
      cabinZones,
    },
  };
}

export function buildTrainSeatMap(opts: {
  id: string;
  modelCode: TrainModelCode;
  operator: string;
  routeLabel: string;
  basePrice: number;
  quietCar?: boolean;
  source: SourceRef;
}): SeatMapGrid {
  const rand = mulberry32(hash(opts.id));
  const cells: SeatCell[] = [];
  const rowCount = opts.modelCode === 'SUPERLINER' ? 10 : 12;
  const colLetters = ['A', 'B', '', 'C', 'D'];

  const isAcela = opts.modelCode === 'ACELA';
  const isSuper = opts.modelCode === 'SUPERLINER';
  const quietCar = Boolean(opts.quietCar ?? isAcela);

  const tableRowPairs: Array<[number, number]> = isAcela
    ? [
        [3, 4],
        [7, 8],
      ]
    : isSuper
      ? [[4, 5]]
      : [[5, 6]];

  const backwardRows = isAcela
    ? new Set([3, 7, 9, 10, 11])
    : isSuper
      ? new Set([4, 8, 9])
      : new Set([5]);

  const wallPillarRows = isAcela ? new Set([2, 6]) : isSuper ? new Set([3]) : new Set([4]);

  const modelName = isAcela
    ? 'Amtrak Acela (Quiet Car)'
    : isSuper
      ? 'Amtrak Superliner Upper Coach'
      : 'Amtrak Northeast Regional Coach';

  const cabinZones: TransportMeta['cabinZones'] = [
    {
      label: quietCar ? 'Quiet Car · 2-2 Coach' : isSuper ? 'Panoramic Upper Coach (42" Pitch)' : 'Reserved Coach (2-2)',
      startRow: 0,
      endRow: rowCount - 1,
    },
  ];

  for (let r = 0; r < rowCount; r++) {
    const rowLabel = String(r + 1);
    const isTable = tableRowPairs.some(([a, b]) => r === a || r === b);
    const isBackward = backwardRows.has(r);
    const hasPillar = wallPillarRows.has(r);
    let seatNum = 1;

    for (let c = 0; c < colLetters.length; c++) {
      const letter = colLetters[c];
      if (!letter) {
        cells.push({
          id: `${rowLabel}-aisle-${c}`,
          rowLabel,
          rowIndex: r,
          colIndex: c,
          seatNumber: null,
          state: 'aisle',
          kind: 'standard',
        });
        continue;
      }

      const num = seatNum++;
      const seatLabel = `${rowLabel}${letter}`;
      const isWindow = c === 0 || c === 4;
      const isAisle = !isWindow;

      const features: SeatFeature[] = ['power_outlet'];
      if (isWindow) features.push('window');
      if (isAisle) features.push('aisle');
      if (isTable) features.push('table');
      if (quietCar) features.push('quiet_car');
      if (r === 0) features.push('bulkhead');

      const windowAlignment: SeatCell['windowAlignment'] = isWindow
        ? hasPillar
          ? 'wall'
          : 'aligned'
        : 'aisle';

      const pitchInches = isSuper ? 42 : isTable ? 44 : isAcela ? 39 : 38;
      let state: SeatCell['state'] = rand() < 0.36 ? 'taken' : 'open';
      if (
        (r === tableRowPairs[0][0] && isWindow) ||
        (r === tableRowPairs[0][1] && isWindow) ||
        (hasPillar && isWindow) ||
        (r === 1 && isWindow)
      ) {
        state = 'open';
      }

      cells.push({
        id: seatLabel,
        rowLabel,
        rowIndex: r,
        colIndex: c,
        seatNumber: num,
        seatLabel,
        state,
        kind: isTable || isSuper ? 'premium' : 'standard',
        price: isTable ? Math.round(opts.basePrice * 1.15) : opts.basePrice,
        section: quietCar ? 'Quiet Car' : 'Coach',
        cabinClass: quietCar ? 'quiet_car' : isTable ? 'extra_legroom' : 'economy',
        pitchInches,
        windowAlignment,
        facing: isBackward ? 'backward' : 'forward',
        features,
      });
    }
  }

  return {
    id: opts.id,
    rows: rowCount,
    cols: colLetters.length,
    screenLabel: `DIRECTION OF TRAVEL · ${opts.modelCode} (${opts.routeLabel})`,
    venueTemplate: 'train',
    cells,
    source: opts.source,
    transportMeta: {
      vehicleType: 'train',
      modelCode: opts.modelCode,
      modelName,
      operator: opts.operator,
      routeLabel: opts.routeLabel,
      tableRowPairs,
      quietCar,
      columnLetters: colLetters,
      cabinZones,
    },
  };
}

export function buildTransportDemoData(
  query: Partial<SearchQuery> = {},
  nowMs: number = Date.now(),
): { occurrences: AggregatedOccurrence[]; providers: ProviderHealth[] } {
  const partySize = Math.max(1, Math.min(8, query.partySize ?? 2));
  const category = query.category ?? 'all';
  const airport = resolveAreaAirport(query.postalCode ?? '78724');
  const checkedAt = new Date(nowMs - 42_000).toISOString();

  const duffelSource: SourceRef = {
    providerId: 'duffel',
    label: 'Duffel',
    fullName: 'Duffel Air Seat Maps (Sandbox Demo)',
    supplied: ['aircraft cabin map', 'seat pitch', 'window alignment', 'wing/exit rows'],
    tier: 'seat_map',
    checkedAt,
    fromCache: false,
    sourceUrl: 'https://duffel.com/docs/api/seat-maps',
    priceBasis: 'all_in',
    transport: 'demo',
  };

  const amtrakSource: SourceRef = {
    providerId: 'amtrak_gtfs',
    label: 'Amtrak GTFS',
    fullName: 'Amtrak Public Schedule GTFS (Demo Consist)',
    supplied: ['live schedule metadata', 'railcar seat map estimate', 'facing & 4-top tables'],
    tier: 'seat_map',
    checkedAt,
    fromCache: false,
    sourceUrl: 'https://mobilitydatabase.org/feeds/gtfs/mdb-11',
    priceBasis: 'unknown',
    transport: 'demo',
  };

  const baseDate = '2026-12-17';
  const occurrences: AggregatedOccurrence[] = [];

  if (category === 'all' || category === 'flight') {
    const flights: Array<{
      id: string;
      code: string;
      operator: string;
      modelCode: AircraftModelCode;
      dest: string;
      depTime: string;
      durMin: number;
      basePrice: number;
      tags: string[];
    }> = [
      {
        id: 'flt-b6-418-a321neo',
        code: 'B6 418',
        operator: 'JetBlue',
        modelCode: 'A321neo',
        dest: airport.iata === 'JFK' ? 'AUS' : 'JFK',
        depTime: '08:30:00',
        durMin: 225,
        basePrice: 189,
        tags: ['A321neo', '3-3 Economy', 'First 2-2', 'Nonstop'],
      },
      {
        id: 'flt-ba-190-b789',
        code: 'BA 190',
        operator: 'British Airways',
        modelCode: 'B787-9',
        dest: 'LHR',
        depTime: '18:15:00',
        durMin: 565,
        basePrice: 642,
        tags: ['787-9 Dreamliner', '3-3-3', '1-2-1 Business', 'Nonstop'],
      },
      {
        id: 'flt-ua-1422-b738',
        code: 'UA 1422',
        operator: 'United Airlines',
        modelCode: 'B737-MAX8',
        dest: 'DEN',
        depTime: '11:45:00',
        durMin: 145,
        basePrice: 154,
        tags: ['737 MAX 8', '3-3', 'Exit Row 8', 'Nonstop'],
      },
      {
        id: 'flt-aa-3510-e175',
        code: 'AA 3510',
        operator: 'American Eagle',
        modelCode: 'E175',
        dest: 'ORD',
        depTime: '14:20:00',
        durMin: 168,
        basePrice: 172,
        tags: ['Embraer E175', '2-2 No Middle', 'Regional Jet'],
      },
    ];

    for (const f of flights) {
      const route = `${airport.iata} → ${f.dest}`;
      const grid = buildAircraftSeatMap({
        id: f.id,
        modelCode: f.modelCode,
        operator: f.operator,
        routeLabel: route,
        basePrice: f.basePrice,
        source: duffelSource,
      });
      const summary = analyzeSeatMap(grid, partySize);
      const status = statusFromSeatSummary(summary, partySize);
      const startsAtLocal = `${baseDate}T${f.depTime}`;
      occurrences.push({
        id: f.id,
        category: 'flight',
        title: `${route} · ${f.operator} ${f.code}`,
        subtitle: `${grid.transportMeta?.modelName} · Cabin seat preview`,
        runtimeMinutes: f.durMin,
        formatTags: f.tags,
        venue: {
          id: `air-${airport.iata.toLowerCase()}`,
          name: `${airport.name} (${airport.iata})`,
          chain: f.operator,
          address: `Terminal A · Gate ${f.code.slice(-2)}`,
          city: airport.city,
          state: airport.state,
          postalCode: query.postalCode ?? '78724',
          lat: airport.lat,
          lng: airport.lng,
          distanceMiles: 6.8,
          venueTemplate: 'aircraft',
        },
        startsAtLocal,
        startsAtUtc: `${startsAtLocal}Z`,
        dateKey: baseDate,
        metadataSource: duffelSource,
        offers: [
          {
            providerId: 'duffel',
            providerName: duffelSource.fullName,
            tier: 'seat_map',
            status,
            listingCount: summary.openSeats,
            seatSummary: summary,
            seatMapId: grid.id,
            seatMap: grid,
            minPrice: f.basePrice,
            maxPrice: Math.round(f.basePrice * (f.modelCode === 'B787-9' ? 3.2 : 2.1)),
            medianPrice: Math.round(f.basePrice * 1.25),
            priceBasis: 'all_in',
            currency: 'USD',
            bookingUrl: 'https://duffel.com/docs/api/seat-maps',
            checkedAt,
            source: duffelSource,
          },
        ],
        bestStatus: status,
        bestMinPrice: f.basePrice,
        bestPriceOfferId: 'duffel',
        meetsPartySize: summary.maxAdjacentRun >= partySize,
        hasConflict: false,
      });
    }
  }

  if (category === 'all' || category === 'train') {
    const trains: Array<{
      id: string;
      number: string;
      name: string;
      modelCode: TrainModelCode;
      route: string;
      station: string;
      city: string;
      state: string;
      lat: number;
      lng: number;
      depTime: string;
      durMin: number;
      basePrice: number;
      quietCar: boolean;
      tags: string[];
    }> = [
      {
        id: 'trn-acela-2154',
        number: '2154',
        name: 'Amtrak Acela #2154 · Car 4',
        modelCode: 'ACELA',
        route: 'WAS → NYP',
        station: 'Washington Union Station',
        city: 'Washington',
        state: 'DC',
        lat: 38.8977,
        lng: -77.0063,
        depTime: '09:05:00',
        durMin: 175,
        basePrice: 129,
        quietCar: true,
        tags: ['Quiet Car', '4-Top Tables', 'High-Speed'],
      },
      {
        id: 'trn-regional-174',
        number: '174',
        name: 'Northeast Regional #174 · Car 3',
        modelCode: 'REGIONAL',
        route: 'WAS → BOS',
        station: 'Washington Union Station',
        city: 'Washington',
        state: 'DC',
        lat: 38.8977,
        lng: -77.0063,
        depTime: '13:10:00',
        durMin: 465,
        basePrice: 78,
        quietCar: false,
        tags: ['2-2 Coach', 'Panoramic Windows', 'Power Outlets'],
      },
      {
        id: 'trn-superliner-22',
        number: '22',
        name: 'Texas Eagle #22 · Superliner',
        modelCode: 'SUPERLINER',
        route: 'AUS → CHI',
        station: 'Austin Amtrak Station',
        city: 'Austin',
        state: 'TX',
        lat: 30.2696,
        lng: -97.7571,
        depTime: '09:30:00',
        durMin: 1860,
        basePrice: 112,
        quietCar: false,
        tags: ['Superliner Upper', '42" Pitch', 'Scenic Coach'],
      },
    ];

    for (const t of trains) {
      const grid = buildTrainSeatMap({
        id: t.id,
        modelCode: t.modelCode,
        operator: 'Amtrak',
        routeLabel: t.route,
        basePrice: t.basePrice,
        quietCar: t.quietCar,
        source: amtrakSource,
      });
      const summary = analyzeSeatMap(grid, partySize);
      const status = statusFromSeatSummary(summary, partySize);
      const startsAtLocal = `${baseDate}T${t.depTime}`;
      occurrences.push({
        id: t.id,
        category: 'train',
        title: `${t.route} · ${t.name}`,
        subtitle: `${grid.transportMeta?.modelName} · Facing & table preview`,
        runtimeMinutes: t.durMin,
        formatTags: t.tags,
        venue: {
          id: `trn-${t.station.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name: t.station,
          chain: 'Amtrak',
          address: t.route,
          city: t.city,
          state: t.state,
          postalCode: t.city === 'Austin' ? '78703' : '20002',
          lat: t.lat,
          lng: t.lng,
          distanceMiles: t.city === 'Austin' ? 5.1 : 12.4,
          venueTemplate: 'train',
        },
        startsAtLocal,
        startsAtUtc: `${startsAtLocal}Z`,
        dateKey: baseDate,
        metadataSource: amtrakSource,
        offers: [
          {
            providerId: 'amtrak_gtfs',
            providerName: amtrakSource.fullName,
            tier: 'seat_map',
            status,
            listingCount: summary.openSeats,
            seatSummary: summary,
            seatMapId: grid.id,
            seatMap: grid,
            minPrice: t.basePrice,
            maxPrice: Math.round(t.basePrice * 1.15),
            medianPrice: t.basePrice,
            priceBasis: 'unknown',
            currency: 'USD',
            bookingUrl: 'https://mobilitydatabase.org/feeds/gtfs/mdb-11',
            checkedAt,
            source: amtrakSource,
          },
        ],
        bestStatus: status,
        bestMinPrice: t.basePrice,
        bestPriceOfferId: 'amtrak_gtfs',
        meetsPartySize: summary.maxAdjacentRun >= partySize,
        hasConflict: false,
      });
    }
  }

  const providers: ProviderHealth[] = [
    {
      providerId: 'duffel',
      label: 'Duffel',
      fullName: 'Duffel Air Seat Maps (Sandbox)',
      state: 'demo',
      transport: 'demo',
      checkedAt,
      message: 'Showing sample A321neo, 787-9, 737 MAX 8 & E175 seat maps. Set DUFFEL_API_KEY on server for live NDC cabins.',
    },
    {
      providerId: 'amtrak_gtfs',
      label: 'Amtrak GTFS',
      fullName: 'Amtrak Public GTFS Feed',
      state: 'demo',
      transport: 'demo',
      checkedAt,
      message: 'Showing sample Acela, Regional & Superliner consists. Set ENABLE_LIVE_AMTRAK=1 for live public feed.',
    },
  ];

  return { occurrences, providers };
}
