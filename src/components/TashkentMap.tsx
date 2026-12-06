'use client';

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet.markercluster';
import { RAOrder, RAUser, ServiceCenter, UserRole } from '@/lib/types';
import { ROUTE_CRIMSON, SERVICE_CENTERS, TASHKENT_CENTER } from '@/lib/constants';

export interface MapController {
  flyTo: (lat: number, lng: number, zoom?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  showHistoryRoute: (order: RAOrder) => void;
  clearHistoryRoute: () => void;
}

interface TashkentMapProps {
  role: UserRole;
  driverScreen: 'home' | 'dest-pick' | 'details' | 'tracking' | 'completed';
  activeOrder: RAOrder | null;
  masterSelectedOrder: RAOrder | null;
  providers: RAUser[];
  centerPinText: string;
  onMapCenterPick: (lat: number, lng: number) => void;
  onSelectSto: (sto: ServiceCenter) => void;
  controllerRef: React.MutableRefObject<MapController | null>;
}

const WRENCH_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>`;
const TRUCK_SVG = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>`;

function createStoIcon(sto: ServiceCenter, zoom: number): L.DivIcon {
  if (zoom >= 14) {
    return L.divIcon({
      className: '',
      html: `<div class="sto-pill"><span class="sto-pill-icon">${WRENCH_SVG}</span><span>${sto.rating.toFixed(1)}</span></div>`,
      iconSize: [54, 26],
      iconAnchor: [27, 13],
    });
  }
  return L.divIcon({
    className: '',
    html: `<div class="sto-dot"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

function createPinIcon(label: string, variant: 'dark' | 'crimson'): L.DivIcon {
  const bg = variant === 'crimson' ? '#9F1239' : '#111318';
  return L.divIcon({
    className: '',
    html: `<div style="width:32px;height:32px;border-radius:999px;background:${bg};color:#fff;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 6px 16px rgba(17,19,24,0.32);">${label}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function createProviderIcon(kind: 'tow' | 'master', active = false): L.DivIcon {
  const bg = active ? '#9F1239' : '#111318';
  const ring = active ? '0 0 0 6px rgba(159,18,57,0.22),' : '';
  return L.divIcon({
    className: '',
    html: `<div style="width:36px;height:36px;border-radius:12px;background:${bg};color:#fff;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:${ring}0 6px 16px rgba(17,19,24,0.28);">${
      kind === 'tow' ? TRUCK_SVG : WRENCH_SVG
    }</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

export default function TashkentMap({
  role,
  driverScreen,
  activeOrder,
  masterSelectedOrder,
  providers,
  centerPinText,
  onMapCenterPick,
  onSelectSto,
  controllerRef,
}: TashkentMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const stoClusterRef = useRef<L.MarkerClusterGroup | null>(null);
  const stoMarkersRef = useRef<{ marker: L.Marker; sto: ServiceCenter }[]>([]);
  const idleProvidersLayerRef = useRef<L.LayerGroup | null>(null);
  const activeSceneLayerRef = useRef<L.LayerGroup | null>(null);
  const historyLayerRef = useRef<L.LayerGroup | null>(null);
  const lastFittedOrderKeyRef = useRef<string>('');

  const [isDragging, setIsDragging] = useState(false);

  const onMapCenterPickRef = useRef(onMapCenterPick);
  onMapCenterPickRef.current = onMapCenterPick;
  const onSelectStoRef = useRef(onSelectSto);
  onSelectStoRef.current = onSelectSto;

  const showCenterPin = role === 'driver' && (driverScreen === 'home' || driverScreen === 'dest-pick');
  const pinLetter = driverScreen === 'dest-pick' ? 'B' : 'A';

  // Initialize Leaflet Map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: TASHKENT_CENTER,
      zoom: 13,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      minZoom: 9,
    }).addTo(map);

    // STO MarkerClusterGroup (Yandex-style zoom-adaptive clusters)
    const cluster = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 52,
      spiderfyOnMaxZoom: true,
      iconCreateFunction: (c) => {
        const count = c.getChildCount();
        const size = count >= 8 ? 42 : count >= 4 ? 36 : 30;
        return L.divIcon({
          html: `<div class="sto-cluster-bubble" style="width:${size}px;height:${size}px;font-size:${
            count >= 8 ? 14 : 12.5
          }px;">${count}</div>`,
          className: '',
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
      },
    });

    const initialZoom = map.getZoom();
    const entries: { marker: L.Marker; sto: ServiceCenter }[] = [];
    for (const sto of SERVICE_CENTERS) {
      const m = L.marker([sto.lat, sto.lng], { icon: createStoIcon(sto, initialZoom) });
      m.on('click', () => onSelectStoRef.current(sto));
      cluster.addLayer(m);
      entries.push({ marker: m, sto });
    }
    cluster.addTo(map);

    const idleLayer = L.layerGroup().addTo(map);
    const activeLayer = L.layerGroup().addTo(map);
    const histLayer = L.layerGroup().addTo(map);

    mapRef.current = map;
    stoClusterRef.current = cluster;
    stoMarkersRef.current = entries;
    idleProvidersLayerRef.current = idleLayer;
    activeSceneLayerRef.current = activeLayer;
    historyLayerRef.current = histLayer;

    map.on('zoomend', () => {
      const z = map.getZoom();
      for (const item of stoMarkersRef.current) {
        item.marker.setIcon(createStoIcon(item.sto, z));
      }
    });

    map.on('movestart', () => setIsDragging(true));
    map.on('moveend', () => {
      setIsDragging(false);
      const c = map.getCenter();
      onMapCenterPickRef.current(Number(c.lat.toFixed(6)), Number(c.lng.toFixed(6)));
    });

    controllerRef.current = {
      flyTo: (lat, lng, zoom = 14) => {
        map.flyTo([lat, lng], zoom, { duration: 0.65 });
      },
      zoomIn: () => map.zoomIn(),
      zoomOut: () => map.zoomOut(),
      showHistoryRoute: (order) => {
        histLayer.clearLayers();
        const pts: [number, number][] =
          order.route_points && order.route_points.length >= 2
            ? order.route_points
            : order.dest_lat && order.dest_lng
            ? [
                [order.lat, order.lng],
                [order.dest_lat, order.dest_lng],
              ]
            : [[order.lat, order.lng]];

        if (pts.length >= 2) {
          L.polyline(pts, { color: ROUTE_CRIMSON, weight: 5, opacity: 0.9 }).addTo(histLayer);
        }
        L.marker([order.lat, order.lng], { icon: createPinIcon('A', 'dark') }).addTo(histLayer);
        if (order.dest_lat && order.dest_lng) {
          L.marker([order.dest_lat, order.dest_lng], { icon: createPinIcon('B', 'crimson') }).addTo(histLayer);
        }
        if (pts.length >= 2) {
          map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 15 });
        } else {
          map.flyTo([order.lat, order.lng], 14, { duration: 0.6 });
        }
      },
      clearHistoryRoute: () => histLayer.clearLayers(),
    };

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [controllerRef]);

  // Render idle online providers when on Driver home screen
  useEffect(() => {
    const layer = idleProvidersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (role === 'driver' && (driverScreen === 'home' || driverScreen === 'details')) {
      for (const p of providers) {
        if (!p.online) continue;
        L.marker([p.lat, p.lng], { icon: createProviderIcon(p.provider_kind || 'master', false) })
          .bindTooltip(`${p.full_name} · ★${Number(p.rating || 5).toFixed(2)}`, {
            direction: 'top',
            offset: [0, -18],
          })
          .addTo(layer);
      }
    }
  }, [role, driverScreen, providers]);

  // Render strictly isolated Active Order scene (NEVER leaks Master routes onto Driver map!)
  useEffect(() => {
    const map = mapRef.current;
    const layer = activeSceneLayerRef.current;
    if (!map || !layer) return;

    // Always clear previous role/order layers first
    layer.clearLayers();

    const orderToRender =
      role === 'driver'
        ? driverScreen === 'tracking' || driverScreen === 'completed'
          ? activeOrder
          : null
        : masterSelectedOrder;

    if (!orderToRender) {
      lastFittedOrderKeyRef.current = '';
      return;
    }

    const boundsPts: [number, number][] = [[orderToRender.lat, orderToRender.lng]];

    // Pickup pin A (always the exact coordinates picked by the driver!)
    L.marker([orderToRender.lat, orderToRender.lng], {
      icon: createPinIcon('A', 'dark'),
    }).addTo(layer);

    // Searching pulse circle
    if (orderToRender.status === 'searching' || orderToRender.status === 'scheduled') {
      L.circle([orderToRender.lat, orderToRender.lng], {
        radius: 520,
        color: ROUTE_CRIMSON,
        weight: 1.5,
        fillColor: ROUTE_CRIMSON,
        fillOpacity: 0.12,
      }).addTo(layer);
    }

    // Destination pin B (if tow truck order)
    if (orderToRender.dest_lat != null && orderToRender.dest_lng != null) {
      L.marker([orderToRender.dest_lat, orderToRender.dest_lng], {
        icon: createPinIcon('B', 'crimson'),
      }).addTo(layer);
      boundsPts.push([orderToRender.dest_lat, orderToRender.dest_lng]);
    }

    // Road route polyline (always show fallback straight connector if route_points is empty once accepted)
    const routePts: [number, number][] =
      orderToRender.remaining_route_points && orderToRender.remaining_route_points.length >= 2
        ? orderToRender.remaining_route_points
        : orderToRender.route_points && orderToRender.route_points.length >= 2
        ? orderToRender.route_points
        : orderToRender.provider_lat != null &&
          orderToRender.provider_lng != null &&
          ['accepted', 'en_route', 'scheduled'].includes(orderToRender.status)
        ? [
            [orderToRender.provider_lat, orderToRender.provider_lng],
            [orderToRender.lat, orderToRender.lng],
          ]
        : [];

    if (routePts.length >= 2) {
      L.polyline(routePts, {
        color: ROUTE_CRIMSON,
        weight: 5,
        opacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(layer);
      boundsPts.push(...routePts);
    }

    // Moving provider marker
    if (orderToRender.provider_lat != null && orderToRender.provider_lng != null) {
      const pKind = orderToRender.service_type === 'tow' ? 'tow' : 'master';
      L.marker([orderToRender.provider_lat, orderToRender.provider_lng], {
        icon: createProviderIcon(pKind, true),
      }).addTo(layer);
      boundsPts.push([orderToRender.provider_lat, orderToRender.provider_lng]);
    }

    // Auto-fit once per (role + order id + status) so we don't hijack manual panning
    const fitKey = `${role}:${orderToRender.id}:${orderToRender.status}`;
    if (lastFittedOrderKeyRef.current !== fitKey) {
      lastFittedOrderKeyRef.current = fitKey;
      if (boundsPts.length >= 2) {
        map.fitBounds(L.latLngBounds(boundsPts), {
          paddingTopLeft: [40, 90],
          paddingBottomRight: [40, 290],
          maxZoom: 15,
        });
      } else {
        map.flyTo([orderToRender.lat, orderToRender.lng], 14, { duration: 0.6 });
      }
    }
  }, [role, driverScreen, activeOrder, masterSelectedOrder]);

  return (
    <div className="absolute inset-0 z-0">
      <div ref={containerRef} className="w-full h-full" />

      {/* Yandex-Go Center Pin Overlay */}
      {showCenterPin && (
        <div className={`center-pin-wrap ${isDragging ? 'lifting' : ''}`}>
          <div className="pin-pill">{centerPinText}</div>
          <div
            className="pin-head"
            style={{ background: pinLetter === 'B' ? '#9F1239' : '#111318' }}
          >
            {pinLetter}
          </div>
          <div className="pin-stem" />
          <div className="pin-shadow" />
        </div>
      )}
    </div>
  );
}
