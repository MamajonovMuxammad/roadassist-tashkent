import { BreakdownItem, EstimateResult, RAUser, ServiceCenter } from './types';

export const TASHKENT_CENTER: [number, number] = [41.2995, 69.2401];
export const ROUTE_CRIMSON = '#9F1239';
export const DEMO_DRIVER_PHONE = '+998901002030';
export const DEMO_MASTER_ID = '11111111-1111-4111-8111-111111111101';
export const DEMO_MASTER_PHONE = '+998909451280';
export const DEMO_DRIVE_DURATION_MS = 28000;

export function interpolateOrderDriving<
  T extends {
    status: string;
    en_route_ts: number | null;
    route_points: [number, number][];
    initial_eta_min: number;
    initial_distance_km: number;
    lat: number;
    lng: number;
  }
>(order: T, nowMs: number): T {
  if (
    order.status !== 'en_route' ||
    !order.en_route_ts ||
    !Array.isArray(order.route_points) ||
    order.route_points.length < 2
  ) {
    return order;
  }

  const pts = order.route_points;
  const elapsed = Math.max(0, nowMs - Number(order.en_route_ts));
  const progress = Math.min(0.98, elapsed / DEMO_DRIVE_DURATION_MS);

  const exactIdx = progress * (pts.length - 1);
  const segIdx = Math.min(pts.length - 2, Math.floor(exactIdx));
  const frac = exactIdx - segIdx;
  const p0 = pts[segIdx];
  const p1 = pts[segIdx + 1];
  const curLat = Number((p0[0] + (p1[0] - p0[0]) * frac).toFixed(6));
  const curLng = Number((p0[1] + (p1[1] - p0[1]) * frac).toFixed(6));

  const remainingPts: [number, number][] = [[curLat, curLng], ...pts.slice(segIdx + 1)];
  const baseEta = Math.max(2, Number(order.initial_eta_min) || 8);
  const baseDist = Math.max(0.5, Number(order.initial_distance_km) || 2.5);
  const remEta = Math.max(1, Math.ceil(baseEta * (1 - progress)));
  const remDist = Number(Math.max(0.1, baseDist * (1 - progress)).toFixed(1));

  return {
    ...order,
    provider_lat: curLat,
    provider_lng: curLng,
    remaining_route_points: remainingPts,
    eta_min: remEta,
    remaining_distance_km: remDist,
    progress,
  };
}

export const LOCATION_PRESETS = [
  { id: 'chilanzar', shortTitle: 'Чиланзар, 9 кв.', address: 'Чиланзарский р-н, 9-й квартал', lat: 41.2858, lng: 69.2036 },
  { id: 'yunusabad', shortTitle: 'Юнусабад', address: 'Юнусабад, 11-й квартал (Mega Planet)', lat: 41.3662, lng: 69.2908 },
  { id: 'airport', shortTitle: 'Аэропорт / МКАД', address: 'Малая кольцевая / Аэропорт Ташкент', lat: 41.2579, lng: 69.2812 },
  { id: 'chimgan', shortTitle: 'Чимган (42 км)', address: 'Трасса 4Р12 Ташкент — Чимган, 42-й км', lat: 41.5240, lng: 69.7240 },
];

export const DEST_PRESETS = [
  { id: 'sergeli', shortTitle: 'Сервис Сергели-Авто', address: 'Сергелийский р-н, Автосервис блок 4', lat: 41.2248, lng: 69.2165 },
  { id: 'rohat', shortTitle: 'Автоцентр Рохат', address: 'Бектемирский р-н, техцентр Рохат', lat: 41.2564, lng: 69.3662 },
  { id: 'dealer', shortTitle: 'Офиц. дилер BYD / UzAuto', address: 'Юнусабад, пр-т Амира Темура, 108', lat: 41.3485, lng: 69.2855 },
  { id: 'avtograd', shortTitle: 'СТО Чиланзар Автоград', address: 'Чиланзар, Фархадский авторынок', lat: 41.2842, lng: 69.1815 },
];

export const TASHKENT_DISTRICTS_REF = [
  { name: 'Чиланзарский р-н, 9-й квартал', lat: 41.2858, lng: 69.2036 },
  { name: 'Яккасарайский р-н, ул. Шота Руставели', lat: 41.2820, lng: 69.2540 },
  { name: 'Мирабадский р-н, массив Айбек', lat: 41.2955, lng: 69.2740 },
  { name: 'Шайхантахурский р-н, пл. Хадра', lat: 41.3180, lng: 69.2400 },
  { name: 'Юнусабадский р-н, пр-т Амира Темура', lat: 41.3550, lng: 69.2860 },
  { name: 'Мирзо-Улугбекский р-н, Буюк Ипак Йули', lat: 41.3270, lng: 69.3250 },
  { name: 'Сергелийский р-н, ул. Янги Сергели', lat: 41.2260, lng: 69.2180 },
  { name: 'Яшнабадский р-н, Ахангаранское ш.', lat: 41.2760, lng: 69.3350 },
  { name: 'Учтепинский р-н, ул. Фархадская', lat: 41.2920, lng: 69.1680 },
  { name: 'Алмазарский р-н, Каракамыш', lat: 41.3540, lng: 69.2160 },
];

export const SERVICES = [
  { id: 'tow', title: 'Эвакуатор', ctaVerb: 'Вызвать эвакуатор', priceFrom: 220000 },
  { id: 'mechanic', title: 'Механик', ctaVerb: 'Вызвать механика', priceFrom: 150000 },
  { id: 'electrician', title: 'Автоэлектрик', ctaVerb: 'Вызвать электрика', priceFrom: 140000 },
  { id: 'battery', title: 'Прикурить АКБ', ctaVerb: 'Вызвать запуск АКБ', priceFrom: 90000 },
  { id: 'tire', title: 'Шиномонтаж', ctaVerb: 'Вызвать шиномонтаж', priceFrom: 110000 },
  { id: 'fuel', title: 'Топливо', ctaVerb: 'Заказать топливо', priceFrom: 80000 },
] as const;

export const PARTS_OPTIONS = [
  { id: 'battery_60ah', label: 'Новый АКБ 60Ah (с установкой)', price: 680000 },
  { id: 'oil_filter_kit', label: 'Замена масла 5W-30 + фильтр', price: 420000 },
  { id: 'brake_pads', label: 'Передние тормозные колодки', price: 340000 },
  { id: 'obd_full', label: 'Компьютерная диагностика OBD-II', price: 95000 },
  { id: 'tire_season_4', label: 'Сезонная переобувка (4 колеса)', price: 180000 },
];

export const CAR_TAGS = [
  { model: 'Chevrolet Cobalt', plate: '01 M 724 KA', gearbox: 'auto' as const },
  { model: 'Chevrolet Gentra', plate: '01 W 410 PA', gearbox: 'auto' as const },
  { model: 'Chevrolet Tracker', plate: '01 Z 882 TA', gearbox: 'auto' as const },
  { model: 'BYD Song Plus', plate: '01 E 095 EV', gearbox: 'auto' as const },
  { model: 'Kia K5', plate: '01 A 515 KB', gearbox: 'auto' as const },
];

export const SYMPTOMS_BY_SERVICE: Record<string, { id: string; label: string; priceTag: string; price: number }[]> = {
  tow: [
    { id: 'locked_wheels', label: 'Колёса или руль заблокированы', priceTag: '+45 000', price: 45000 },
    { id: 'underground_parking', label: 'Авто в подземном паркинге', priceTag: '+35 000', price: 35000 },
    { id: 'ditch_offroad', label: 'Съезд в кювет / нужна лебёдка', priceTag: '+60 000', price: 60000 },
    { id: 'accident_damage', label: 'После ДТП, автомобиль не на ходу', priceTag: '', price: 0 },
  ],
  mechanic: [
    { id: 'engine_stalled', label: 'Двигатель заглох и не запускается', priceTag: '', price: 0 },
    { id: 'overheating', label: 'Перегрев ДВС или течь антифриза', priceTag: '', price: 0 },
    { id: 'belt_noise', label: 'Обрыв ремня или посторонний стук', priceTag: '', price: 0 },
    { id: 'underground_parking', label: 'Подземный паркинг', priceTag: '+35 000', price: 35000 },
  ],
  electrician: [
    { id: 'no_starter', label: 'Не крутит стартер, гаснет панель', priceTag: '', price: 0 },
    { id: 'check_engine', label: 'Горит Check Engine / ошибка гибрида', priceTag: '', price: 0 },
    { id: 'immobilizer', label: 'Блокировка сигнализации / иммобилайзера', priceTag: '', price: 0 },
    { id: 'alternator', label: 'Пропала зарядка генератора', priceTag: '', price: 0 },
  ],
  battery: [
    { id: 'no_starter', label: 'Щёлкает реле, не крутит стартер', priceTag: '', price: 0 },
    { id: 'deep_discharge', label: 'Полный разряд (не открывается)', priceTag: '', price: 0 },
    { id: 'ev_12v', label: 'Сел малый АКБ 12V на BYD / EV', priceTag: '', price: 0 },
    { id: 'underground_parking', label: 'Узкий паркинг — переносной бустер', priceTag: '+35 000', price: 35000 },
  ],
  tire: [
    { id: 'puncture_repair', label: 'Прокол или боковой порез шины', priceTag: '', price: 0 },
    { id: 'no_spare', label: 'Нет запаски или домкрата', priceTag: '', price: 0 },
    { id: 'secret_bolt', label: 'Сорвана секретка / закис болт', priceTag: '', price: 0 },
    { id: 'two_wheels', label: 'Повреждены сразу 2 колеса', priceTag: '', price: 0 },
  ],
  fuel: [
    { id: 'fuel_ai95', label: 'Бензин АИ-95 (10 литров)', priceTag: '', price: 0 },
    { id: 'fuel_ai92', label: 'Бензин АИ-92 (10 литров)', priceTag: '', price: 0 },
    { id: 'fuel_dt', label: 'Дизельное топливо ДТ (15 литров)', priceTag: '', price: 0 },
    { id: 'empty_tank_air', label: 'Бак сухой, нужна прокачка', priceTag: '', price: 0 },
  ],
};

export const SERVICE_CENTERS: ServiceCenter[] = [
  { id: 'sto-1', name: 'Автосервис Сергели-Авто', category: 'Многопрофильный СТО', address: 'Сергелийский р-н, блок 4', lat: 41.2248, lng: 69.2165, rating: 4.86, reviews_count: 312, hours: '08:00–22:00', phone: '+998 71 258-14-00' },
  { id: 'sto-2', name: 'Автоцентр Рохат', category: 'Техцентр и кузовной', address: 'Бектемирский р-н, круг Рохат', lat: 41.2564, lng: 69.3662, rating: 4.91, reviews_count: 248, hours: 'Круглосуточно', phone: '+998 71 290-42-10' },
  { id: 'sto-3', name: 'Дилерский центр BYD Юнусабад', category: 'Официальный сервис EV/Hybrid', address: 'Юнусабад, пр-т Амира Темура, 108', lat: 41.3485, lng: 69.2855, rating: 4.94, reviews_count: 419, hours: '09:00–20:00', phone: '+998 71 207-88-00' },
  { id: 'sto-4', name: 'СТО Чиланзар Автоград', category: 'Ходовая и ДВС', address: 'Чиланзар, ул. Фархадская, 12', lat: 41.2842, lng: 69.1815, rating: 4.78, reviews_count: 184, hours: '08:30–21:00', phone: '+998 90 912-40-50' },
  { id: 'sto-5', name: 'Chilanzar ElectroCar Lab', category: 'Автоэлектрика и гибриды', address: 'Чиланзар, 9-й квартал, 44', lat: 41.2875, lng: 69.2080, rating: 4.92, reviews_count: 137, hours: '09:00–22:00', phone: '+998 93 511-22-90' },
  { id: 'sto-6', name: 'ShinaPro 24/7 Чиланзар', category: 'Шиномонтаж и развал', address: 'Чиланзар, ул. Бунёдкор, 28', lat: 41.2792, lng: 69.2110, rating: 4.84, reviews_count: 205, hours: 'Круглосуточно', phone: '+998 97 440-18-18' },
  { id: 'sto-7', name: 'Yakkasaroy Bosch Service', category: 'Диагностика и ТО', address: 'Яккасарайский р-н, ул. Шота Руставели, 65', lat: 41.2815, lng: 69.2512, rating: 4.95, reviews_count: 294, hours: '08:00–20:00', phone: '+998 71 255-31-31' },
  { id: 'sto-8', name: 'Mirobod Motors', category: 'АКПП и трансмиссия', address: 'Мирабадский р-н, ул. Нукус, 18', lat: 41.2948, lng: 69.2775, rating: 4.88, reviews_count: 162, hours: '09:00–21:00', phone: '+998 90 344-90-12' },
  { id: 'sto-9', name: 'Airport PitStop 24', category: 'Экспресс-сервис и АКБ', address: 'МКАД / Аэропорт, ул. Кумарык', lat: 41.2610, lng: 69.2765, rating: 4.81, reviews_count: 96, hours: 'Круглосуточно', phone: '+998 99 810-77-40' },
  { id: 'sto-10', name: 'Yunusabad AutoClinic', category: 'Двигатель и электрика', address: 'Юнусабад, 11-й квартал, 7А', lat: 41.3638, lng: 69.2930, rating: 4.89, reviews_count: 173, hours: '09:00–21:00', phone: '+998 93 390-65-11' },
  { id: 'sto-11', name: 'MegaTire Юнусабад', category: 'Шиномонтаж и диски', address: 'Юнусабад, ул. Ахмад Дониш, 52', lat: 41.3685, lng: 69.2820, rating: 4.77, reviews_count: 129, hours: '08:00–23:00', phone: '+998 97 715-09-09' },
  { id: 'sto-12', name: 'Mirzo-Ulugbek UzAuto Service', category: 'Официальный сервис Chevrolet', address: 'Мирзо-Улугбек, ул. Буюк Ипак Йули, 154', lat: 41.3282, lng: 69.3310, rating: 4.90, reviews_count: 356, hours: '08:30–19:30', phone: '+998 71 267-44-00' },
  { id: 'sto-13', name: 'TTZ Hybrid & Kia Center', category: 'Сервис Kia / Hyundai / BYD', address: 'Мирзо-Улугбек, массив ТТЗ-2', lat: 41.3410, lng: 69.3490, rating: 4.93, reviews_count: 211, hours: '09:00–20:00', phone: '+998 90 121-55-88' },
  { id: 'sto-14', name: 'Shayxontohur QuickFix', category: 'Автоэлектрик и стартеры', address: 'Шайхантахурский р-н, ул. Навои, 40', lat: 41.3210, lng: 69.2445, rating: 4.85, reviews_count: 118, hours: '08:00–22:00', phone: '+998 94 608-33-20' },
  { id: 'sto-15', name: 'Olmazor ProService', category: 'Ходовая, тормоза, ТО', address: 'Алмазарский р-н, Каракамыш 2/4', lat: 41.3512, lng: 69.2185, rating: 4.82, reviews_count: 144, hours: '09:00–21:00', phone: '+998 99 422-16-16' },
  { id: 'sto-16', name: 'Sergeli Gearbox Master', category: 'Ремонт АКПП и вариаторов', address: 'Сергелийский р-н, ул. Янги Сергели, 21', lat: 41.2295, lng: 69.2240, rating: 4.96, reviews_count: 267, hours: '09:00–20:00', phone: '+998 90 980-41-41' },
];

export const PAYMENT_METHODS = ['Payme', 'Click', 'Uzum', 'Наличные'];
export const RATING_COMPLIMENTS = ['Быстрая подача', 'Аккуратная погрузка', 'Профессионал', 'Честная цена'];
export const RATING_CAPTIONS = [
  'Нажмите на звезду, чтобы поставить оценку',
  'Плохо — разберёмся со службой контроля',
  'Есть замечания — спасибо за обратную связь',
  'Нормально — учтём для улучшения сервиса',
  'Хорошо — рады, что смогли помочь',
  'Отлично! Спасибо за высокую оценку',
];

export function formatUZS(num: number): string {
  const raw = Math.round(Number(num) || 0);
  const sign = raw < 0 ? '-' : '';
  return sign + Math.abs(raw).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' сум';
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function roundUZS(val: number): number {
  return Math.round(val / 5000) * 5000;
}

export function approximateTashkentAddress(lat: number, lng: number): string {
  const centerDist = haversineKm(TASHKENT_CENTER[0], TASHKENT_CENTER[1], lat, lng);
  if (centerDist > 13.5) {
    return `Ташкентская обл., трасса (${Math.round(centerDist)} км от центра)`;
  }
  let nearest = TASHKENT_DISTRICTS_REF[0];
  let best = 9999;
  for (const d of TASHKENT_DISTRICTS_REF) {
    const dist = haversineKm(lat, lng, d.lat, d.lng);
    if (dist < best) {
      best = dist;
      nearest = d;
    }
  }
  return nearest.name;
}

export function getInitials(name: string): string {
  return String(name || 'М')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export function computeEstimate(params: {
  serviceType: string;
  lat: number;
  lng: number;
  destLat: number | null;
  destLng: number | null;
  gearbox: 'auto' | 'manual';
  symptoms: string[];
  parts: string[];
  hasPass: boolean;
  providers: RAUser[];
}): EstimateResult {
  const svc = SERVICES.find((s) => s.id === params.serviceType) || SERVICES[0];
  const basePrice = svc.priceFrom;
  const breakdown: BreakdownItem[] = [{ label: `Базовый тариф (${svc.title})`, amount: basePrice }];

  let optionsPrice = 0;
  if (params.serviceType === 'tow' && params.gearbox === 'auto') {
    optionsPrice += 20000;
    breakdown.push({ label: 'Платформа для АКПП / гибрида', amount: 20000 });
  }

  const catalog = SYMPTOMS_BY_SERVICE[params.serviceType] || [];
  for (const symId of params.symptoms) {
    const found = catalog.find((s) => s.id === symId);
    if (found && found.price > 0) {
      optionsPrice += found.price;
      breakdown.push({ label: found.label, amount: found.price });
    }
  }

  let partsPrice = 0;
  const partsLabels: string[] = [];
  for (const partId of params.parts) {
    const p = PARTS_OPTIONS.find((x) => x.id === partId);
    if (p) {
      partsPrice += p.price;
      partsLabels.push(p.label);
      breakdown.push({ label: p.label, amount: p.price });
    }
  }

  const centerDist = haversineKm(TASHKENT_CENTER[0], TASHKENT_CENTER[1], params.lat, params.lng);
  const isOutOfCity = centerDist > 13.5;
  let highwayPrice = 0;
  if (isOutOfCity) {
    const outKm = Number((Math.max(centerDist - 11, 10) * 1.22).toFixed(1));
    highwayPrice = roundUZS(outKm * (params.serviceType === 'tow' ? 6500 : 4500));
    breakdown.push({ label: `Выезд за МКАД / трасса (${outKm} км)`, amount: highwayPrice });
  }

  let towDistanceKm = 0;
  let towDistancePrice = 0;
  if (params.serviceType === 'tow' && params.destLat !== null && params.destLng !== null) {
    towDistanceKm = Math.max(1.2, Number((haversineKm(params.lat, params.lng, params.destLat, params.destLng) * 1.28).toFixed(1)));
    const billable = Math.max(0, towDistanceKm - 5);
    if (billable > 0) {
      towDistancePrice = roundUZS(billable * 8500);
      breakdown.push({ label: `Транспортировка ${towDistanceKm} км (свыше 5 км)`, amount: towDistancePrice });
    } else {
      breakdown.push({ label: `Транспортировка до СТО (${towDistanceKm} км — включено)`, amount: 0 });
    }
  }

  const subtotal = basePrice + optionsPrice + partsPrice + highwayPrice + towDistancePrice;
  let discountAmount = 0;
  if (params.hasPass) {
    const rate = params.serviceType === 'battery' || params.serviceType === 'tire' ? 0.25 : 0.2;
    discountAmount = roundUZS(subtotal * rate);
    if (discountAmount > 0) {
      breakdown.push({ label: `Скидка RoadAssist Pass (-${Math.round(rate * 100)}%)`, amount: -discountAmount });
    }
  }

  const totalPrice = Math.max(0, subtotal - discountAmount);

  const onlineMasters = params.providers.filter((p) => p.online);
  let bestDist = 4.2;
  if (onlineMasters.length > 0) {
    bestDist = Math.min(...onlineMasters.map((p) => haversineKm(params.lat, params.lng, p.lat, p.lng) * 1.26));
  }
  const nearestKm = Number(Math.max(0.8, bestDist).toFixed(1));
  let etaMin = Math.max(5, Math.round(nearestKm / (isOutOfCity ? 0.72 : 0.44) + 3));
  if (params.hasPass) etaMin = Math.max(4, Math.round(etaMin * 0.75));

  return {
    service_type: params.serviceType,
    service_title: svc.title,
    base_price: basePrice,
    options_price: optionsPrice,
    parts_price: partsPrice,
    parts_labels: partsLabels,
    highway_price: highwayPrice,
    tow_distance_price: towDistancePrice,
    discount_amount: discountAmount,
    total_price: totalPrice,
    is_out_of_city: isOutOfCity,
    tow_distance_km: towDistanceKm,
    eta_min: etaMin,
    nearest_provider_distance_km: nearestKm,
    breakdown,
  };
}

export async function fetchRoadRoute(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): Promise<[number, number][]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${lng1.toFixed(5)},${lat1.toFixed(5)};${lng2.toFixed(5)},${lat2.toFixed(5)}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: controller.signal });
    if (res.ok) {
      const data = await res.json();
      const coords: [number, number][] = data?.routes?.[0]?.geometry?.coordinates || [];
      if (coords.length >= 2) {
        return coords.map((c) => [Number(c[1].toFixed(6)), Number(c[0].toFixed(6))]);
      }
    }
  } catch {
    // fallback below
  } finally {
    clearTimeout(timer);
  }
  return [
    [lat1, lng1],
    [lat2, lng2],
  ];
}

export function generateAiDiagnosticReply(message: string, carModel: string) {
  const low = message.toLowerCase();
  if (['акб', 'аккум', 'стартер', 'щелка', 'щёлка', 'не завод', 'разряд', 'прикур', '12v'].some((k) => low.includes(k))) {
    return {
      reply: `По симптомам на ${carModel} это похоже на разряд АКБ 12V или окисление клемм. Не крутите стартер дольше 5 секунд — лучше запустить бустером и сразу проверить генератор (норма 13.8–14.4V).`,
      recommended_service: 'battery',
      recommended_title: 'Вызвать запуск АКБ (от 90 000 сум)',
    };
  }
  if (['колес', 'колёс', 'шин', 'прокол', 'спуст', 'болт', 'диск'].some((k) => low.includes(k))) {
    return {
      reply: 'Не едьте на спущенном колесе — шина разрушится за 300 метров. Включите аварийку, проверьте боковину: прокол мастер устранит на месте за 15 минут.',
      recommended_service: 'tire',
      recommended_title: 'Вызвать шиномонтаж (от 110 000 сум)',
    };
  }
  if (['check', 'чек', 'ошибк', 'гибрид', 'byd', 'электр', 'сигнализац', 'иммоб'].some((k) => low.includes(k))) {
    return {
      reply: `Ошибка электроники / Check Engine на ${carModel} требует сканирования OBD-II. Если значок мигает или авто в аварийном режиме — лучше вызвать выездного автоэлектрика на место.`,
      recommended_service: 'electrician',
      recommended_title: 'Вызвать автоэлектрика (от 140 000 сум)',
    };
  }
  if (['перегрев', 'кипит', 'антифриз', 'пар', 'дым', 'масл', 'стук', 'ремен'].some((k) => low.includes(k))) {
    return {
      reply: 'Срочно заглушите двигатель и не открывайте бачок охлаждения на горячем моторе! При утечке антифриза или стуке ехать нельзя — вызовите выездного механика или эвакуатор.',
      recommended_service: 'mechanic',
      recommended_title: 'Вызвать механика (от 150 000 сум)',
    };
  }
  if (['акпп', 'коробк', 'заблокир', 'дтп', 'эвакуа', 'не едет', 'редуктор'].some((k) => low.includes(k))) {
    return {
      reply: `Для ${carModel} с АКПП/гибридом буксировка на тросе запрещена — нужен эвакуатор со сдвижной платформой и подкатными тележками.`,
      recommended_service: 'tow',
      recommended_title: 'Вызвать эвакуатор (от 220 000 сум)',
    };
  }
  return {
    reply: `Понял вас! Уточните по ${carModel}: крутит ли стартер, горят ли индикаторы (Check Engine / АКБ / температура) или был посторонний звук? Также с подпиской RoadAssist Pass можно сразу позвонить или написать живому мастеру во вкладке сверху.`,
    recommended_service: 'mechanic',
    recommended_title: 'Подобрать выездного мастера',
  };
}
