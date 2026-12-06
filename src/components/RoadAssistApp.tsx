'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  Menu,
  Crown,
  Plus,
  Minus,
  Navigation,
  MessageCircle,
  ChevronLeft,
  ChevronRight,
  Truck,
  Wrench,
  Cpu,
  BatteryCharging,
  CircleDot,
  Fuel,
  CalendarClock,
  Zap,
  Star,
  Phone,
  Video,
  Camera,
  X,
  CheckCircle2,
  ShieldCheck,
  Clock,
  MapPin,
  ArrowLeft,
  BellRing,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  RANotification,
  RAOrder,
  RAUser,
  ServiceCenter,
} from '@/lib/types';
import {
  approximateTashkentAddress,
  CAR_TAGS,
  computeEstimate,
  DEMO_DRIVER_PHONE,
  DEMO_MASTER_ID,
  DEMO_MASTER_PHONE,
  DEST_PRESETS,
  fetchRoadRoute,
  formatUZS,
  getInitials,
  haversineKm,
  interpolateOrderDriving,
  LOCATION_PRESETS,
  PARTS_OPTIONS,
  PAYMENT_METHODS,
  RATING_CAPTIONS,
  RATING_COMPLIMENTS,
  SERVICES,
  SYMPTOMS_BY_SERVICE,
  TASHKENT_CENTER,
} from '@/lib/constants';
import { compressImageFile } from '@/lib/imageUtils';
import AuthScreen from './AuthScreen';
import HoldDutyButton from './HoldDutyButton';
import ChatSheet from './ChatSheet';
import CallOverlay, { CALL_SIG_PREFIX, OutgoingCallRequest } from './CallOverlay';
import SideDrawer, { DrawerSection } from './SideDrawer';
import type { MapController } from './TashkentMap';

const TashkentMap = dynamic(() => import('./TashkentMap'), { ssr: false });

const SESSION_KEY = 'ra_session_user_id';

function ServiceIcon({ id, className = 'w-5 h-5' }: { id: string; className?: string }) {
  switch (id) {
    case 'tow':
      return <Truck className={className} />;
    case 'mechanic':
      return <Wrench className={className} />;
    case 'electrician':
      return <Cpu className={className} />;
    case 'battery':
      return <BatteryCharging className={className} />;
    case 'tire':
      return <CircleDot className={className} />;
    case 'fuel':
      return <Fuel className={className} />;
    default:
      return <Wrench className={className} />;
  }
}

export default function RoadAssistApp() {
  const [booting, setBooting] = useState(true);
  const [currentUser, setCurrentUser] = useState<RAUser | null>(null);
  const [providers, setProviders] = useState<RAUser[]>([]);
  const [orders, setOrders] = useState<RAOrder[]>([]);
  const [notifications, setNotifications] = useState<RANotification[]>([]);

  // UI overlays
  const [toast, setToast] = useState<string>('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSection, setDrawerSection] = useState<DrawerSection>(null);
  const [promoOpen, setPromoOpen] = useState(false);
  const [selectedSto, setSelectedSto] = useState<ServiceCenter | null>(null);

  // Driver booking state
  const [driverScreen, setDriverScreen] = useState<'home' | 'dest-pick' | 'details' | 'tracking' | 'completed'>('home');
  const [selectedService, setSelectedService] = useState<string>('tow');
  const [isScheduledBooking, setIsScheduledBooking] = useState(false);
  const [scheduledDate, setScheduledDate] = useState('2026-12-07');
  const [scheduledTime, setScheduledTime] = useState('10:00');

  useEffect(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    setScheduledDate(d.toISOString().slice(0, 10));

    // Native Telegram Mini App initialization
    const tg = (window as unknown as {
      Telegram?: {
        WebApp?: {
          ready?: () => void;
          expand?: () => void;
          setHeaderColor?: (c: string) => void;
          setBackgroundColor?: (c: string) => void;
        };
      };
    }).Telegram?.WebApp;
    if (tg) {
      tg.ready?.();
      tg.expand?.();
      tg.setHeaderColor?.('#9F1239');
      tg.setBackgroundColor?.('#F6F7F9');
    }
  }, []);

  const [pickupLat, setPickupLat] = useState(TASHKENT_CENTER[0]);
  const [pickupLng, setPickupLng] = useState(TASHKENT_CENTER[1]);
  const [pickupAddress, setPickupAddress] = useState('Чиланзарский р-н, 9-й квартал');
  const [destLat, setDestLat] = useState<number | null>(DEST_PRESETS[0].lat);
  const [destLng, setDestLng] = useState<number | null>(DEST_PRESETS[0].lng);
  const [destAddress, setDestAddress] = useState<string>(DEST_PRESETS[0].address);

  const [carModel, setCarModel] = useState(CAR_TAGS[0].model);
  const [carPlate, setCarPlate] = useState(CAR_TAGS[0].plate);
  const [gearbox, setGearbox] = useState<'auto' | 'manual'>('auto');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [parts, setParts] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [orderPhoto, setOrderPhoto] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('Payme');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Driver active tracked order ID (can be minimized if scheduled!)
  const [trackedOrderId, setTrackedOrderId] = useState<string | null>(null);
  const [dismissedScheduledIds, setDismissedScheduledIds] = useState<string[]>([]);

  // Review state (0 stars by default!)
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [ratingValue, setRatingValue] = useState<number>(0);
  const [animatingStar, setAnimatingStar] = useState<{ idx: number; dir: 'lit' | 'unlit' } | null>(null);
  const [compliments, setCompliments] = useState<string[]>([]);
  const [reviewText, setReviewText] = useState('');
  const [reviewPhoto, setReviewPhoto] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);

  // Master state
  const [masterTab, setMasterTab] = useState<'active' | 'feed' | 'scheduled' | 'consults'>('active');
  const [masterActiveOrderId, setMasterActiveOrderId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [workDoneDraft, setWorkDoneDraft] = useState('');
  const [consultThreads, setConsultThreads] = useState<
    { channelId: string; clientId: string; clientName: string; lastText: string }[]
  >([]);

  // Chat & Call state
  const [chatConfig, setChatConfig] = useState<{
    open: boolean;
    channelType: 'order' | 'consultation';
    channelId: string;
    title: string;
    subtitle: string;
    peerUserId: string | null;
    peerName: string;
    quickReplies: string[];
  } | null>(null);
  const [outgoingCall, setOutgoingCall] = useState<OutgoingCallRequest | null>(null);

  const mapCtrlRef = useRef<MapController | null>(null);
  const serviceScrollRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 3400);
  }, []);

  // Push notification helper
  const pushNotification = useCallback(
    async (userId: string | null, role: 'driver' | 'master', title: string, body: string, orderId?: string) => {
      if (!userId) return;
      await supabase.from('ra_notifications').insert({
        user_id: userId,
        role,
        title,
        body,
        order_id: orderId || null,
      });
    },
    []
  );

  // Restore session from localStorage
  useEffect(() => {
    const restore = async () => {
      try {
        const savedId = localStorage.getItem(SESSION_KEY);
        if (savedId) {
          // Auto-migrate legacy seeded demo master IDs (1102..1106) to canonical Demo Master (Сардор 1101)
          const isLegacyDemoMaster =
            savedId.startsWith('11111111-1111-4111-8111-1111111111') && savedId !== DEMO_MASTER_ID;
          const lookupId = isLegacyDemoMaster ? DEMO_MASTER_ID : savedId;
          const { data } = await supabase
            .from('ra_users')
            .select('*')
            .eq('id', lookupId)
            .maybeSingle();
          if (data) {
            let u = data as RAUser;
            if (lookupId === DEMO_MASTER_ID) {
              localStorage.setItem(SESSION_KEY, u.id);
              if (!u.online) {
                const { data: onData } = await supabase
                  .from('ra_users')
                  .update({ online: true })
                  .eq('id', u.id)
                  .select('*')
                  .single();
                if (onData) u = onData as RAUser;
              }
            }
            setCurrentUser(u);
            setCarModel(u.vehicle || CAR_TAGS[0].model);
            setCarPlate(u.plate || CAR_TAGS[0].plate);
            setPaymentMethod(u.payment_method || 'Payme');
          } else {
            localStorage.removeItem(SESSION_KEY);
          }
        }
      } finally {
        setBooting(false);
      }
    };
    restore();
  }, []);

  // Load initial data + Supabase Realtime subscriptions once authenticated
  useEffect(() => {
    if (!currentUser) return;
    let active = true;

    const loadAll = async () => {
      const [provRes, ordRes, notifRes] = await Promise.all([
        supabase
          .from('ra_users')
          .select('*')
          .eq('role', 'master')
          .eq('is_verified', true)
          .order('rating', { ascending: false }),
        supabase.from('ra_orders').select('*').order('created_at', { ascending: false }).limit(80),
        supabase
          .from('ra_notifications')
          .select('*')
          .eq('user_id', currentUser.id)
          .order('created_at', { ascending: false })
          .limit(40),
      ]);

      if (!active) return;
      if (provRes.data) setProviders(provRes.data as RAUser[]);
      if (ordRes.data) setOrders(ordRes.data as RAOrder[]);
      if (notifRes.data) {
        setNotifications(
          (notifRes.data as RANotification[]).filter((n) => !String(n.title || '').startsWith(CALL_SIG_PREFIX))
        );
      }

      if (currentUser.role === 'master') {
        const { data: cMsgs } = await supabase
          .from('ra_messages')
          .select('*')
          .eq('channel_type', 'consultation')
          .order('created_at', { ascending: false })
          .limit(50);

        if (active && cMsgs) {
          const map = new Map<string, { channelId: string; clientId: string; clientName: string; lastText: string }>();
          for (const m of cMsgs) {
            if (!m.channel_id.includes(currentUser.id)) continue;
            if (!map.has(m.channel_id)) {
              const partsId = String(m.channel_id).split(':');
              const clientId = partsId[0] === currentUser.id ? partsId[1] : partsId[0];
              map.set(m.channel_id, {
                channelId: m.channel_id,
                clientId: clientId || '',
                clientName: m.sender_role === 'driver' ? m.sender_name : 'Клиент RoadAssist',
                lastText: m.text || (m.image_data ? '[Фото]' : ''),
              });
            }
          }
          setConsultThreads(Array.from(map.values()));
        }
      }
    };

    loadAll();

    const rtChannel = supabase
      .channel('ra-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ra_orders' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const ord = payload.new as RAOrder;
          setOrders((prev) => (prev.some((o) => o.id === ord.id) ? prev : [ord, ...prev]));
        } else if (payload.eventType === 'UPDATE') {
          const ord = payload.new as RAOrder;
          setOrders((prev) => prev.map((o) => (o.id === ord.id ? ord : o)));
        } else if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as { id?: string })?.id;
          if (oldId) setOrders((prev) => prev.filter((o) => o.id !== oldId));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ra_users' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const u = payload.new as RAUser;
          if (u.role === 'master' && u.is_verified) {
            setProviders((prev) => (prev.some((p) => p.id === u.id) ? prev : [u, ...prev]));
          }
        } else if (payload.eventType === 'UPDATE') {
          const u = payload.new as RAUser;
          if (u.id === currentUser.id) {
            setCurrentUser(u);
          }
          if (u.role === 'master') {
            if (u.is_verified) {
              setProviders((prev) =>
                prev.some((p) => p.id === u.id) ? prev.map((p) => (p.id === u.id ? u : p)) : [u, ...prev]
              );
            } else {
              setProviders((prev) => prev.filter((p) => p.id !== u.id));
            }
          }
        } else if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as { id?: string })?.id;
          if (oldId) setProviders((prev) => prev.filter((p) => p.id !== oldId));
        }
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'ra_messages',
        },
        (payload) => {
          const m = payload.new as {
            channel_type?: string;
            channel_id?: string;
            sender_id?: string;
            sender_role?: string;
            sender_name?: string;
            text?: string;
            image_data?: string | null;
          };
          if (
            currentUser.role === 'master' &&
            m.channel_type === 'consultation' &&
            m.channel_id &&
            m.channel_id.includes(currentUser.id)
          ) {
            const partsId = String(m.channel_id).split(':');
            const clientId = partsId[0] === currentUser.id ? partsId[1] : partsId[0];
            const preview = m.text || (m.image_data ? '[Фото]' : 'Новое сообщение');
            setConsultThreads((prev) => {
              const filtered = prev.filter((t) => t.channelId !== m.channel_id);
              const existing = prev.find((t) => t.channelId === m.channel_id);
              return [
                {
                  channelId: m.channel_id!,
                  clientId: clientId || existing?.clientId || '',
                  clientName:
                    m.sender_role === 'driver'
                      ? m.sender_name || 'Клиент'
                      : existing?.clientName || 'Клиент RoadAssist',
                  lastText: preview,
                },
                ...filtered,
              ];
            });
            if (m.sender_id !== currentUser.id) {
              showToast(`Новое сообщение от ${m.sender_name || 'клиента'}: ${preview.slice(0, 40)}`);
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'ra_notifications',
          filter: `user_id=eq.${currentUser.id}`,
        },
        (payload) => {
          const notif = payload.new as RANotification;
          if (String(notif.title || '').startsWith(CALL_SIG_PREFIX)) return;
          setNotifications((prev) => [notif, ...prev]);
          showToast(`${notif.title}: ${notif.body}`);
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(rtChannel);
    };
  }, [currentUser?.id, currentUser?.role, showToast]);

  // Smooth live OSRM route animation clock (ticks every 450ms when any order is en_route)
  const [driveNowMs, setDriveNowMs] = useState<number>(() => Date.now());
  const [switchingDemo, setSwitchingDemo] = useState(false);

  const hasEnRouteOrder = useMemo(
    () => orders.some((o) => o.status === 'en_route' && Boolean(o.en_route_ts)),
    [orders]
  );

  useEffect(() => {
    if (!hasEnRouteOrder) return;
    setDriveNowMs(Date.now());
    const t = setInterval(() => setDriveNowMs(Date.now()), 450);
    return () => clearInterval(t);
  }, [hasEnRouteOrder]);

  // Also keep orders fresh with a gentle 3s sync fallback so 2-phone demos never miss a status transition
  useEffect(() => {
    if (!currentUser) return;
    const t = setInterval(async () => {
      const { data } = await supabase
        .from('ra_orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(40);
      if (data) setOrders(data as RAOrder[]);
    }, 3000);
    return () => clearInterval(t);
  }, [currentUser?.id]);

  const isDemoAccount = Boolean(
    currentUser &&
      (currentUser.phone === DEMO_DRIVER_PHONE ||
        currentUser.id === DEMO_MASTER_ID ||
        currentUser.phone === DEMO_MASTER_PHONE ||
        currentUser.id.startsWith('11111111-1111-4111-8111-'))
  );

  const handleSwitchDemoRole = useCallback(
    async (targetRole: 'driver' | 'master', targetMasterTab?: 'active' | 'feed' | 'scheduled') => {
      if (!currentUser || switchingDemo) return;
      if (currentUser.role === targetRole) {
        if (targetRole === 'master' && targetMasterTab) setMasterTab(targetMasterTab);
        return;
      }
      setSwitchingDemo(true);
      try {
        if (targetRole === 'master') {
          const { data: existing } = await supabase
            .from('ra_users')
            .select('*')
            .or(`id.eq.${DEMO_MASTER_ID},phone.eq.${DEMO_MASTER_PHONE}`)
            .limit(1)
            .maybeSingle();
          if (existing) {
            const { data: updated } = await supabase
              .from('ra_users')
              .update({ online: true })
              .eq('id', existing.id)
              .select('*')
              .single();
            const masterUser = (updated || { ...existing, online: true }) as RAUser;
            localStorage.setItem(SESSION_KEY, masterUser.id);
            setCurrentUser(masterUser);
            setDrawerOpen(false);
            setSelectedSto(null);
            if (targetMasterTab) {
              setMasterTab(targetMasterTab);
            } else {
              const hasSearchingUrgent = orders.some((o) => o.status === 'searching' && !o.is_scheduled);
              const hasSearchingSched = orders.some((o) => o.status === 'searching' && o.is_scheduled);
              const hasActiveMine = orders.some(
                (o) => o.master_id === masterUser.id && ['accepted', 'en_route', 'arrived'].includes(o.status)
              );
              setMasterTab(
                hasActiveMine ? 'active' : hasSearchingUrgent ? 'feed' : hasSearchingSched ? 'scheduled' : 'feed'
              );
            }
            showToast(`Демо-режим: Мастер (${masterUser.full_name})`);
          }
        } else {
          const { data: drv } = await supabase
            .from('ra_users')
            .select('*')
            .eq('phone', DEMO_DRIVER_PHONE)
            .maybeSingle();
          if (drv) {
            const driverUser = drv as RAUser;
            localStorage.setItem(SESSION_KEY, driverUser.id);
            setCurrentUser(driverUser);
            setDrawerOpen(false);
            setSelectedSto(null);
            // Automatically jump driver right onto their active or just-completed order!
            const latestMine = orders.find(
              (o) =>
                o.driver_id === driverUser.id &&
                (['searching', 'scheduled', 'accepted', 'en_route', 'arrived'].includes(o.status) ||
                  (o.status === 'completed' && !o.rating))
            );
            if (latestMine) {
              setTrackedOrderId(latestMine.id);
              setDriverScreen(latestMine.status === 'completed' ? 'completed' : 'tracking');
            } else {
              setDriverScreen('home');
            }
            showToast(`Демо-режим: Водитель (${driverUser.full_name})`);
          }
        }
      } finally {
        setSwitchingDemo(false);
      }
    },
    [currentUser, orders, showToast, switchingDemo]
  );

  // Derived Driver active order (urgent takes priority; scheduled only shows if not dismissed)
  const driverActiveOrder = useMemo(() => {
    if (!currentUser || currentUser.role !== 'driver') return null;
    let chosen: RAOrder | null = null;
    if (trackedOrderId) {
      const found = orders.find((o) => o.id === trackedOrderId);
      if (found && !['cancelled'].includes(found.status)) chosen = found;
    }
    if (!chosen) {
      chosen =
        orders.find(
          (o) =>
            o.driver_id === currentUser.id &&
            !o.is_scheduled &&
            ['searching', 'accepted', 'en_route', 'arrived'].includes(o.status)
        ) || null;
    }
    if (!chosen) {
      chosen =
        orders.find(
          (o) =>
            o.driver_id === currentUser.id &&
            o.is_scheduled &&
            ['en_route', 'arrived'].includes(o.status)
        ) || null;
    }
    if (!chosen) {
      chosen =
        orders.find(
          (o) =>
            o.driver_id === currentUser.id &&
            o.is_scheduled &&
            ['searching', 'scheduled'].includes(o.status) &&
            !dismissedScheduledIds.includes(o.id)
        ) || null;
    }
    return chosen ? interpolateOrderDriving(chosen, driveNowMs) : null;
  }, [currentUser, orders, trackedOrderId, dismissedScheduledIds, driveNowMs]);

  // Automatically open polite review modal when Driver's order completes!
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'driver') return;
    if (driverActiveOrder && driverActiveOrder.status === 'completed' && !driverActiveOrder.rating) {
      if (reviewOrderId !== driverActiveOrder.id) {
        setReviewOrderId(driverActiveOrder.id);
        setRatingValue(0); // 0 stars by default!
        setCompliments([]);
        setReviewText('');
        setReviewPhoto(null);
        setDriverScreen('completed');
      }
    } else if (driverActiveOrder && ['searching', 'scheduled', 'accepted', 'en_route', 'arrived'].includes(driverActiveOrder.status)) {
      if (driverScreen === 'home' && !dismissedScheduledIds.includes(driverActiveOrder.id)) {
        setDriverScreen('tracking');
      }
    }
  }, [currentUser, driverActiveOrder, driverScreen, reviewOrderId, dismissedScheduledIds]);

  // Derived Master lists
  const masterActiveOrders = useMemo(() => {
    if (!currentUser || currentUser.role !== 'master') return [];
    return orders.filter(
      (o) => o.master_id === currentUser.id && ['accepted', 'en_route', 'arrived'].includes(o.status)
    );
  }, [currentUser, orders]);

  const masterUrgentFeed = useMemo(() => {
    if (!currentUser || currentUser.role !== 'master') return [];
    return orders.filter(
      (o) =>
        o.status === 'searching' &&
        !o.is_scheduled &&
        !(o.skipped_by || []).includes(currentUser.id) &&
        (!o.is_pro_exclusive || currentUser.pro_subscribed)
    );
  }, [currentUser, orders]);

  const masterScheduledOrders = useMemo(() => {
    if (!currentUser || currentUser.role !== 'master') return [];
    return orders.filter(
      (o) =>
        (o.status === 'searching' && o.is_scheduled) ||
        (o.status === 'scheduled' && o.master_id === currentUser.id)
    );
  }, [currentUser, orders]);

  const masterSelectedOrder = useMemo(() => {
    let chosen: RAOrder | null = null;
    if (masterTab === 'active') {
      chosen =
        (masterActiveOrderId
          ? masterActiveOrders.find((o) => o.id === masterActiveOrderId)
          : null) ||
        masterActiveOrders[0] ||
        null;
    } else if (masterTab === 'feed') {
      chosen = masterUrgentFeed[0] || null;
    } else if (masterTab === 'scheduled') {
      chosen = masterScheduledOrders[0] || null;
    }
    return chosen ? interpolateOrderDriving(chosen, driveNowMs) : null;
  }, [masterTab, masterActiveOrders, masterActiveOrderId, masterUrgentFeed, masterScheduledOrders, driveNowMs]);

  const masterPendingBadgeCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'searching' ||
          ((o.master_id === DEMO_MASTER_ID || o.master_id === currentUser?.id) &&
            ['accepted', 'en_route', 'arrived'].includes(o.status))
      ).length,
    [orders, currentUser?.id]
  );

  // Estimate for Driver booking
  const estimate = useMemo(
    () =>
      computeEstimate({
        serviceType: selectedService,
        lat: pickupLat,
        lng: pickupLng,
        destLat: selectedService === 'tow' ? destLat : null,
        destLng: selectedService === 'tow' ? destLng : null,
        gearbox,
        symptoms,
        parts,
        hasPass: Boolean(currentUser?.has_pass),
        providers,
      }),
    [selectedService, pickupLat, pickupLng, destLat, destLng, gearbox, symptoms, parts, currentUser?.has_pass, providers]
  );

  // Handlers
  const handleAuthenticated = (user: RAUser) => {
    localStorage.setItem(SESSION_KEY, user.id);
    setCurrentUser(user);
    setCarModel(user.vehicle || CAR_TAGS[0].model);
    setCarPlate(user.plate || CAR_TAGS[0].plate);
    setPaymentMethod(user.payment_method || 'Payme');
    if (user.role === 'master') setMasterTab('feed');
    showToast(`Добро пожаловать, ${user.full_name}`);
  };

  const handleLogout = () => {
    localStorage.removeItem(SESSION_KEY);
    setCurrentUser(null);
    setDrawerOpen(false);
    setDrawerSection(null);
    setTrackedOrderId(null);
    setDriverScreen('home');
  };

  const handleUpdateProfile = async (patch: Partial<RAUser>) => {
    if (!currentUser) return;
    const { data, error } = await supabase
      .from('ra_users')
      .update(patch)
      .eq('id', currentUser.id)
      .select('*')
      .single();
    if (!error && data) {
      setCurrentUser(data as RAUser);
    }
  };

  const handleMapCenterPick = useCallback(
    (lat: number, lng: number) => {
      if (driverScreen === 'home') {
        setPickupLat(lat);
        setPickupLng(lng);
        setPickupAddress(approximateTashkentAddress(lat, lng));
      } else if (driverScreen === 'dest-pick') {
        setDestLat(lat);
        setDestLng(lng);
        setDestAddress(approximateTashkentAddress(lat, lng));
      }
    },
    [driverScreen]
  );

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      mapCtrlRef.current?.flyTo(TASHKENT_CENTER[0], TASHKENT_CENTER[1], 14);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        mapCtrlRef.current?.flyTo(lat, lng, 15);
        handleMapCenterPick(lat, lng);
        showToast('Ваше местоположение определено');
      },
      () => {
        mapCtrlRef.current?.flyTo(TASHKENT_CENTER[0], TASHKENT_CENTER[1], 14);
        showToast('Показан центр Ташкента');
      }
    );
  };

  const handleCreateOrder = async () => {
    if (!currentUser) return;
    setSubmittingOrder(true);
    try {
      const symCatalog = SYMPTOMS_BY_SERVICE[selectedService] || [];
      const symLabels = symptoms
        .map((id) => symCatalog.find((s) => s.id === id)?.label)
        .filter(Boolean) as string[];

      const routePoints =
        selectedService === 'tow' && destLat != null && destLng != null
          ? await fetchRoadRoute(pickupLat, pickupLng, destLat, destLng)
          : [];

      const nextSeq = Math.floor(1000 + (Date.now() % 890000));
      const newOrderId = `RA-${nextSeq}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      const safeTotal = Math.round(Number(estimate.total_price) || 0);
      const safeDiscount = Math.round(Number(estimate.discount_amount) || 0);
      const safeEta = Math.max(1, Math.round(Number(estimate.eta_min) || 10));
      const safeDist = Number(estimate.nearest_provider_distance_km) || 3.5;

      const { data, error } = await supabase
        .from('ra_orders')
        .insert({
          id: newOrderId,
          seq: nextSeq,
          driver_id: currentUser.id || null,
          status: 'searching',
          is_scheduled: Boolean(isScheduledBooking),
          is_pro_exclusive: false,
          scheduled_date: isScheduledBooking ? scheduledDate : null,
          scheduled_time: isScheduledBooking ? scheduledTime : null,
          service_type: String(selectedService || 'mechanic'),
          service_title: String(estimate.service_title || 'Механик'),
          customer_name: String(currentUser.full_name || 'Клиент'),
          customer_phone: String(currentUser.phone || '+998'),
          lat: Number(pickupLat) || TASHKENT_CENTER[0],
          lng: Number(pickupLng) || TASHKENT_CENTER[1],
          address: String(pickupAddress || 'Ташкент'),
          dest_lat: selectedService === 'tow' && destLat != null ? Number(destLat) : null,
          dest_lng: selectedService === 'tow' && destLng != null ? Number(destLng) : null,
          dest_address: selectedService === 'tow' && destAddress ? String(destAddress) : null,
          car_model: String(carModel || 'Chevrolet Cobalt'),
          car_plate: String(carPlate || ''),
          gearbox: gearbox === 'manual' ? 'manual' : 'auto',
          gearbox_label: gearbox === 'manual' ? 'Механика (МКПП)' : 'Автомат (АКПП)',
          symptoms: Array.isArray(symptoms) ? symptoms : [],
          symptom_labels: Array.isArray(symLabels) ? symLabels : [],
          parts_used: Array.isArray(estimate.parts_labels) ? estimate.parts_labels : [],
          comment: String(comment || '').trim(),
          photo_data: orderPhoto || null,
          payment_method: String(paymentMethod || 'Payme'),
          total_price: safeTotal,
          discount_amount: safeDiscount,
          breakdown: Array.isArray(estimate.breakdown) ? estimate.breakdown : [],
          is_out_of_city: Boolean(estimate.is_out_of_city),
          tow_distance_km: Number(estimate.tow_distance_km) || 0,
          eta_min: safeEta,
          initial_eta_min: safeEta,
          initial_distance_km: safeDist,
          remaining_distance_km: safeDist,
          route_points: Array.isArray(routePoints) ? routePoints : [],
          remaining_route_points: Array.isArray(routePoints) ? routePoints : [],
        })
        .select('*')
        .single();

      if (error) throw error;
      const created = data as RAOrder;
      setOrders((prev) => (prev.some((o) => o.id === created.id) ? prev : [created, ...prev]));
      setTrackedOrderId(created.id);
      setDriverScreen('tracking');

      if (isScheduledBooking) {
        await pushNotification(
          currentUser.id,
          'driver',
          'Заказ запланирован',
          `${created.service_title} на ${scheduledDate} в ${scheduledTime}. Мы напомним о подаче мастера.`,
          created.id
        );
      }
      showToast(isScheduledBooking ? 'Запись создана! Можно свернуть и оформить другой заказ' : 'Ищем ближайшего мастера...');
    } catch (err: unknown) {
      const detail =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: string }).message || '')
          : '';
      showToast(detail ? `Ошибка заказа: ${detail.slice(0, 70)}` : 'Не удалось создать заказ');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    await supabase.from('ra_orders').update({ status: 'cancelled' }).eq('id', orderId);
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: 'cancelled' } : o)));
    if (trackedOrderId === orderId) {
      setTrackedOrderId(null);
      setDriverScreen('home');
    }
    showToast('Заказ отменён');
  };

  // Master actions
  const resolveMasterDispatchCoords = (order: RAOrder): [number, number] => {
    if (!currentUser) return [order.lat + 0.015, order.lng - 0.014];
    const dist = haversineKm(currentUser.lat, currentUser.lng, order.lat, order.lng);
    // Keep Demo Master dispatch ~2.1 km from pickup so the OSRM animation is always crisp inside Tashkent
    if (isDemoAccount && (dist > 6.5 || dist < 0.45)) {
      return [Number((order.lat + 0.015).toFixed(6)), Number((order.lng - 0.014).toFixed(6))];
    }
    return [currentUser.lat, currentUser.lng];
  };

  const handleMasterAcceptOrder = async (order: RAOrder) => {
    if (!currentUser || busyOrderId) return;
    if (!order.is_scheduled && masterActiveOrders.length >= 3) {
      showToast('Максимум 3 активных заказа одновременно — завершите или снимите один');
      return;
    }

    setBusyOrderId(order.id);
    try {
      const [startLat, startLng] = resolveMasterDispatchCoords(order);
      const routePts = await fetchRoadRoute(startLat, startLng, order.lat, order.lng);
      const dispatchDistKm = Number(Math.max(0.8, haversineKm(startLat, startLng, order.lat, order.lng) * 1.25).toFixed(1));
      const dispatchEta = Math.max(4, Math.round(dispatchDistKm / 0.42 + 2));
      // CRITICAL FIX: Scheduled order transitions to 'scheduled' (stays in Брони, NOT active urgent В работе!)
      const nextStatus = order.is_scheduled ? 'scheduled' : 'accepted';

      const { data, error } = await supabase
        .from('ra_orders')
        .update({
          master_id: currentUser.id,
          status: nextStatus,
          provider_snapshot: {
            id: currentUser.id,
            full_name: currentUser.full_name,
            phone: currentUser.phone,
            vehicle: currentUser.vehicle,
            plate: currentUser.plate,
            rating: currentUser.rating,
            orders_count: currentUser.orders_count,
            specialization: currentUser.specialization,
          },
          provider_lat: startLat,
          provider_lng: startLng,
          eta_min: dispatchEta,
          initial_eta_min: dispatchEta,
          initial_distance_km: dispatchDistKm,
          remaining_distance_km: dispatchDistKm,
          route_points: routePts,
          remaining_route_points: routePts,
        })
        .eq('id', order.id)
        .eq('status', 'searching')
        .select('*')
        .single();

      if (error || !data) {
        showToast('Заказ уже принят другим мастером или отменён');
        return;
      }

      const updatedOrder = data as RAOrder;
      setOrders((prev) => prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o)));
      if (!order.is_scheduled) {
        setMasterActiveOrderId(updatedOrder.id);
      }
      setMasterTab(order.is_scheduled ? 'scheduled' : 'active');

      // Auto welcome message + notification (non-blocking so UI switches immediately!)
      void supabase.from('ra_messages').insert({
        channel_type: 'order',
        channel_id: order.id,
        sender_id: currentUser.id,
        sender_role: 'master',
        sender_name: currentUser.full_name,
        text: order.is_scheduled
          ? `Ассалому алайкум! Подтвердил вашу бронь на ${order.scheduled_date} в ${order.scheduled_time}.`
          : `Ассалому алайкум! Заказ принял, готовлюсь к выезду (${currentUser.vehicle}, ${currentUser.plate}).`,
        image_data: null,
      });

      void pushNotification(
        order.driver_id,
        'driver',
        order.is_scheduled ? 'Мастер подтвердил вашу бронь' : 'Мастер принял заказ',
        order.is_scheduled
          ? `${currentUser.full_name} закрепил за собой запись на ${order.scheduled_date} в ${order.scheduled_time}.`
          : `${currentUser.full_name} (${currentUser.plate}) готовится к выезду.`,
        order.id
      );

      showToast(
        order.is_scheduled
          ? 'Бронь принята и сохранена во вкладке «Брони»'
          : 'Заказ принят! Маршрут построен — нажмите «Я выехал к клиенту»'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMasterAdvanceStatus = async (order: RAOrder, nextStatus: 'en_route' | 'arrived' | 'completed') => {
    if (!currentUser || busyOrderId) return;
    setBusyOrderId(order.id);
    try {
      const patch: Record<string, unknown> = { status: nextStatus };

      if (nextStatus === 'en_route') {
        const startLat = order.provider_lat ?? resolveMasterDispatchCoords(order)[0];
        const startLng = order.provider_lng ?? resolveMasterDispatchCoords(order)[1];
        const routePts =
          Array.isArray(order.route_points) && order.route_points.length >= 2
            ? order.route_points
            : await fetchRoadRoute(startLat, startLng, order.lat, order.lng);
        patch.route_points = routePts;
        patch.remaining_route_points = routePts;
        patch.provider_lat = routePts[0][0];
        patch.provider_lng = routePts[0][1];
        patch.en_route_ts = Date.now();
      } else if (nextStatus === 'arrived') {
        patch.provider_lat = order.lat;
        patch.provider_lng = order.lng;
        patch.remaining_route_points = [];
        patch.eta_min = 0;
        patch.remaining_distance_km = 0;
      } else if (nextStatus === 'completed') {
        patch.completed_at = new Date().toISOString();
        patch.work_done_details =
          workDoneDraft.trim() || `Услуга «${order.service_title}» выполнена в полном объёме.`;
      }

      const { data, error } = await supabase
        .from('ra_orders')
        .update(patch)
        .eq('id', order.id)
        .select('*')
        .single();
      if (error) {
        showToast(`Ошибка статуса: ${error.message.slice(0, 60)}`);
        return;
      }
      if (data) {
        const updated = data as RAOrder;
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        if (nextStatus === 'en_route' || nextStatus === 'arrived') {
          setMasterActiveOrderId(updated.id);
          setMasterTab('active');
        } else if (nextStatus === 'completed') {
          setMasterActiveOrderId(null);
        }
      }

      if (nextStatus === 'en_route') {
        setDriveNowMs(Date.now());
        void supabase.from('ra_messages').insert({
          channel_type: 'order',
          channel_id: order.id,
          sender_id: currentUser.id,
          sender_role: 'master',
          sender_name: currentUser.full_name,
          text: `Я выехал к вам! Ориентировочно буду через ${order.eta_min || 8} мин.`,
          image_data: null,
        });
        void pushNotification(
          order.driver_id,
          'driver',
          'Мастер выехал к вам',
          `${currentUser.full_name} уже в пути. Ориентировочно ${order.eta_min} мин.`,
          order.id
        );
        showToast('Вы выехали к клиенту! Движение по маршруту запущено.');
      } else if (nextStatus === 'arrived') {
        void supabase.from('ra_messages').insert({
          channel_type: 'order',
          channel_id: order.id,
          sender_id: currentUser.id,
          sender_role: 'master',
          sender_name: currentUser.full_name,
          text: 'Прибыл на точку, включил аварийку. Подхожу к вашему автомобилю.',
          image_data: null,
        });
        void pushNotification(
          order.driver_id,
          'driver',
          'Мастер прибыл на место',
          `${currentUser.full_name} (${currentUser.plate}) ожидает вас у автомобиля.`,
          order.id
        );
        showToast('Статус обновлён: Вы на месте');
      } else if (nextStatus === 'completed') {
        setWorkDoneDraft('');
        void pushNotification(
          order.driver_id,
          'driver',
          'Заказ завершён',
          `Спасибо, что выбрали AvtoYordam! Будем рады вашей оценке мастера ${currentUser.full_name}.`,
          order.id
        );
        showToast('Заказ завершён! Данные сохранены в историю обслуживания.');
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSubmitReview = async () => {
    if (!reviewOrderId || !currentUser) return;
    const targetOrder = orders.find((o) => o.id === reviewOrderId);
    if (!targetOrder) return;

    const finalRating = ratingValue > 0 ? ratingValue : 5;
    const fullComment = [compliments.join(' · '), reviewText.trim()].filter(Boolean).join('. ');

    setSubmittingReview(true);
    try {
      await supabase
        .from('ra_orders')
        .update({
          rating: finalRating,
          review_text: fullComment || null,
          review_photo: reviewPhoto,
        })
        .eq('id', reviewOrderId);

      // Update Master's served-cars count, live rating, and photo reviews!
      if (targetOrder.master_id) {
        const { data: mData } = await supabase
          .from('ra_users')
          .select('*')
          .eq('id', targetOrder.master_id)
          .maybeSingle();

        if (mData) {
          const m = mData as RAUser;
          const newCount = (m.orders_count || 0) + 1;
          const prevSum = Number(m.rating_sum || Number(m.rating || 5) * (m.orders_count || 1));
          const newSum = prevSum + finalRating;
          const newRating = Number((newSum / Math.max(1, newCount)).toFixed(2));
          const newReviews = [
            {
              author: currentUser.full_name,
              rating: finalRating,
              text: fullComment || 'Отличная работа!',
              date: new Date().toLocaleDateString('ru-RU'),
              photo: reviewPhoto,
            },
            ...(m.reviews || []),
          ];

          await supabase
            .from('ra_users')
            .update({
              orders_count: newCount,
              rating_sum: newSum,
              rating: newRating,
              reviews: newReviews,
            })
            .eq('id', m.id);
        }
      }

      setReviewOrderId(null);
      setTrackedOrderId(null);
      setDriverScreen('home');
      showToast('Спасибо за отзыв! Запись добавлена в историю обслуживания.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleStarClick = (starIdx: number) => {
    const next = ratingValue === starIdx ? starIdx - 1 : starIdx;
    setAnimatingStar({ idx: starIdx, dir: next >= starIdx ? 'lit' : 'unlit' });
    setRatingValue(next);
    setTimeout(() => setAnimatingStar(null), 420);
  };

  const openOrderChat = (order: RAOrder) => {
    if (!currentUser) return;
    const isDriver = currentUser.role === 'driver';
    const peerId = isDriver ? order.master_id : order.driver_id;
    const peerName = isDriver
      ? order.provider_snapshot?.full_name || 'Мастер'
      : order.customer_name || 'Клиент';

    setChatConfig({
      open: true,
      channelType: 'order',
      channelId: order.id,
      title: `Чат по заказу #RA-${order.seq}`,
      subtitle: `${peerName} · ${order.service_title}`,
      peerUserId: peerId,
      peerName,
      quickReplies: isDriver
        ? ['Включил аварийку', 'Стою у обочины', 'Колёса ровно']
        : ['Выехал, буду вовремя', 'Включите аварийку', 'Я на месте'],
    });
  };

  const openConsultChat = (peerId: string, peerName: string, channelId?: string) => {
    if (!currentUser) return;
    const chId = channelId || [currentUser.id, peerId].sort().join(':');
    setChatConfig({
      open: true,
      channelType: 'consultation',
      channelId: chId,
      title: `Консультация · ${peerName}`,
      subtitle: 'Чат с фото + аудио/видеозвонок',
      peerUserId: peerId,
      peerName,
      quickReplies:
        currentUser.role === 'driver'
          ? ['Отправляю фото подкапотного', 'Можно созвониться по видео?']
          : ['Пришлите фото панели приборов', 'Включите видео, посмотрим вместе'],
    });
  };

  const handleStartCall = useCallback(
    (mode: 'audio' | 'video', targetUserId: string, targetName: string) => {
      setDrawerOpen(false);
      // Look up phone for optional carrier fallback button if 4G CGNAT blocks P2P
      const matchedProvider = providers.find((p) => p.id === targetUserId);
      const matchedOrder = orders.find(
        (o) => o.driver_id === targetUserId || o.master_id === targetUserId
      );
      const targetPhone =
        matchedProvider?.phone ||
        (matchedOrder?.driver_id === targetUserId
          ? matchedOrder.customer_phone
          : matchedOrder?.provider_snapshot?.phone) ||
        '';
      setOutgoingCall({
        mode,
        targetUserId,
        targetName,
        targetPhone,
        callId: `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      });
    },
    [providers, orders]
  );

  const handleClearOutgoingCall = useCallback(() => {
    setOutgoingCall(null);
  }, []);

  const scrollServices = (dir: -1 | 1) => {
    serviceScrollRef.current?.scrollBy({ left: dir * 160, behavior: 'smooth' });
  };

  if (booting) {
    return (
      <div className="app-shell bg-[#F6F7F9] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-[#9F1239] text-white mx-auto flex items-center justify-center shadow-lg">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="text-[14px] font-extrabold text-[#111318]">RoadAssist Tashkent</div>
          <div className="text-[12px] text-[#525866]">Подключение к облаку...</div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const unreadNotifCount = notifications.filter((n) => !n.is_read).length;
  const activeChatOrder = currentUser.role === 'driver' ? driverActiveOrder : masterSelectedOrder;
  const showFloatingChatBtn = Boolean(
    activeChatOrder &&
      activeChatOrder.master_id &&
      ['scheduled', 'accepted', 'en_route', 'arrived'].includes(activeChatOrder.status)
  );

  return (
    <div className="app-shell">
      {/* FULL-SCREEN MAP */}
      <TashkentMap
        role={currentUser.role}
        driverScreen={driverScreen}
        activeOrder={driverActiveOrder}
        masterSelectedOrder={masterSelectedOrder}
        providers={providers}
        centerPinText={
          driverScreen === 'dest-pick'
            ? destAddress.slice(0, 26)
            : `${pickupAddress.slice(0, 22)} · ~${estimate.eta_min} мин`
        }
        onMapCenterPick={handleMapCenterPick}
        onSelectSto={(sto) => setSelectedSto(sto)}
        controllerRef={mapCtrlRef}
      />

      {/* TOP FLOATING HEADER */}
      <div className="absolute top-3 left-3 right-3 z-[500] flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              setDrawerSection(null);
              setDrawerOpen(true);
            }}
            className="relative w-10 h-10 rounded-full bg-white/95 backdrop-blur-md border border-[#E5E7EB] shadow-md flex items-center justify-center text-[#111318] tap-scale"
          >
            <Menu className="w-5 h-5" />
            {unreadNotifCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#9F1239] text-white text-[9.5px] font-extrabold flex items-center justify-center">
                {unreadNotifCount}
              </span>
            )}
          </button>

          <div className="px-2.5 py-1.5 rounded-full bg-white/95 backdrop-blur-md border border-[#E5E7EB] shadow-md flex items-center gap-1.5 min-w-0">
            <div className="w-6 h-6 rounded-full bg-[#9F1239] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
            </div>
            <div className="leading-tight min-w-0">
              <div className="text-[12px] font-extrabold text-[#111318] flex items-center gap-1 truncate">
                <span className={isDemoAccount ? 'hidden min-[390px]:inline' : ''}>AvtoYordam</span>
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    currentUser.role === 'master'
                      ? currentUser.online
                        ? 'bg-[#15803D]'
                        : 'bg-[#94A3B8]'
                      : 'bg-[#15803D]'
                  }`}
                />
              </div>
              {!isDemoAccount && (
                <div className="text-[10px] font-semibold text-[#525866] truncate">
                  {currentUser.role === 'master'
                    ? currentUser.online
                      ? 'Вы на линии'
                      : 'Вы не на линии'
                    : `${providers.filter((p) => p.online).length} экипажей рядом`}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          {isDemoAccount && (
            <div className="p-0.5 rounded-full bg-white/95 backdrop-blur-md border border-[#E5E7EB] shadow-md flex items-center text-[11px] font-extrabold">
              <button
                type="button"
                disabled={switchingDemo}
                onClick={() => handleSwitchDemoRole('driver')}
                className={`px-2.5 py-1.5 rounded-full transition tap-scale ${
                  currentUser.role === 'driver'
                    ? 'bg-[#111318] text-white'
                    : 'text-[#525866] hover:text-[#111318]'
                }`}
              >
                Водитель
              </button>
              <button
                type="button"
                disabled={switchingDemo}
                onClick={() => handleSwitchDemoRole('master')}
                className={`px-2.5 py-1.5 rounded-full transition flex items-center gap-1 tap-scale ${
                  currentUser.role === 'master'
                    ? 'bg-[#111318] text-white'
                    : 'text-[#525866] hover:text-[#111318]'
                }`}
              >
                <span>Мастер</span>
                {masterPendingBadgeCount > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#9F1239] text-white text-[9.5px] font-extrabold flex items-center justify-center">
                    {masterPendingBadgeCount}
                  </span>
                )}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setPromoOpen(true)}
            title="Подписка"
            className="w-10 h-10 rounded-full bg-[#9F1239] text-white shadow-md flex items-center justify-center tap-scale shrink-0"
          >
            <Crown className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* FLOATING RIGHT MAP ZOOM CONTROLS (+ / -) */}
      <div className="absolute right-3 top-20 z-[450] flex flex-col gap-2">
        <button
          type="button"
          onClick={() => mapCtrlRef.current?.zoomIn()}
          className="w-10 h-10 rounded-full bg-white/95 border border-[#E5E7EB] shadow-md flex items-center justify-center text-[#111318] tap-scale"
        >
          <Plus className="w-4.5 h-4.5" />
        </button>
        <button
          type="button"
          onClick={() => mapCtrlRef.current?.zoomOut()}
          className="w-10 h-10 rounded-full bg-white/95 border border-[#E5E7EB] shadow-md flex items-center justify-center text-[#111318] tap-scale"
        >
          <Minus className="w-4.5 h-4.5" />
        </button>
      </div>

      {/* TOAST NOTIFICATION */}
      {toast && (
        <div className="absolute top-16 left-4 right-4 z-[1500] bg-[#111318] text-white text-[12.5px] font-bold px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2">
          <BellRing className="w-4 h-4 text-[#FDA4AF] shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* STO POPUP CARD */}
      {selectedSto && (
        <div className="absolute inset-x-3 bottom-4 z-[900] bg-white rounded-[24px] p-4 border border-[#E5E7EB] shadow-2xl space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#9F1239]">
                {selectedSto.category}
              </div>
              <div className="text-[15.5px] font-extrabold text-[#111318]">{selectedSto.name}</div>
              <div className="text-[12px] text-[#525866] mt-0.5">{selectedSto.address}</div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSto(null)}
              className="w-8 h-8 rounded-full bg-[#ECEEF2] flex items-center justify-center text-[#111318]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-3 text-[12px] font-bold text-[#111318]">
            <span className="inline-flex items-center gap-1">
              <Star className="w-3.5 h-3.5 fill-[#F59E0B] text-[#F59E0B]" />
              {selectedSto.rating.toFixed(2)} ({selectedSto.reviews_count})
            </span>
            <span className="text-[#525866]">· {selectedSto.hours}</span>
          </div>
          <div className="flex gap-2 pt-1">
            <a
              href={`tel:${selectedSto.phone}`}
              className="flex-1 h-10 rounded-xl bg-[#ECEEF2] text-[#111318] font-bold text-[12.5px] flex items-center justify-center gap-1.5"
            >
              <Phone className="w-3.5 h-3.5" />
              Позвонить
            </a>
            {currentUser.role === 'driver' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedService('tow');
                  setDestLat(selectedSto.lat);
                  setDestLng(selectedSto.lng);
                  setDestAddress(selectedSto.name);
                  setSelectedSto(null);
                  setDriverScreen('details');
                  showToast(`Выбран пункт назначения: ${selectedSto.name}`);
                }}
                className="flex-1 h-10 rounded-xl bg-[#9F1239] text-white font-bold text-[12.5px] tap-scale"
              >
                Эвакуатор сюда
              </button>
            )}
          </div>
        </div>
      )}

      {/* ==================== BOTTOM SHEET: DRIVER ==================== */}
      {currentUser.role === 'driver' && !selectedSto && (
        <div className="absolute inset-x-0 bottom-0 z-[600] bg-white rounded-t-[26px] shadow-[0_-10px_36px_rgba(17,19,24,0.14)] border-t border-[#E5E7EB] max-h-[64%] flex flex-col">
          {/* Docked Chat (left) & GPS Locate (right) ALWAYS 12px above sheet */}
          <div className="sheet-dock-controls">
            <div>
              {showFloatingChatBtn && activeChatOrder && (
                <button
                  type="button"
                  onClick={() => openOrderChat(activeChatOrder)}
                  className="w-12 h-12 rounded-full bg-[#9F1239] text-white shadow-[0_8px_22px_rgba(159,18,57,0.38)] flex items-center justify-center tap-scale"
                  title="Открыть чат на весь экран"
                >
                  <MessageCircle className="w-5 h-5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleLocateMe}
              title="Моё местоположение"
              className="w-11 h-11 rounded-full bg-white/95 border border-[#E5E7EB] shadow-md flex items-center justify-center text-[#9F1239] tap-scale"
            >
              <Navigation className="w-5 h-5" />
            </button>
          </div>
          <div className="w-10 h-1 rounded-full bg-[#D1D5DB] mx-auto my-2.5 shrink-0" />

          <div className="flex-1 overflow-y-auto clean-scroll px-4 pb-4 space-y-3.5">
            {/* DRIVER HOME */}
            {driverScreen === 'home' && (
              <>
                {/* Urgent vs Scheduled Switcher */}
                <div className="grid grid-cols-2 p-1 rounded-full bg-[#ECEEF2]">
                  <button
                    type="button"
                    onClick={() => setIsScheduledBooking(false)}
                    className={`py-2 rounded-full text-[12px] font-bold flex items-center justify-center gap-1.5 transition ${
                      !isScheduledBooking ? 'bg-[#9F1239] text-white shadow-sm' : 'text-[#525866]'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    Срочно сейчас
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsScheduledBooking(true)}
                    className={`py-2 rounded-full text-[12px] font-bold flex items-center justify-center gap-1.5 transition ${
                      isScheduledBooking ? 'bg-[#9F1239] text-white shadow-sm' : 'text-[#525866]'
                    }`}
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    Запланировать
                  </button>
                </div>

                {/* Pickup Address Box */}
                <div className="p-3 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-[#111318] text-white text-[12px] font-extrabold flex items-center justify-center shrink-0">
                        A
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10.5px] font-semibold text-[#525866]">Откуда забрать авто</div>
                        <div className="text-[13.5px] font-extrabold text-[#111318] truncate">{pickupAddress}</div>
                      </div>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-full bg-[#FFF1F3] text-[#9F1239] text-[11.5px] font-extrabold">
                      ~{estimate.eta_min} мин
                    </span>
                  </div>

                  <div className="flex gap-1.5 overflow-x-auto clean-scroll">
                    {LOCATION_PRESETS.map((loc) => (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => {
                          setPickupLat(loc.lat);
                          setPickupLng(loc.lng);
                          setPickupAddress(loc.address);
                          mapCtrlRef.current?.flyTo(loc.lat, loc.lng, 14);
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-full bg-white border border-[#E5E7EB] text-[11px] font-bold text-[#111318] hover:border-[#9F1239]"
                      >
                        {loc.shortTitle}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Service Carousel with Scroll Arrows */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-extrabold text-[#111318]">Какая помощь нужна?</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => scrollServices(-1)}
                        aria-label="Прокрутить влево"
                        className="w-7 h-7 rounded-full bg-[#ECEEF2] text-[#111318] flex items-center justify-center tap-scale"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollServices(1)}
                        aria-label="Прокрутить вправо"
                        className="w-7 h-7 rounded-full bg-[#ECEEF2] text-[#111318] flex items-center justify-center tap-scale"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div ref={serviceScrollRef} className="flex gap-2.5 overflow-x-auto clean-scroll pb-1">
                    {SERVICES.map((svc) => {
                      const active = selectedService === svc.id;
                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => {
                            setSelectedService(svc.id);
                            setSymptoms([]);
                          }}
                          className={`shrink-0 w-[124px] p-3 rounded-2xl border text-left transition-all tap-scale ${
                            active
                              ? 'bg-[#9F1239] border-[#9F1239] text-white shadow-[0_8px_18px_rgba(159,18,57,0.26)]'
                              : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                          }`}
                        >
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center mb-2.5 ${
                              active ? 'bg-white/20 text-white' : 'bg-white text-[#9F1239] border border-[#E5E7EB]'
                            }`}
                          >
                            <ServiceIcon id={svc.id} className="w-4.5 h-4.5" />
                          </div>
                          <div className={`text-[13px] font-extrabold leading-tight ${active ? 'text-white' : 'text-[#111318]'}`}>
                            {svc.title}
                          </div>
                          <div className={`text-[11px] font-mono font-semibold mt-1 ${active ? 'text-white/85' : 'text-[#525866]'}`}>
                            от {(svc.priceFrom / 1000).toFixed(0)} 000
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Primary CTA */}
                <button
                  type="button"
                  onClick={() => setDriverScreen(selectedService === 'tow' ? 'dest-pick' : 'details')}
                  className="w-full h-12 rounded-2xl bg-[#9F1239] hover:bg-[#881337] text-white font-bold text-[14px] px-4 flex items-center justify-between shadow-[0_8px_20px_rgba(159,18,57,0.28)] tap-scale"
                >
                  <span>{selectedService === 'tow' ? 'Выбрать куда везти' : 'Указать авто и проблему'}</span>
                  <span className="font-mono text-[13px] px-2.5 py-1 rounded-full bg-white/15">
                    {formatUZS(estimate.total_price)} →
                  </span>
                </button>
              </>
            )}

            {/* DRIVER DEST-PICK (for Tow Truck) */}
            {driverScreen === 'dest-pick' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDriverScreen('home')}
                    className="w-8 h-8 rounded-full bg-[#ECEEF2] flex items-center justify-center"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="text-[15px] font-extrabold text-[#111318]">Куда доставить автомобиль?</div>
                </div>

                <div className="p-3 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] space-y-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-[#9F1239] text-white text-[12px] font-extrabold flex items-center justify-center shrink-0">
                      B
                    </div>
                    <div className="text-[13.5px] font-extrabold text-[#111318] truncate">{destAddress}</div>
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto clean-scroll">
                    {DEST_PRESETS.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setDestLat(d.lat);
                          setDestLng(d.lng);
                          setDestAddress(d.address);
                          mapCtrlRef.current?.flyTo(d.lat, d.lng, 14);
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-full bg-white border border-[#E5E7EB] text-[11px] font-bold text-[#111318]"
                      >
                        {d.shortTitle}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDriverScreen('details')}
                  className="w-full h-12 rounded-2xl bg-[#9F1239] text-white font-bold text-[14px] flex items-center justify-center gap-2 tap-scale"
                >
                  Подтвердить точку B · {formatUZS(estimate.total_price)}
                </button>
              </div>
            )}

            {/* DRIVER DETAILS */}
            {driverScreen === 'details' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDriverScreen(selectedService === 'tow' ? 'dest-pick' : 'home')}
                      className="w-8 h-8 rounded-full bg-[#ECEEF2] flex items-center justify-center"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="text-[15px] font-extrabold text-[#111318]">
                      {estimate.service_title} · Детали
                    </div>
                  </div>
                  <span className="font-mono text-[13.5px] font-extrabold text-[#9F1239]">
                    {formatUZS(estimate.total_price)}
                  </span>
                </div>

                {/* Scheduled Date & Time Picker */}
                {isScheduledBooking && (
                  <div className="p-3 rounded-2xl bg-[#FFF1F3] border border-[#FECDD3] space-y-2">
                    <div className="text-[12px] font-extrabold text-[#9F1239] flex items-center gap-1.5">
                      <CalendarClock className="w-4 h-4" />
                      Дата и время подачи мастера
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={scheduledDate}
                        onChange={(e) => setScheduledDate(e.target.value)}
                        className="h-10 px-3 rounded-xl bg-white border border-[#FECDD3] text-[13px] font-bold"
                      />
                      <input
                        type="time"
                        value={scheduledTime}
                        onChange={(e) => setScheduledTime(e.target.value)}
                        className="h-10 px-3 rounded-xl bg-white border border-[#FECDD3] text-[13px] font-bold"
                      />
                    </div>
                  </div>
                )}

                {/* Car & Gearbox */}
                <div className="space-y-2">
                  <div className="flex gap-1.5 overflow-x-auto clean-scroll">
                    {CAR_TAGS.map((c) => {
                      const active = carModel === c.model;
                      return (
                        <button
                          key={c.model}
                          type="button"
                          onClick={() => {
                            setCarModel(c.model);
                            setCarPlate(c.plate);
                          }}
                          className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-bold border transition ${
                            active
                              ? 'bg-[#9F1239] border-[#9F1239] text-white'
                              : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                          }`}
                        >
                          {c.model}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {(['auto', 'manual'] as const).map((g) => {
                      const active = gearbox === g;
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGearbox(g)}
                          className={`py-2 rounded-xl text-[12px] font-bold border transition ${
                            active
                              ? 'bg-[#9F1239] border-[#9F1239] text-white'
                              : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                          }`}
                        >
                          {g === 'auto' ? 'Автомат / EV (АКПП)' : 'Механика (МКПП)'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Symptoms */}
                <div className="space-y-1.5">
                  <div className="text-[12px] font-bold text-[#525866]">Что случилось?</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(SYMPTOMS_BY_SERVICE[selectedService] || []).map((sym) => {
                      const active = symptoms.includes(sym.id);
                      return (
                        <button
                          key={sym.id}
                          type="button"
                          onClick={() =>
                            setSymptoms((prev) =>
                              prev.includes(sym.id) ? prev.filter((x) => x !== sym.id) : [...prev, sym.id]
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-[12px] font-bold border transition ${
                            active
                              ? 'bg-[#9F1239] border-[#9F1239] text-white'
                              : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                          }`}
                        >
                          {sym.label} {sym.priceTag ? `(${sym.priceTag})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Parts with Exact Prices */}
                <div className="space-y-1.5">
                  <div className="text-[12px] font-bold text-[#525866]">Нужны детали / расходники?</div>
                  <div className="flex flex-wrap gap-1.5">
                    {PARTS_OPTIONS.map((p) => {
                      const active = parts.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            setParts((prev) =>
                              prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-[11.5px] font-bold border transition ${
                            active
                              ? 'bg-[#9F1239] border-[#9F1239] text-white'
                              : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                          }`}
                        >
                          {p.label} · {formatUZS(p.price)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Comment & Photo */}
                <div className="flex gap-2 items-center">
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Комментарий мастеру (подъезд, ориентир)..."
                    className="flex-1 h-10 px-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[12.5px] font-medium"
                  />
                  <label className="w-10 h-10 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] flex items-center justify-center text-[#9F1239] cursor-pointer shrink-0">
                    <Camera className="w-4.5 h-4.5" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) setOrderPhoto(await compressImageFile(f));
                      }}
                    />
                  </label>
                </div>

                {/* Payment Method */}
                <div className="flex gap-1.5">
                  {PAYMENT_METHODS.map((pm) => {
                    const active = paymentMethod === pm;
                    return (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setPaymentMethod(pm)}
                        className={`flex-1 py-2 rounded-xl text-[12px] font-bold border transition ${
                          active
                            ? 'bg-[#9F1239] border-[#9F1239] text-white'
                            : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                        }`}
                      >
                        {pm}
                      </button>
                    );
                  })}
                </div>

                {/* Transparent Breakdown */}
                <div className="p-3 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] space-y-1 text-[12px]">
                  {estimate.breakdown.map((b, i) => (
                    <div key={i} className="flex justify-between gap-2">
                      <span className="text-[#525866]">{b.label}</span>
                      <span className={`font-mono font-bold ${b.amount < 0 ? 'text-[#9F1239]' : 'text-[#111318]'}`}>
                        {formatUZS(b.amount)}
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={submittingOrder}
                  onClick={handleCreateOrder}
                  className="w-full h-12 rounded-2xl bg-[#9F1239] text-white font-bold text-[14px] shadow-[0_8px_20px_rgba(159,18,57,0.28)] tap-scale disabled:opacity-60"
                >
                  {submittingOrder
                    ? 'Оформляем заказ...'
                    : isScheduledBooking
                    ? `Забронировать · ${formatUZS(estimate.total_price)}`
                    : `Вызвать сейчас · ${formatUZS(estimate.total_price)}`}
                </button>
              </div>
            )}

            {/* DRIVER TRACKING */}
            {driverScreen === 'tracking' && driverActiveOrder && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11.5px] font-bold text-[#868E9B]">
                        #RA-{driverActiveOrder.seq}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FFF1F3] text-[#9F1239]">
                        {driverActiveOrder.status === 'searching' &&
                          (driverActiveOrder.is_scheduled ? 'Ожидает брони' : 'Поиск мастера')}
                        {driverActiveOrder.status === 'scheduled' && 'Бронь подтверждена'}
                        {driverActiveOrder.status === 'accepted' && 'Мастер назначен'}
                        {driverActiveOrder.status === 'en_route' && 'Мастер в пути'}
                        {driverActiveOrder.status === 'arrived' && 'Мастер на месте'}
                      </span>
                    </div>
                    <div className="text-[16px] font-extrabold text-[#111318] mt-1">
                      {driverActiveOrder.is_scheduled && ['searching', 'scheduled'].includes(driverActiveOrder.status)
                        ? `Запись на ${driverActiveOrder.scheduled_date} в ${driverActiveOrder.scheduled_time}`
                        : driverActiveOrder.status === 'arrived'
                        ? 'Специалист прибыл к автомобилю'
                        : driverActiveOrder.status === 'en_route'
                        ? `Мастер едет · ~${driverActiveOrder.eta_min} мин (${driverActiveOrder.remaining_distance_km} км)`
                        : driverActiveOrder.status === 'accepted'
                        ? 'Заказ принят · готовится к выезду'
                        : `Поиск мастера · ~${driverActiveOrder.eta_min} мин`}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-[14.5px] font-extrabold text-[#111318]">
                      {formatUZS(driverActiveOrder.total_price)}
                    </div>
                    <div className="text-[11px] font-semibold text-[#525866]">
                      {driverActiveOrder.payment_method}
                    </div>
                  </div>
                </div>

                {/* Progress Bar with Labels */}
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'searching', label: 'Поиск' },
                      { id: 'accepted', label: 'Принят' },
                      { id: 'en_route', label: 'В пути' },
                      { id: 'arrived', label: 'На месте' },
                    ] as const
                  ).map((step, idx) => {
                    const orderIdx =
                      driverActiveOrder.status === 'searching' || driverActiveOrder.status === 'scheduled'
                        ? 0
                        : driverActiveOrder.status === 'accepted'
                        ? 1
                        : driverActiveOrder.status === 'en_route'
                        ? 2
                        : 3;
                    return (
                      <div key={step.id} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full transition-colors ${
                            idx <= orderIdx ? 'bg-[#9F1239]' : 'bg-[#ECEEF2]'
                          }`}
                        />
                        <div
                          className={`text-[10px] font-bold ${
                            idx <= orderIdx ? 'text-[#111318]' : 'text-[#868E9B]'
                          }`}
                        >
                          {step.label}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 1-Tap Demo Shortcut: Jump straight to Demo Master to accept order */}
                {isDemoAccount && driverActiveOrder.status === 'searching' && (
                  <div className="p-2.5 pl-3.5 rounded-2xl bg-[#FFF1F3] border border-[#FECDD3] flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#111318] leading-tight">
                      Принять заказ вручную для живого демо?
                    </span>
                    <button
                      type="button"
                      disabled={switchingDemo}
                      onClick={() =>
                        handleSwitchDemoRole(
                          'master',
                          driverActiveOrder.is_scheduled ? 'scheduled' : 'feed'
                        )
                      }
                      className="shrink-0 px-3.5 py-2 rounded-full bg-[#9F1239] text-white text-[12px] font-bold shadow-sm tap-scale"
                    >
                      Экран Мастера
                    </button>
                  </div>
                )}

                {/* Master Card */}
                {driverActiveOrder.provider_snapshot?.full_name && (
                  <div className="p-3 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#111318] text-white font-extrabold text-[13px] flex items-center justify-center shrink-0">
                        {getInitials(driverActiveOrder.provider_snapshot.full_name)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-extrabold text-[#111318] truncate">
                          {driverActiveOrder.provider_snapshot.full_name}
                        </div>
                        <div className="text-[11.5px] font-semibold text-[#525866] flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-0.5 text-[#111318] font-bold">
                            <Star className="w-3 h-3 fill-[#F59E0B] text-[#F59E0B]" />
                            {Number(driverActiveOrder.provider_snapshot.rating || 5).toFixed(2)}
                          </span>
                          <span>· {driverActiveOrder.provider_snapshot.plate}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openOrderChat(driverActiveOrder)}
                        className="w-9 h-9 rounded-full bg-white border border-[#E5E7EB] text-[#111318] flex items-center justify-center tap-scale"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                      {driverActiveOrder.master_id && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleStartCall(
                                'audio',
                                driverActiveOrder.master_id!,
                                driverActiveOrder.provider_snapshot?.full_name || 'Мастер'
                              )
                            }
                            className="w-9 h-9 rounded-full bg-[#FFF1F3] text-[#9F1239] flex items-center justify-center tap-scale"
                          >
                            <Phone className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleStartCall(
                                'video',
                                driverActiveOrder.master_id!,
                                driverActiveOrder.provider_snapshot?.full_name || 'Мастер'
                              )
                            }
                            className="w-9 h-9 rounded-full bg-[#9F1239] text-white flex items-center justify-center tap-scale"
                          >
                            <Video className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Scheduled Order: NEVER trap the driver! Allow minimizing to book another service */}
                {driverActiveOrder.is_scheduled && ['searching', 'scheduled'].includes(driverActiveOrder.status) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDismissedScheduledIds((prev) => [...prev, driverActiveOrder.id]);
                      setTrackedOrderId(null);
                      setDriverScreen('home');
                      showToast('Бронь сохранена в меню «Запланированные»');
                    }}
                    className="w-full h-11 rounded-2xl bg-[#111318] text-white font-bold text-[13px] flex items-center justify-center gap-2 tap-scale"
                  >
                    <CalendarClock className="w-4 h-4 text-[#FDA4AF]" />
                    Свернуть в запланированные и заказать ещё
                  </button>
                )}

                <div className="flex items-center justify-between pt-1 text-[12px]">
                  <span className="text-[#525866] truncate">
                    {driverActiveOrder.service_title} · {driverActiveOrder.car_model}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCancelOrder(driverActiveOrder.id)}
                    className="font-bold text-[#9F1239] shrink-0"
                  >
                    Отменить
                  </button>
                </div>
              </div>
            )}

            {/* DRIVER POLITE COMPLETION & 0-DEFAULT ANIMATED STARS REVIEW */}
            {driverScreen === 'completed' && driverActiveOrder && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-full bg-[#FFF1F3] text-[#9F1239] flex items-center justify-center">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-[15.5px] font-extrabold text-[#111318]">Помощь оказана!</div>
                      <div className="text-[11.5px] font-semibold text-[#525866]">
                        Будем рады вашей оценке мастера {driverActiveOrder.provider_snapshot?.full_name || ''}
                      </div>
                    </div>
                  </div>
                  <div className="font-mono text-[14px] font-extrabold text-[#111318]">
                    {formatUZS(driverActiveOrder.total_price)}
                  </div>
                </div>

                {driverActiveOrder.work_done_details && (
                  <div className="p-3 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] text-[12px] text-[#111318]">
                    <span className="font-bold text-[#9F1239]">Выполненные работы:</span>{' '}
                    {driverActiveOrder.work_done_details}
                  </div>
                )}

                {/* 0-Default Animated Stars */}
                <div className="text-center space-y-1.5">
                  <div className="flex items-center justify-center gap-2">
                    {[1, 2, 3, 4, 5].map((idx) => {
                      const isLit = idx <= ratingValue;
                      const animClass =
                        animatingStar?.idx === idx
                          ? animatingStar.dir === 'lit'
                            ? 'just-lit'
                            : 'just-unlit'
                          : '';
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleStarClick(idx)}
                          className={`star-btn ${isLit ? 'is-lit' : ''} ${animClass}`}
                        >
                          <Star
                            className={`w-6 h-6 transition ${
                              isLit ? 'fill-[#F59E0B] text-[#F59E0B]' : 'text-[#CBD5E1]'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[11.5px] font-semibold text-[#525866]">
                    {RATING_CAPTIONS[ratingValue]}
                  </div>
                </div>

                {/* Compliments */}
                <div className="flex flex-wrap justify-center gap-1.5">
                  {RATING_COMPLIMENTS.map((c) => {
                    const active = compliments.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() =>
                          setCompliments((prev) =>
                            prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
                          )
                        }
                        className={`px-3 py-1.5 rounded-full text-[11.5px] font-bold border transition ${
                          active
                            ? 'bg-[#9F1239] border-[#9F1239] text-white'
                            : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                        }`}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>

                {/* Comment + Review Photo */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    placeholder="Как поработал мастер? (необязательно)"
                    className="flex-1 h-10 px-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[12.5px]"
                  />
                  <label className="w-10 h-10 rounded-xl bg-[#FFF1F3] text-[#9F1239] flex items-center justify-center cursor-pointer shrink-0">
                    <Camera className="w-4.5 h-4.5" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) setReviewPhoto(await compressImageFile(f));
                      }}
                    />
                  </label>
                </div>

                {reviewPhoto && (
                  <div className="relative inline-block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={reviewPhoto} alt="Фото отзыва" className="h-20 rounded-xl border border-[#E5E7EB]" />
                    <button
                      type="button"
                      onClick={() => setReviewPhoto(null)}
                      className="w-5 h-5 rounded-full bg-[#111318] text-white flex items-center justify-center absolute -top-1.5 -right-1.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={submittingReview}
                  onClick={handleSubmitReview}
                  className="w-full h-12 rounded-2xl bg-[#9F1239] text-white font-bold text-[14px] tap-scale disabled:opacity-60"
                >
                  {submittingReview ? 'Сохраняем отзыв...' : 'Отправить отзыв и завершить'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== BOTTOM SHEET: MASTER ==================== */}
      {currentUser.role === 'master' && !selectedSto && (
        <div className="absolute inset-x-0 bottom-0 z-[600] bg-white rounded-t-[26px] shadow-[0_-10px_36px_rgba(17,19,24,0.14)] border-t border-[#E5E7EB] max-h-[65%] flex flex-col">
          {/* Docked Chat (left) & GPS Locate (right) ALWAYS 12px above sheet */}
          <div className="sheet-dock-controls">
            <div>
              {showFloatingChatBtn && activeChatOrder && (
                <button
                  type="button"
                  onClick={() => openOrderChat(activeChatOrder)}
                  className="w-12 h-12 rounded-full bg-[#9F1239] text-white shadow-[0_8px_22px_rgba(159,18,57,0.38)] flex items-center justify-center tap-scale"
                  title="Открыть чат на весь экран"
                >
                  <MessageCircle className="w-5 h-5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleLocateMe}
              title="Моё местоположение"
              className="w-11 h-11 rounded-full bg-white/95 border border-[#E5E7EB] shadow-md flex items-center justify-center text-[#9F1239] tap-scale"
            >
              <Navigation className="w-5 h-5" />
            </button>
          </div>
          <div className="w-10 h-1 rounded-full bg-[#D1D5DB] mx-auto my-2.5 shrink-0" />

          <div className="flex-1 overflow-y-auto clean-scroll px-4 pb-4 space-y-3">
            {/* Master Tabs */}
            <div className="flex gap-1.5 overflow-x-auto clean-scroll">
              {(
                [
                  { id: 'active', label: `В работе (${masterActiveOrders.length})` },
                  { id: 'feed', label: `Лента (${masterUrgentFeed.length})` },
                  { id: 'scheduled', label: `Брони (${masterScheduledOrders.length})` },
                  { id: 'consults', label: `Чаты (${consultThreads.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMasterTab(t.id)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-bold transition ${
                    masterTab === t.id ? 'bg-[#9F1239] text-white' : 'bg-[#ECEEF2] text-[#525866]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* ACTIVE TAB (up to 3 concurrent urgent orders) */}
            {masterTab === 'active' && (
              <>
                {masterActiveOrders.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] text-center text-[13px] text-[#525866]">
                    {currentUser.online
                      ? 'Нет активных заказов. Откройте «Лента» или «Брони», чтобы принять вызов.'
                      : 'Вы сейчас не на линии. Удерживайте кнопку ниже 5 секунд, чтобы выйти на линию.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {masterActiveOrders.length > 1 && (
                      <div className="flex gap-1.5 overflow-x-auto clean-scroll">
                        {masterActiveOrders.map((o, i) => {
                          const isSel = masterSelectedOrder?.id === o.id;
                          return (
                            <button
                              key={o.id}
                              type="button"
                              onClick={() => setMasterActiveOrderId(o.id)}
                              className={`shrink-0 px-3 py-1 rounded-full text-[11.5px] font-bold ${
                                isSel ? 'bg-[#111318] text-white' : 'bg-[#ECEEF2] text-[#111318]'
                              }`}
                            >
                              {i + 1}. #RA-{o.seq}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {masterSelectedOrder && (
                      <div className="p-3.5 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#FFF1F3] text-[#9F1239] text-[11px] font-bold">
                            #RA-{masterSelectedOrder.seq} ·{' '}
                            {masterSelectedOrder.status === 'accepted'
                              ? 'Принят'
                              : masterSelectedOrder.status === 'en_route'
                              ? `В пути · ~${masterSelectedOrder.eta_min} мин`
                              : 'На месте'}
                          </span>
                          <span className="font-mono text-[14.5px] font-extrabold text-[#111318]">
                            {formatUZS(masterSelectedOrder.total_price)}
                          </span>
                        </div>

                        <div className="text-[13px] font-bold text-[#111318]">
                          {masterSelectedOrder.customer_name} · {masterSelectedOrder.car_model} ({masterSelectedOrder.car_plate})
                        </div>
                        <div className="text-[12px] text-[#525866] flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 mt-0.5 text-[#9F1239] shrink-0" />
                          <span>
                            {masterSelectedOrder.address}
                            {masterSelectedOrder.remaining_distance_km > 0 &&
                              ` · ${masterSelectedOrder.remaining_distance_km} км`}
                          </span>
                        </div>
                        {masterSelectedOrder.dest_address && (
                          <div className="text-[12px] text-[#525866]">
                            <span className="font-bold text-[#111318]">Куда:</span> {masterSelectedOrder.dest_address}
                          </div>
                        )}

                        {masterSelectedOrder.status === 'arrived' && (
                          <input
                            type="text"
                            value={workDoneDraft}
                            onChange={(e) => setWorkDoneDraft(e.target.value)}
                            placeholder="Что сделано / заменённые детали (для истории клиента)..."
                            className="w-full h-10 px-3 rounded-xl bg-white border border-[#E5E7EB] text-[12.5px]"
                          />
                        )}

                        <div className="flex gap-2">
                          {masterSelectedOrder.status === 'accepted' && (
                            <button
                              type="button"
                              disabled={busyOrderId === masterSelectedOrder.id}
                              onClick={() => handleMasterAdvanceStatus(masterSelectedOrder, 'en_route')}
                              className="flex-1 h-11 rounded-xl bg-[#9F1239] text-white font-bold text-[13.5px] tap-scale disabled:opacity-60"
                            >
                              {busyOrderId === masterSelectedOrder.id ? 'Запускаем маршрут...' : 'Я выехал к клиенту'}
                            </button>
                          )}
                          {masterSelectedOrder.status === 'en_route' && (
                            <button
                              type="button"
                              disabled={busyOrderId === masterSelectedOrder.id}
                              onClick={() => handleMasterAdvanceStatus(masterSelectedOrder, 'arrived')}
                              className="flex-1 h-11 rounded-xl bg-[#9F1239] text-white font-bold text-[13.5px] tap-scale disabled:opacity-60"
                            >
                              {busyOrderId === masterSelectedOrder.id ? 'Обновляем...' : 'Я прибыл на место'}
                            </button>
                          )}
                          {masterSelectedOrder.status === 'arrived' && (
                            <button
                              type="button"
                              disabled={busyOrderId === masterSelectedOrder.id}
                              onClick={() => handleMasterAdvanceStatus(masterSelectedOrder, 'completed')}
                              className="flex-1 h-11 rounded-xl bg-[#9F1239] text-white font-bold text-[13.5px] tap-scale disabled:opacity-60"
                            >
                              {busyOrderId === masterSelectedOrder.id
                                ? 'Завершаем...'
                                : `Завершить заказ · ${formatUZS(masterSelectedOrder.total_price)}`}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openOrderChat(masterSelectedOrder)}
                            className="w-11 h-11 rounded-xl bg-white border border-[#E5E7EB] text-[#111318] flex items-center justify-center shrink-0 tap-scale"
                          >
                            <MessageCircle className="w-5 h-5" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          {isDemoAccount ? (
                            <button
                              type="button"
                              disabled={switchingDemo}
                              onClick={() => handleSwitchDemoRole('driver')}
                              className="flex-1 py-2 rounded-xl bg-white border border-[#E5E7EB] text-[12px] font-bold text-[#9F1239] hover:border-[#9F1239] tap-scale"
                            >
                              Экран клиента (Водитель) →
                            </button>
                          ) : (
                            <span />
                          )}
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(masterSelectedOrder.id)}
                            className="px-3 py-2 rounded-xl text-[11.5px] font-bold text-[#868E9B] hover:text-[#9F1239]"
                          >
                            Снять
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* FEED TAB */}
            {masterTab === 'feed' && (
              <div className="space-y-2.5">
                {!currentUser.online ? (
                  <div className="p-4 rounded-2xl bg-[#FFF1F3] border border-[#FECDD3] text-center text-[12.5px] font-bold text-[#9F1239]">
                    Выйдите на линию (удерживайте кнопку ниже 5 сек), чтобы принимать срочные вызовы.
                  </div>
                ) : masterUrgentFeed.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[#F6F7F9] text-center text-[13px] text-[#525866]">
                    Новых срочных заказов пока нет. Они появятся здесь мгновенно.
                  </div>
                ) : (
                  masterUrgentFeed.map((o) => (
                    <div key={o.id} className="p-3.5 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[13.5px] font-extrabold text-[#111318]">
                          {o.service_title} · #RA-{o.seq}
                        </span>
                        <span className="font-mono text-[14px] font-extrabold text-[#9F1239]">
                          {formatUZS(o.total_price)}
                        </span>
                      </div>
                      <div className="text-[12px] text-[#525866]">
                        {o.car_model} ({o.gearbox_label}) · {o.address}
                      </div>
                      <button
                        type="button"
                        disabled={busyOrderId === o.id}
                        onClick={() => handleMasterAcceptOrder(o)}
                        className="w-full h-10 rounded-xl bg-[#9F1239] text-white font-bold text-[13px] tap-scale disabled:opacity-60"
                      >
                        {busyOrderId === o.id ? 'Принимаем и строим маршрут...' : 'Принять заказ'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* SCHEDULED TAB (БРОНИ) */}
            {masterTab === 'scheduled' && (
              <div className="space-y-2.5">
                {masterScheduledOrders.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[#F6F7F9] text-center text-[13px] text-[#525866]">
                    Запланированных броней пока нет.
                  </div>
                ) : (
                  masterScheduledOrders.map((o) => (
                    <div key={o.id} className="p-3.5 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#FFF1F3] text-[#9F1239] text-[11px] font-bold flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {o.scheduled_date} · {o.scheduled_time}
                        </span>
                        <span className="font-mono text-[13.5px] font-extrabold text-[#111318]">
                          {formatUZS(o.total_price)}
                        </span>
                      </div>

                      <div className="text-[13.5px] font-extrabold text-[#111318]">
                        {o.service_title} · {o.car_model}
                      </div>
                      <div className="text-[12px] text-[#525866]">{o.address}</div>

                      {o.status === 'searching' ? (
                        <button
                          type="button"
                          onClick={() => handleMasterAcceptOrder(o)}
                          className="w-full h-10 rounded-xl bg-[#9F1239] text-white font-bold text-[13px] tap-scale"
                        >
                          Подтвердить бронь (добавить в мои брони)
                        </button>
                      ) : (
                        <div className="space-y-2">
                          <div className="px-3 py-1.5 rounded-xl bg-[#111318] text-white text-[11.5px] font-semibold">
                            Напоминание: вы закреплены за этой бронью. Нажмите «Начать выполнение», когда выедете.
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleMasterAdvanceStatus(o, 'en_route')}
                              className="flex-1 h-10 rounded-xl bg-[#9F1239] text-white font-bold text-[12.5px] tap-scale"
                            >
                              Начать выполнение / Выехать
                            </button>
                            <button
                              type="button"
                              onClick={() => openOrderChat(o)}
                              className="w-10 h-10 rounded-xl bg-white border border-[#E5E7EB] flex items-center justify-center"
                            >
                              <MessageCircle className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* CONSULTATIONS TAB */}
            {masterTab === 'consults' && (
              <div className="space-y-2">
                {consultThreads.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[#F6F7F9] text-center text-[13px] text-[#525866]">
                    Активных обращений от клиентов с RoadAssist Pass пока нет.
                  </div>
                ) : (
                  consultThreads.map((th) => (
                    <div
                      key={th.channelId}
                      className="p-3 rounded-2xl bg-[#F6F7F9] border border-[#E5E7EB] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-extrabold text-[#111318] truncate">{th.clientName}</div>
                        <div className="text-[12px] text-[#525866] truncate">{th.lastText}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openConsultChat(th.clientId, th.clientName, th.channelId)}
                        className="px-3 py-2 rounded-xl bg-[#9F1239] text-white text-[12px] font-bold shrink-0 tap-scale"
                      >
                        Открыть
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* 5-SECOND HOLD-TO-TOGGLE DUTY BUTTON (ANTI-MISCLICK) */}
            <HoldDutyButton
              online={currentUser.online}
              hasActiveUrgentOrders={masterActiveOrders.length > 0}
              onToggleDuty={async (nextOnline) => {
                await handleUpdateProfile({ online: nextOnline });
                showToast(nextOnline ? 'Вы вышли на линию!' : 'Вы ушли с линии');
              }}
              onBlockedOffline={() =>
                showToast('Нельзя уйти с линии, пока у вас есть незавершённый активный заказ!')
              }
            />
          </div>
        </div>
      )}

      {/* SUBSCRIPTION PROMO MODAL */}
      {promoOpen && (
        <div className="fixed inset-0 z-[1450] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-[380px] bg-white rounded-[26px] overflow-hidden shadow-2xl">
            <div className="bg-gradient-to-br from-[#6B0F2B] to-[#9F1239] text-white p-5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FDA4AF]">
                  <Crown className="w-4 h-4" />
                  {currentUser.role === 'master' ? 'Master Pro' : 'RoadAssist Pass'}
                </span>
                <button
                  type="button"
                  onClick={() => setPromoOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <h3 className="text-[20px] font-extrabold mt-2">
                {currentUser.role === 'master' ? '59 000 сум / мес' : '29 000 сум / мес'}
              </h3>
              <p className="text-[11.5px] font-bold text-[#FDA4AF] mt-0.5">
                {currentUser.role === 'master'
                  ? '3 мес — 155 000 сум · 6 мес — 289 000 сум'
                  : '3 мес — 75 000 сум · 6 мес — 139 000 сум'}
              </p>
              <p className="text-[12.5px] text-white/85 mt-1">
                {currentUser.role === 'master'
                  ? 'Сниженная комиссия 7% вместо 12% + доступ к эксклюзивным VIP-заказам.'
                  : 'Скидка до 25% на все выезды, приоритетная подача и видеозвонки с живыми мастерами.'}
              </p>
            </div>
            <div className="p-4 space-y-2.5">
              <button
                type="button"
                onClick={async () => {
                  if (currentUser.role === 'master') {
                    await handleUpdateProfile({ pro_subscribed: !currentUser.pro_subscribed });
                    showToast(currentUser.pro_subscribed ? 'Подписка Master Pro отключена' : 'Master Pro активирован!');
                  } else {
                    await handleUpdateProfile({ has_pass: !currentUser.has_pass });
                    showToast(currentUser.has_pass ? 'RoadAssist Pass отключён' : 'RoadAssist Pass активирован!');
                  }
                  setPromoOpen(false);
                }}
                className="w-full h-11 rounded-xl bg-[#9F1239] text-white font-bold text-[14px] tap-scale"
              >
                {currentUser.role === 'master'
                  ? currentUser.pro_subscribed
                    ? 'Отключить Master Pro'
                    : 'Подключить Master Pro'
                  : currentUser.has_pass
                  ? 'Отключить RoadAssist Pass'
                  : 'Подключить RoadAssist Pass'}
              </button>
              <button
                type="button"
                onClick={() => setPromoOpen(false)}
                className="w-full h-10 rounded-xl bg-[#ECEEF2] text-[#111318] font-bold text-[13px]"
              >
                Попозже
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LEFT FULL-SCREEN EXPANDABLE DRAWER */}
      <SideDrawer
        open={drawerOpen}
        section={drawerSection}
        onSelectSection={setDrawerSection}
        onClose={() => {
          setDrawerOpen(false);
          setDrawerSection(null);
        }}
        currentUser={currentUser}
        providers={providers}
        orders={orders}
        consultThreads={consultThreads}
        notifications={notifications}
        onMarkNotificationsRead={async () => {
          await supabase
            .from('ra_notifications')
            .update({ is_read: true })
            .eq('user_id', currentUser.id)
            .eq('is_read', false);
          setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
        }}
        onUpdateProfile={handleUpdateProfile}
        onOpenPromo={() => setPromoOpen(true)}
        onOpenOrderChat={(order) => {
          setDrawerOpen(false);
          openOrderChat(order);
        }}
        onOpenConsultChat={(master) => {
          setDrawerOpen(false);
          openConsultChat(master.id, master.full_name);
        }}
        onOpenMasterConsultThread={(th) => {
          setDrawerOpen(false);
          openConsultChat(th.clientId, th.clientName, th.channelId);
        }}
        onStartCall={handleStartCall}
        onSelectServiceFromAi={(svcId) => {
          setSelectedService(svcId);
          setDriverScreen('home');
        }}
        onCancelScheduledOrder={handleCancelOrder}
        onShowOrderRouteOnMap={(order) => {
          mapCtrlRef.current?.showHistoryRoute(order);
          showToast(`Показан маршрут заказа #RA-${order.seq}`);
        }}
        onLogout={handleLogout}
        onToast={showToast}
      />

      {/* FULL-SCREEN CHAT SHEET (Photo + Edit + Delete + Audio/Video Call) */}
      {chatConfig && (
        <ChatSheet
          open={chatConfig.open}
          onClose={() => setChatConfig(null)}
          channelType={chatConfig.channelType}
          channelId={chatConfig.channelId}
          title={chatConfig.title}
          subtitle={chatConfig.subtitle}
          currentUser={currentUser}
          peerUserId={chatConfig.peerUserId}
          peerName={chatConfig.peerName}
          quickReplies={chatConfig.quickReplies}
          onStartCall={handleStartCall}
          onToast={showToast}
        />
      )}

      {/* LIVE WEBRTC AUDIO/VIDEO CALL OVERLAY */}
      <CallOverlay
        currentUser={currentUser}
        outgoingRequest={outgoingCall}
        onClearOutgoing={handleClearOutgoingCall}
        onToast={showToast}
      />
    </div>
  );
}
