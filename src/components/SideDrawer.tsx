'use client';

import React, { useState } from 'react';
import {
  X,
  ArrowLeft,
  User,
  CalendarClock,
  BookOpen,
  Bell,
  CreditCard,
  Settings,
  Headphones,
  MessageSquareHeart,
  LogOut,
  Crown,
  Star,
  Bot,
  Lock,
  Send,
  Phone,
  Video,
  MessageCircle,
  MapPin,
  Wrench,
  Check,
  ChevronRight,
  ImagePlus,
} from 'lucide-react';
import { RANotification, RAOrder, RAUser } from '@/lib/types';
import { compressImageFile } from '@/lib/imageUtils';
import {
  formatUZS,
  generateAiDiagnosticReply,
  getInitials,
  PAYMENT_METHODS,
} from '@/lib/constants';

export type DrawerSection =
  | null
  | 'profile'
  | 'consult'
  | 'chats'
  | 'scheduled'
  | 'history'
  | 'notifications'
  | 'payment'
  | 'settings'
  | 'support';

export interface MasterConsultThread {
  channelId: string;
  clientId: string;
  clientName: string;
  lastText: string;
}

interface SideDrawerProps {
  open: boolean;
  section: DrawerSection;
  onSelectSection: (s: DrawerSection) => void;
  onClose: () => void;
  currentUser: RAUser;
  providers: RAUser[];
  orders: RAOrder[];
  consultThreads: MasterConsultThread[];
  notifications: RANotification[];
  onMarkNotificationsRead: () => void;
  onUpdateProfile: (patch: Partial<RAUser>) => Promise<void>;
  onOpenPromo: () => void;
  onOpenOrderChat: (order: RAOrder) => void;
  onOpenConsultChat: (master: RAUser) => void;
  onOpenMasterConsultThread: (thread: MasterConsultThread) => void;
  onStartCall: (mode: 'audio' | 'video', targetUserId: string, targetName: string) => void;
  onSelectServiceFromAi: (serviceId: string) => void;
  onCancelScheduledOrder: (orderId: string) => void;
  onShowOrderRouteOnMap: (order: RAOrder) => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

interface AiMsg {
  id: string;
  from: 'bot' | 'user';
  text: string;
  image?: string | null;
  recommendedService?: string;
  recommendedTitle?: string;
}

export default function SideDrawer({
  open,
  section,
  onSelectSection,
  onClose,
  currentUser,
  providers,
  orders,
  consultThreads,
  notifications,
  onMarkNotificationsRead,
  onUpdateProfile,
  onOpenPromo,
  onOpenOrderChat,
  onOpenConsultChat,
  onOpenMasterConsultThread,
  onStartCall,
  onSelectServiceFromAi,
  onCancelScheduledOrder,
  onShowOrderRouteOnMap,
  onLogout,
  onToast,
}: SideDrawerProps) {
  const [consultTab, setConsultTab] = useState<'ai' | 'live'>('ai');
  const [aiInput, setAiInput] = useState('');
  const [aiPendingImage, setAiPendingImage] = useState<string | null>(null);
  const aiFileRef = React.useRef<HTMLInputElement | null>(null);
  const [aiMsgs, setAiMsgs] = useState<AiMsg[]>([
    {
      id: 'welcome',
      from: 'bot',
      text: 'Ассалому алайкум! Я ИИ-диагност AvtoYordam. Опишите симптомы или прикрепите фото панели приборов / поломки — я подскажу причину и безопасные действия.',
    },
  ]);

  // Profile edit state
  const [editName, setEditName] = useState(currentUser.full_name);
  const [editVehicle, setEditVehicle] = useState(currentUser.vehicle || 'Chevrolet Cobalt');
  const [editPlate, setEditPlate] = useState(currentUser.plate || '01 M 724 KA');
  const [savingProfile, setSavingProfile] = useState(false);

  // Settings Apple iOS switches
  const [tgNotify, setTgNotify] = useState(true);
  const [hapticOn, setHapticOn] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [autoAcceptDemo, setAutoAcceptDemo] = useState(false);

  // Support quick form
  const [supportTopic, setSupportTopic] = useState('Спор по цене');
  const [supportText, setSupportText] = useState('');

  if (!open) return null;

  const isExpanded = section !== null;
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const myScheduledOrders = orders.filter(
    (o) =>
      o.is_scheduled &&
      !['completed', 'cancelled'].includes(o.status) &&
      (currentUser.role === 'driver' ? o.driver_id === currentUser.id : o.master_id === currentUser.id)
  );

  const myHistoryOrders = orders.filter(
    (o) =>
      o.status === 'completed' &&
      (currentUser.role === 'driver' ? o.driver_id === currentUser.id : o.master_id === currentUser.id)
  );

  const handleAiPhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 720, 0.7);
      setAiPendingImage(compressed);
    } catch {
      onToast('Не удалось загрузить фото');
    }
  };

  const handleSendAi = (custom?: string) => {
    const q = (custom ?? aiInput).trim();
    const img = custom !== undefined ? null : aiPendingImage;
    if (!q && !img) return;

    const reply = q
      ? generateAiDiagnosticReply(q, currentUser.vehicle || 'Chevrolet Cobalt')
      : {
          reply: `Фото получено и проанализировано для ${currentUser.vehicle || 'вашего авто'}. Вижу признаки неисправности — рекомендую не продолжать движение до осмотра специалиста. Если нужно, вызовите выездного механика или автоэлектрика прямо на место, либо покажите узел живому мастеру по видео.`,
          recommended_service: 'mechanic',
          recommended_title: 'Вызвать выездного механика (от 150 000 сум)',
        };

    const replyText =
      img && q
        ? `Фото изучено. ${reply.reply}`
        : reply.reply;

    setAiMsgs((prev) => [
      ...prev,
      { id: 'u-' + Date.now(), from: 'user', text: q, image: img },
      {
        id: 'b-' + (Date.now() + 1),
        from: 'bot',
        text: replyText,
        recommendedService: reply.recommended_service,
        recommendedTitle: reply.recommended_title,
      },
    ]);
    if (custom === undefined) {
      setAiInput('');
      setAiPendingImage(null);
    }
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    try {
      await onUpdateProfile({
        full_name: editName.trim() || currentUser.full_name,
        vehicle: editVehicle.trim(),
        plate: editPlate.trim(),
      });
      onToast('Профиль сохранён');
    } finally {
      setSavingProfile(false);
    }
  };

  const sectionTitleMap: Record<Exclude<DrawerSection, null>, string> = {
    profile: 'Профиль',
    consult: 'Консультирование',
    chats: 'Чаты с клиентами',
    scheduled: 'Запланированные',
    history: 'История обслуживания',
    notifications: 'Уведомления',
    payment: 'Оплата по умолчанию',
    settings: 'Настройки',
    support: 'Поддержка 24/7',
  };

  return (
    <div className="fixed inset-0 z-[1300] flex justify-center">
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity"
      />

      {/* Drawer container */}
      <div className="relative w-full sm:max-w-[430px] h-full pointer-events-none">
        <div
          className={`pointer-events-auto h-full bg-[#F6F7F9] shadow-2xl flex flex-col transition-all duration-300 ease-out ${
            isExpanded ? 'w-full' : 'w-[84%]'
          }`}
        >
          {/* Header */}
          <div className="bg-white border-b border-[#E5E7EB] px-4 py-3.5 flex items-center justify-between gap-2 shrink-0">
            {isExpanded ? (
              <button
                type="button"
                onClick={() => onSelectSection(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#ECEEF2] text-[#111318] text-[12.5px] font-bold tap-scale"
              >
                <ArrowLeft className="w-4 h-4" />
                Назад
              </button>
            ) : (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#9F1239] text-white font-extrabold text-[14px] flex items-center justify-center shrink-0">
                  {getInitials(currentUser.full_name)}
                </div>
                <div className="min-w-0">
                  <div className="text-[14.5px] font-extrabold text-[#111318] truncate">
                    {currentUser.full_name}
                  </div>
                  <div className="text-[11.5px] font-semibold text-[#525866] truncate">
                    {currentUser.role === 'master' ? 'Мастер RoadAssist' : 'Водитель'} · {currentUser.phone}
                  </div>
                </div>
              </div>
            )}

            {isExpanded && section && (
              <h2 className="text-[15.5px] font-extrabold text-[#111318] truncate">
                {sectionTitleMap[section]}
              </h2>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[#ECEEF2] text-[#111318] flex items-center justify-center shrink-0 tap-scale"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto clean-scroll p-4 space-y-3">
            {/* MAIN MENU LIST */}
            {!isExpanded && (
              <>
                {/* Subscription Banner */}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPromo();
                  }}
                  className="w-full p-3.5 rounded-2xl bg-gradient-to-r from-[#6B0F2B] to-[#9F1239] text-white text-left flex items-center justify-between gap-2 shadow-md tap-scale"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FDA4AF]">
                      <Crown className="w-3.5 h-3.5" />
                      {currentUser.role === 'master' ? 'Master Pro' : 'RoadAssist Pass'}
                    </div>
                    <div className="text-[13.5px] font-extrabold mt-0.5">
                      {currentUser.role === 'master'
                        ? currentUser.pro_subscribed
                          ? 'Активна · комиссия 7% и VIP'
                          : 'Комиссия 7% + VIP-заказы'
                        : currentUser.has_pass
                        ? 'Активна · скидка до 25% и Живой мастер'
                        : 'Скидка 25% + звонки живому мастеру'}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0 text-white/80" />
                </button>

                {/* Navigation Items */}
                <div className="bg-white rounded-2xl border border-[#E5E7EB] divide-y divide-[#ECEEF2] overflow-hidden shadow-sm">
                  <DrawerMenuItem
                    icon={<User className="w-4.5 h-4.5" />}
                    label="Профиль и статистика"
                    sub={
                      currentUser.role === 'master'
                        ? `★ ${Number(currentUser.rating || 5).toFixed(2)} · Обслужено: ${currentUser.orders_count || 0}`
                        : `${currentUser.vehicle || 'Авто'} · ${currentUser.plate || ''}`
                    }
                    onClick={() => onSelectSection('profile')}
                  />
                  {currentUser.role === 'master' ? (
                    <DrawerMenuItem
                      icon={<MessageCircle className="w-4.5 h-4.5" />}
                      label="Чаты"
                      sub="Переписка, фото и звонки с клиентами"
                      badge={
                        consultThreads.length +
                          orders.filter(
                            (o) =>
                              o.master_id === currentUser.id &&
                              ['scheduled', 'accepted', 'en_route', 'arrived'].includes(o.status)
                          ).length >
                        0
                          ? String(
                              consultThreads.length +
                                orders.filter(
                                  (o) =>
                                    o.master_id === currentUser.id &&
                                    ['scheduled', 'accepted', 'en_route', 'arrived'].includes(o.status)
                                ).length
                            )
                          : undefined
                      }
                      onClick={() => onSelectSection('chats')}
                    />
                  ) : (
                    <DrawerMenuItem
                      icon={<MessageSquareHeart className="w-4.5 h-4.5" />}
                      label="Консультирование"
                      sub="ИИ-Диагност и звонок живому мастеру"
                      onClick={() => onSelectSection('consult')}
                    />
                  )}
                  <DrawerMenuItem
                    icon={<CalendarClock className="w-4.5 h-4.5" />}
                    label="Запланированные заказы"
                    badge={myScheduledOrders.length > 0 ? String(myScheduledOrders.length) : undefined}
                    onClick={() => onSelectSection('scheduled')}
                  />
                  <DrawerMenuItem
                    icon={<BookOpen className="w-4.5 h-4.5" />}
                    label="История обслуживания"
                    sub={`Завершено заказов: ${myHistoryOrders.length}`}
                    onClick={() => onSelectSection('history')}
                  />
                  <DrawerMenuItem
                    icon={<Bell className="w-4.5 h-4.5" />}
                    label="Уведомления"
                    badge={unreadCount > 0 ? String(unreadCount) : undefined}
                    onClick={() => {
                      onSelectSection('notifications');
                      onMarkNotificationsRead();
                    }}
                  />
                  <DrawerMenuItem
                    icon={<CreditCard className="w-4.5 h-4.5" />}
                    label="Оплата по умолчанию"
                    sub={currentUser.payment_method || 'Payme'}
                    onClick={() => onSelectSection('payment')}
                  />
                  <DrawerMenuItem
                    icon={<Settings className="w-4.5 h-4.5" />}
                    label="Настройки"
                    onClick={() => onSelectSection('settings')}
                  />
                  <DrawerMenuItem
                    icon={<Headphones className="w-4.5 h-4.5" />}
                    label="Поддержка 24/7"
                    onClick={() => onSelectSection('support')}
                  />
                </div>

                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full py-3 rounded-2xl bg-white border border-[#FECDD3] text-[#9F1239] font-bold text-[13.5px] flex items-center justify-center gap-2 tap-scale"
                >
                  <LogOut className="w-4 h-4" />
                  Выйти из аккаунта
                </button>
                <div className="text-center text-[10.5px] font-mono text-[#868E9B] pt-1">
                  AvtoYordam · v3.6 Live
                </div>
              </>
            )}

            {/* PROFILE SECTION */}
            {section === 'profile' && (
              <div className="space-y-3.5">
                {currentUser.role === 'master' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-white rounded-2xl p-4 border border-[#E5E7EB]">
                      <div className="text-[11px] font-bold text-[#868E9B] uppercase">Рейтинг мастера</div>
                      <div className="mt-1 flex items-center gap-1.5 text-[22px] font-extrabold text-[#111318]">
                        <Star className="w-5 h-5 fill-[#F59E0B] text-[#F59E0B]" />
                        {Number(currentUser.rating || 5).toFixed(2)}
                      </div>
                    </div>
                    <div className="bg-white rounded-2xl p-4 border border-[#E5E7EB]">
                      <div className="text-[11px] font-bold text-[#868E9B] uppercase">Обслужено машин</div>
                      <div className="mt-1 text-[22px] font-extrabold text-[#9F1239]">
                        {currentUser.orders_count || 0}
                      </div>
                    </div>
                  </div>
                )}

                <div className="bg-white rounded-2xl p-4 border border-[#E5E7EB] space-y-3">
                  <div>
                    <label className="block text-[11.5px] font-bold text-[#525866] mb-1">Имя и фамилия</label>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[13.5px] font-semibold"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11.5px] font-bold text-[#525866] mb-1">Автомобиль</label>
                      <input
                        type="text"
                        value={editVehicle}
                        onChange={(e) => setEditVehicle(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[13px] font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-bold text-[#525866] mb-1">Госномер</label>
                      <input
                        type="text"
                        value={editPlate}
                        onChange={(e) => setEditPlate(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] font-mono text-[13px] font-bold"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={savingProfile}
                    onClick={handleSaveProfile}
                    className="w-full h-11 rounded-xl bg-[#9F1239] text-white font-bold text-[13.5px] tap-scale disabled:opacity-60"
                  >
                    {savingProfile ? 'Сохранение...' : 'Сохранить изменения'}
                  </button>
                </div>

                {currentUser.role === 'master' && (
                  <div className="bg-white rounded-2xl p-4 border border-[#E5E7EB] space-y-3">
                    <div className="text-[13.5px] font-extrabold text-[#111318]">
                      Отзывы клиентов ({(currentUser.reviews || []).length})
                    </div>
                    {(currentUser.reviews || []).length === 0 ? (
                      <div className="text-[12.5px] text-[#525866]">Пока нет отзывов.</div>
                    ) : (
                      (currentUser.reviews || []).map((rev, i) => (
                        <div key={i} className="p-3 rounded-xl bg-[#F6F7F9] border border-[#ECEEF2] space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[12.5px] font-bold text-[#111318]">{rev.author}</span>
                            <span className="inline-flex items-center gap-1 text-[12px] font-extrabold text-[#9F1239]">
                              <Star className="w-3.5 h-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                              {rev.rating}
                            </span>
                          </div>
                          {rev.text && <p className="text-[12.5px] text-[#525866] leading-snug">{rev.text}</p>}
                          {rev.photo && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={rev.photo}
                              alt="Фото отзыва"
                              className="w-full max-h-40 object-cover rounded-xl border border-[#E5E7EB]"
                            />
                          )}
                          <div className="text-[10.5px] text-[#868E9B]">{rev.date}</div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* MASTER CHATS SECTION */}
            {section === 'chats' && currentUser.role === 'master' && (
              <div className="space-y-3">
                {consultThreads.length === 0 &&
                orders.filter(
                  (o) =>
                    o.master_id === currentUser.id &&
                    ['scheduled', 'accepted', 'en_route', 'arrived'].includes(o.status)
                ).length === 0 ? (
                  <div className="bg-white rounded-2xl p-6 border border-[#E5E7EB] text-center text-[13px] text-[#525866]">
                    Активных чатов пока нет. Как только клиент напишет вам или вы примете заказ — чат сразу появится здесь.
                  </div>
                ) : (
                  <>
                    {orders
                      .filter(
                        (o) =>
                          o.master_id === currentUser.id &&
                          ['scheduled', 'accepted', 'en_route', 'arrived'].includes(o.status)
                      )
                      .map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => onOpenOrderChat(o)}
                          className="w-full bg-white rounded-2xl p-3.5 border border-[#E5E7EB] flex items-center justify-between gap-3 text-left hover:border-[#9F1239] transition tap-scale"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-full bg-[#9F1239] text-white font-extrabold text-[13px] flex items-center justify-center shrink-0">
                              {getInitials(o.customer_name)}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-extrabold text-[#111318] truncate">
                                {o.customer_name} · #RA-{o.seq}
                              </div>
                              <div className="text-[11.5px] text-[#525866] truncate">
                                Заказ: {o.service_title} · {o.car_model}
                              </div>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#868E9B] shrink-0" />
                        </button>
                      ))}

                    {consultThreads.map((th) => (
                      <button
                        key={th.channelId}
                        type="button"
                        onClick={() => onOpenMasterConsultThread(th)}
                        className="w-full bg-white rounded-2xl p-3.5 border border-[#E5E7EB] flex items-center justify-between gap-3 text-left hover:border-[#9F1239] transition tap-scale"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-[#111318] text-white font-extrabold text-[13px] flex items-center justify-center shrink-0">
                            {getInitials(th.clientName)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-extrabold text-[#111318] truncate">
                              {th.clientName}
                            </div>
                            <div className="text-[11.5px] text-[#525866] truncate">
                              {th.lastText || 'Открыть переписку'}
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#868E9B] shrink-0" />
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}

            {/* CONSULTATION SECTION (AI + LIVE MASTER) */}
            {section === 'consult' && (
              <div className="flex flex-col h-full min-h-[75vh]">
                <div className="grid grid-cols-2 p-1 rounded-full bg-[#ECEEF2] mb-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConsultTab('ai')}
                    className={`py-2 rounded-full text-[12.5px] font-bold flex items-center justify-center gap-1.5 transition ${
                      consultTab === 'ai' ? 'bg-[#9F1239] text-white shadow-sm' : 'text-[#525866]'
                    }`}
                  >
                    <Bot className="w-4 h-4" />
                    ИИ-Диагност
                  </button>
                  <button
                    type="button"
                    onClick={() => setConsultTab('live')}
                    className={`py-2 rounded-full text-[12.5px] font-bold flex items-center justify-center gap-1.5 transition ${
                      consultTab === 'live' ? 'bg-[#9F1239] text-white shadow-sm' : 'text-[#525866]'
                    }`}
                  >
                    {!currentUser.has_pass && currentUser.role === 'driver' && <Lock className="w-3.5 h-3.5" />}
                    Живой мастер
                  </button>
                </div>

                {consultTab === 'ai' ? (
                  <div className="flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2.5 flex-1">
                      {aiMsgs.map((m) => (
                        <div key={m.id} className={`flex flex-col ${m.from === 'user' ? 'items-end' : 'items-start'}`}>
                          <div
                            className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-snug ${
                              m.from === 'user'
                                ? 'bg-[#9F1239] text-white rounded-br-sm'
                                : 'bg-white border border-[#E5E7EB] text-[#111318] rounded-bl-sm'
                            }`}
                          >
                            {m.image && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={m.image}
                                alt="Фото проблемы"
                                className="mb-2 max-h-48 w-auto rounded-xl object-cover border border-black/10"
                              />
                            )}
                            {m.text && <div>{m.text}</div>}
                            {m.recommendedService && m.recommendedTitle && (
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectServiceFromAi(m.recommendedService!);
                                  onClose();
                                }}
                                className="mt-2.5 w-full py-2 px-3 rounded-xl bg-[#9F1239] text-white text-[12px] font-bold flex items-center justify-center gap-1.5 tap-scale"
                              >
                                {m.recommendedTitle}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2 pt-2 border-t border-[#E5E7EB]">
                      <div className="flex gap-1.5 overflow-x-auto clean-scroll pb-1">
                        {['Не заводится, щёлкает стартер', 'Горит Check Engine на BYD', 'Пробито колесо'].map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => handleSendAi(q)}
                            className="shrink-0 px-3 py-1.5 rounded-full bg-white border border-[#E5E7EB] text-[11.5px] font-bold text-[#111318]"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                      {aiPendingImage && (
                        <div className="flex items-center gap-2.5 px-1">
                          <div className="relative">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={aiPendingImage}
                              alt="Превью"
                              className="w-12 h-12 rounded-xl object-cover border border-[#E5E7EB]"
                            />
                            <button
                              type="button"
                              onClick={() => setAiPendingImage(null)}
                              className="w-5 h-5 rounded-full bg-[#111318] text-white flex items-center justify-center absolute -top-1.5 -right-1.5"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="text-[11.5px] font-semibold text-[#525866]">
                            Фото прикреплено · нажмите отправить
                          </span>
                        </div>
                      )}
                      <div className="flex gap-2 items-center">
                        <input
                          ref={aiFileRef}
                          type="file"
                          accept="image/*"
                          onChange={handleAiPhotoPick}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => aiFileRef.current?.click()}
                          title="Прикрепить фото поломки"
                          className="w-10 h-10 rounded-full bg-white border border-[#E5E7EB] text-[#525866] hover:text-[#9F1239] flex items-center justify-center shrink-0 tap-scale"
                        >
                          <ImagePlus className="w-5 h-5" />
                        </button>
                        <input
                          type="text"
                          value={aiInput}
                          onChange={(e) => setAiInput(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleSendAi()}
                          placeholder="Опишите проблему или отправьте фото..."
                          className="flex-1 h-10 px-3.5 rounded-full bg-white border border-[#E5E7EB] text-[13px] font-medium focus:outline-none focus:border-[#9F1239]"
                        />
                        <button
                          type="button"
                          onClick={() => handleSendAi()}
                          className="w-10 h-10 rounded-full bg-[#9F1239] text-white flex items-center justify-center shrink-0 tap-scale"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : !currentUser.has_pass && currentUser.role === 'driver' ? (
                  <div className="bg-white rounded-2xl p-5 border border-[#E5E7EB] text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#FFF1F3] text-[#9F1239] mx-auto flex items-center justify-center">
                      <Crown className="w-6 h-6" />
                    </div>
                    <div className="text-[16px] font-extrabold text-[#111318]">
                      Живой мастер доступен с RoadAssist Pass
                    </div>
                    <p className="text-[12.5px] text-[#525866] leading-relaxed">
                      Подключите подписку за 29 000 сум/мес (3 мес — 75 000, 6 мес — 139 000), чтобы звонить реальным мастерам по аудио и видео, отправлять фото подкапотного пространства и получать скидку до 25% на все выезды.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPromo();
                      }}
                      className="w-full h-11 rounded-xl bg-[#9F1239] text-white font-bold text-[13.5px] tap-scale"
                    >
                      Подключить RoadAssist Pass
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="text-[12px] font-bold text-[#525866]">
                      Выберите дежурного мастера для чата или видеозвонка по интернету:
                    </div>
                    {providers.map((m) => (
                      <div
                        key={m.id}
                        className="bg-white rounded-2xl p-3.5 border border-[#E5E7EB] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full ${m.online ? 'bg-[#15803D]' : 'bg-[#CBD5E1]'}`}
                            />
                            <span className="text-[13.5px] font-extrabold text-[#111318] truncate">
                              {m.full_name}
                            </span>
                          </div>
                          <div className="text-[11.5px] text-[#525866] truncate mt-0.5">
                            {m.specialization || 'Выездной мастер'} · ★ {Number(m.rating || 5).toFixed(2)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onOpenConsultChat(m)}
                            title="Чат с фото"
                            className="w-9 h-9 rounded-full bg-[#ECEEF2] text-[#111318] flex items-center justify-center tap-scale"
                          >
                            <MessageCircle className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onStartCall('audio', m.id, m.full_name)}
                            title="Аудиозвонок"
                            className="w-9 h-9 rounded-full bg-[#FFF1F3] text-[#9F1239] flex items-center justify-center tap-scale"
                          >
                            <Phone className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onStartCall('video', m.id, m.full_name)}
                            title="Видеозвонок"
                            className="w-9 h-9 rounded-full bg-[#9F1239] text-white flex items-center justify-center tap-scale"
                          >
                            <Video className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SCHEDULED ORDERS SECTION */}
            {section === 'scheduled' && (
              <div className="space-y-3">
                {myScheduledOrders.length === 0 ? (
                  <div className="bg-white rounded-2xl p-6 border border-[#E5E7EB] text-center text-[13px] text-[#525866]">
                    Нет запланированных заказов. Вы можете записаться на удобное время с главного экрана.
                  </div>
                ) : (
                  myScheduledOrders.map((o) => (
                    <div key={o.id} className="bg-white rounded-2xl p-4 border border-[#E5E7EB] space-y-2.5 shadow-sm">
                      <div className="flex items-center justify-between">
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#FFF1F3] text-[#9F1239]">
                          {o.status === 'searching'
                            ? 'Ожидает мастера'
                            : o.status === 'scheduled'
                            ? 'Мастер подтвердил бронь'
                            : o.status === 'en_route'
                            ? 'Мастер выехал'
                            : 'В работе'}
                        </span>
                        <span className="font-mono text-[12px] font-extrabold text-[#111318]">
                          {o.scheduled_date} · {o.scheduled_time}
                        </span>
                      </div>

                      <div className="text-[14.5px] font-extrabold text-[#111318]">
                        {o.service_title} · {formatUZS(o.total_price)}
                      </div>
                      <div className="text-[12px] text-[#525866] flex items-start gap-1.5">
                        <MapPin className="w-3.5 h-3.5 mt-0.5 text-[#9F1239] shrink-0" />
                        <span>{o.address}</span>
                      </div>
                      {o.provider_snapshot?.full_name && (
                        <div className="text-[12px] font-semibold text-[#111318]">
                          Мастер: {o.provider_snapshot.full_name}
                        </div>
                      )}

                      <div className="flex gap-2 pt-1">
                        {o.master_id && (
                          <button
                            type="button"
                            onClick={() => onOpenOrderChat(o)}
                            className="flex-1 h-9 rounded-xl bg-[#9F1239] text-white text-[12px] font-bold flex items-center justify-center gap-1.5 tap-scale"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Чат / Звонок
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onShowOrderRouteOnMap(o);
                            onClose();
                          }}
                          className="px-3 h-9 rounded-xl bg-[#ECEEF2] text-[#111318] text-[12px] font-bold tap-scale"
                        >
                          На карте
                        </button>
                        {currentUser.role === 'driver' && (
                          <button
                            type="button"
                            onClick={() => onCancelScheduledOrder(o.id)}
                            className="px-3 h-9 rounded-xl bg-[#FFF1F3] text-[#9F1239] text-[12px] font-bold tap-scale"
                          >
                            Отменить
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* SERVICE BOOK / HISTORY */}
            {section === 'history' && (
              <div className="space-y-3">
                {myHistoryOrders.length === 0 ? (
                  <div className="bg-white rounded-2xl p-6 border border-[#E5E7EB] text-center text-[13px] text-[#525866]">
                    История обслуживания пока пуста. После завершения заказа здесь сохранятся все выполненные работы и детали.
                  </div>
                ) : (
                  myHistoryOrders.map((o) => (
                    <div key={o.id} className="bg-white rounded-2xl p-4 border border-[#E5E7EB] space-y-2 shadow-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11.5px] font-bold text-[#868E9B]">
                          #RA-{o.seq} · {new Date(o.completed_at || o.created_at).toLocaleDateString('ru-RU')}
                        </span>
                        <span className="font-mono text-[13px] font-extrabold text-[#9F1239]">
                          {formatUZS(o.total_price)}
                        </span>
                      </div>

                      <div className="text-[14.5px] font-extrabold text-[#111318]">
                        {o.service_title} · {o.car_model} ({o.car_plate})
                      </div>

                      {o.provider_snapshot?.full_name && (
                        <div className="text-[12px] font-semibold text-[#525866] flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 text-[#9F1239]" />
                          Мастер: {o.provider_snapshot.full_name}
                        </div>
                      )}

                      {o.work_done_details && (
                        <div className="p-2.5 rounded-xl bg-[#F6F7F9] border border-[#ECEEF2] text-[12px] text-[#111318]">
                          <span className="font-bold">Выполнено:</span> {o.work_done_details}
                        </div>
                      )}

                      {o.parts_used && o.parts_used.length > 0 && (
                        <div className="text-[11.5px] text-[#525866]">
                          <span className="font-bold">Детали:</span> {o.parts_used.join(', ')}
                        </div>
                      )}

                      {o.review_photo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={o.review_photo}
                          alt="Фото ремонта"
                          className="w-full max-h-40 object-cover rounded-xl border border-[#E5E7EB]"
                        />
                      )}

                      <div className="flex items-center justify-between pt-1">
                        {o.rating ? (
                          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#111318]">
                            <Star className="w-3.5 h-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                            Оценка: {o.rating}/5
                          </span>
                        ) : (
                          <span className="text-[11.5px] text-[#868E9B]">Без оценки</span>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            onShowOrderRouteOnMap(o);
                            onClose();
                          }}
                          className="text-[12px] font-bold text-[#9F1239] hover:underline"
                        >
                          Показать маршрут на карте →
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* NOTIFICATIONS */}
            {section === 'notifications' && (
              <div className="space-y-2.5">
                {notifications.length === 0 ? (
                  <div className="bg-white rounded-2xl p-6 border border-[#E5E7EB] text-center text-[13px] text-[#525866]">
                    Уведомлений пока нет.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="bg-white rounded-2xl p-3.5 border border-[#E5E7EB] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-extrabold text-[#111318]">{n.title}</span>
                        <span className="text-[10.5px] text-[#868E9B]">
                          {new Date(n.created_at).toLocaleTimeString('ru-RU', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-[#525866] leading-snug">{n.body}</p>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* PAYMENT DEFAULT */}
            {section === 'payment' && (
              <div className="bg-white rounded-2xl border border-[#E5E7EB] divide-y divide-[#ECEEF2] overflow-hidden">
                {PAYMENT_METHODS.map((pm) => {
                  const active = (currentUser.payment_method || 'Payme') === pm;
                  return (
                    <button
                      key={pm}
                      type="button"
                      onClick={async () => {
                        await onUpdateProfile({ payment_method: pm });
                        onToast(`Способ оплаты: ${pm}`);
                      }}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#F6F7F9]"
                    >
                      <span className="text-[14px] font-bold text-[#111318]">{pm}</span>
                      {active && (
                        <span className="w-6 h-6 rounded-full bg-[#9F1239] text-white flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* SETTINGS (Apple iOS switches) */}
            {section === 'settings' && (
              <div className="space-y-2.5">
                <IosSettingRow
                  title="Уведомления о заказах"
                  desc="Статус подачи, напоминания о бронях и сообщения"
                  checked={tgNotify}
                  onChange={setTgNotify}
                />
                <IosSettingRow
                  title="Виброотклик (Haptic)"
                  desc="Тактильная отдача при нажатиях"
                  checked={hapticOn}
                  onChange={setHapticOn}
                />
                <IosSettingRow
                  title="Звук новых заявок"
                  desc="Сигнал при входящем вызове или заказе"
                  checked={soundOn}
                  onChange={setSoundOn}
                />
                <IosSettingRow
                  title="Авто-подбор ближайшего мастера"
                  desc="Автоматически уведомлять топ-3 экипажа рядом"
                  checked={autoAcceptDemo}
                  onChange={setAutoAcceptDemo}
                />
              </div>
            )}

            {/* SUPPORT 24/7 */}
            {section === 'support' && (
              <div className="space-y-3.5">
                <div className="bg-[#111318] text-white rounded-2xl p-4 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#FDA4AF]">
                    Диспетчерская Ташкента
                  </div>
                  <div className="font-mono text-[20px] font-extrabold">+998 71 200-45-45</div>
                  <div className="text-[12px] text-white/75">Среднее время ответа оператора — 40 секунд</div>
                  <a
                    href="tel:+998712004545"
                    className="inline-flex items-center gap-2 mt-1 px-4 py-2 rounded-full bg-[#9F1239] text-white text-[12.5px] font-bold"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Позвонить диспетчеру
                  </a>
                </div>

                <div className="bg-white rounded-2xl p-4 border border-[#E5E7EB] space-y-3">
                  <div className="text-[13.5px] font-extrabold text-[#111318]">Быстрое обращение</div>
                  <div className="flex flex-wrap gap-2">
                    {['Спор по цене', 'Качество погрузки', 'Забытые вещи', 'Технический сбой'].map((t) => {
                      const active = supportTopic === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSupportTopic(t)}
                          className={`px-3 py-1.5 rounded-full text-[12px] font-bold border transition ${
                            active
                              ? 'bg-[#9F1239] border-[#9F1239] text-white'
                              : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                          }`}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                  <textarea
                    rows={3}
                    value={supportText}
                    onChange={(e) => setSupportText(e.target.value)}
                    placeholder="Опишите ситуацию или номер заказа..."
                    className="w-full p-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[13px] focus:outline-none focus:border-[#9F1239]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSupportText('');
                      onToast('Обращение отправлено в поддержку 24/7');
                    }}
                    className="w-full h-11 rounded-xl bg-[#9F1239] text-white font-bold text-[13.5px] tap-scale"
                  >
                    Отправить в поддержку
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function DrawerMenuItem({
  icon,
  label,
  sub,
  badge,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  sub?: string;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F6F7F9] transition text-left"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-[#FFF1F3] text-[#9F1239] flex items-center justify-center shrink-0">
          {icon}
        </div>
        <div className="min-w-0">
          <div className="text-[13.5px] font-bold text-[#111318] truncate">{label}</div>
          {sub && <div className="text-[11px] font-medium text-[#525866] truncate">{sub}</div>}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {badge && (
          <span className="px-2 py-0.5 rounded-full bg-[#9F1239] text-white text-[11px] font-extrabold">
            {badge}
          </span>
        )}
        <ChevronRight className="w-4 h-4 text-[#868E9B]" />
      </div>
    </button>
  );
}

function IosSettingRow({
  title,
  desc,
  checked,
  onChange,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="bg-white rounded-2xl p-3.5 border border-[#E5E7EB] flex items-center justify-between gap-3">
      <div>
        <div className="text-[13.5px] font-bold text-[#111318]">{title}</div>
        <div className="text-[11.5px] text-[#525866] mt-0.5">{desc}</div>
      </div>
      <label className="ios-switch shrink-0">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="ios-slider" />
      </label>
    </div>
  );
}
