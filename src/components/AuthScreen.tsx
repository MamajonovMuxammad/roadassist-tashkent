'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  Car,
  Wrench,
  Phone,
  Lock,
  User,
  Check,
  ArrowRight,
  ArrowLeft,
  KeyRound,
  Sparkles,
  Truck,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { RAUser, UserRole } from '@/lib/types';
import {
  DEMO_DRIVER_PHONE,
  DEMO_MASTER_ID,
  DEMO_MASTER_PHONE,
  SERVICES,
} from '@/lib/constants';

interface AuthScreenProps {
  onAuthenticated: (user: RAUser) => void;
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('998')) return '+' + digits.slice(0, 12);
  if (digits.length === 9) return '+998' + digits;
  return '+' + digits.slice(0, 15);
}

export default function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'otp'>('login');
  const [role, setRole] = useState<UserRole>('driver');

  // Form fields
  const [fullName, setFullName] = useState('');
  const [tgHandle, setTgHandle] = useState<string>('');
  const [phone, setPhone] = useState('+998 ');

  React.useEffect(() => {
    const tg = (window as unknown as {
      Telegram?: {
        WebApp?: {
          ready?: () => void;
          expand?: () => void;
          setHeaderColor?: (c: string) => void;
          initDataUnsafe?: {
            user?: { first_name?: string; last_name?: string; username?: string };
          };
        };
      };
    }).Telegram?.WebApp;
    if (tg) {
      tg.ready?.();
      tg.expand?.();
      tg.setHeaderColor?.('#9F1239');
      const u = tg.initDataUnsafe?.user;
      if (u?.username) {
        setTgHandle('@' + u.username);
      }
    }
  }, []);
  const [password, setPassword] = useState('');
  const [selectedServices, setSelectedServices] = useState<string[]>(['mechanic', 'battery']);
  const [vehicle, setVehicle] = useState('Hyundai Porter / Сервис-фургон');
  const [plate, setPlate] = useState('01 A 500 RA');

  // OTP state
  const [pendingUser, setPendingUser] = useState<RAUser | null>(null);
  const [generatedOtp, setGeneratedOtp] = useState<string>('');
  const [otpInput, setOtpInput] = useState('');

  // UI feedback
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const toggleService = (id: string) => {
    setSelectedServices((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normPhone = normalizePhone(phone);
    if (normPhone.length < 10) {
      setError('Введите корректный номер телефона (+998...)');
      return;
    }
    if (!password.trim()) {
      setError('Введите пароль');
      return;
    }

    setLoading(true);
    try {
      const { data, error: dbErr } = await supabase
        .from('ra_users')
        .select('*')
        .eq('phone', normPhone)
        .eq('password_hash', password.trim())
        .maybeSingle();

      if (dbErr) throw dbErr;
      if (!data) {
        setError('Неверный номер телефона или пароль');
        setLoading(false);
        return;
      }

      if (!data.is_verified) {
        const code = String(Math.floor(100000 + Math.random() * 900000));
        await supabase.from('ra_users').update({ otp_code: code }).eq('id', data.id);
        setGeneratedOtp(code);
        setPendingUser(data as RAUser);
        setOtpInput('');
        setMode('otp');
        setLoading(false);
        return;
      }

      onAuthenticated(data as RAUser);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Ошибка входа. Проверьте соединение.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normPhone = normalizePhone(phone);
    if (fullName.trim().length < 2) {
      setError('Укажите ваше имя и фамилию');
      return;
    }
    if (normPhone.length < 10) {
      setError('Введите корректный номер телефона (+998...)');
      return;
    }
    if (password.trim().length < 4) {
      setError('Пароль должен содержать минимум 4 символа');
      return;
    }
    if (role === 'master' && selectedServices.length === 0) {
      setError('Выберите хотя бы одну услугу, которую вы оказываете');
      return;
    }

    setLoading(true);
    try {
      const { data: existing } = await supabase
        .from('ra_users')
        .select('id')
        .eq('phone', normPhone)
        .maybeSingle();

      if (existing) {
        setError('Этот номер уже зарегистрирован. Перейдите во вкладку «Вход».');
        setLoading(false);
        return;
      }

      const code = String(Math.floor(100000 + Math.random() * 900000));
      const specTitles = selectedServices
        .map((id) => SERVICES.find((s) => s.id === id)?.title)
        .filter(Boolean)
        .join(' · ');

      const payload = {
        role,
        full_name: fullName.trim(),
        phone: normPhone,
        password_hash: password.trim(),
        otp_code: code,
        is_verified: false,
        has_pass: false,
        pro_subscribed: false,
        payment_method: 'Payme',
        services: role === 'master' ? selectedServices : [],
        specialization: role === 'master' ? specTitles || 'Выездной мастер' : '',
        provider_kind: role === 'master' && selectedServices.includes('tow') ? 'tow' : 'master',
        vehicle: role === 'master' ? vehicle.trim() || 'Сервис-мобиль' : 'Chevrolet Cobalt',
        plate: role === 'master' ? plate.trim() || '01 A 500 RA' : '01 M 724 KA',
        district: 'Ташкент',
        lat: 41.2995 + (Math.random() - 0.5) * 0.04,
        lng: 69.2401 + (Math.random() - 0.5) * 0.04,
        online: false,
        rating: 5.0,
        rating_sum: 0,
        orders_count: 0,
        reviews: [],
      };

      const { data, error: insErr } = await supabase
        .from('ra_users')
        .insert(payload)
        .select('*')
        .single();

      if (insErr) throw insErr;

      setGeneratedOtp(code);
      setPendingUser(data as RAUser);
      setOtpInput('');
      setMode('otp');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Ошибка регистрации');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!pendingUser) return;
    if (otpInput.replace(/\D/g, '') !== generatedOtp) {
      setError('Неверный 6-значный код. Проверьте уведомление сверху.');
      return;
    }

    setLoading(true);
    try {
      const { data, error: updErr } = await supabase
        .from('ra_users')
        .update({ is_verified: true, otp_code: null })
        .eq('id', pendingUser.id)
        .select('*')
        .single();

      if (updErr) throw updErr;
      onAuthenticated(data as RAUser);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Не удалось подтвердить код');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDemo = async (demoRole: UserRole) => {
    setError('');
    setLoading(true);
    try {
      if (demoRole === 'master') {
        const { data: existing } = await supabase
          .from('ra_users')
          .select('*')
          .or(`id.eq.${DEMO_MASTER_ID},phone.eq.${DEMO_MASTER_PHONE}`)
          .limit(1)
          .maybeSingle();

        if (existing) {
          // Put Demo Master immediately online so incoming demo orders show up right away
          const { data: updated } = await supabase
            .from('ra_users')
            .update({ online: true })
            .eq('id', existing.id)
            .select('*')
            .single();
          onAuthenticated((updated || { ...existing, online: true }) as RAUser);
          return;
        }

        const { data: createdMaster, error: cmErr } = await supabase
          .from('ra_users')
          .insert({
            role: 'master',
            full_name: 'Сардор Рахимов',
            phone: DEMO_MASTER_PHONE,
            password_hash: 'demo1234',
            is_verified: false,
            has_pass: false,
            pro_subscribed: true,
            payment_method: 'Payme',
            services: ['tow', 'mechanic', 'electrician', 'battery', 'tire', 'fuel'],
            specialization: 'Эвакуатор · Механик · Автоэлектрик',
            provider_kind: 'tow',
            vehicle: 'Hyundai HD78 Эвакуатор',
            plate: '01 A 742 BA',
            district: 'Чиланзар, Ташкент',
            lat: 41.2995,
            lng: 69.225,
            online: true,
            rating: 4.96,
            rating_sum: 496,
            orders_count: 100,
            reviews: [],
          })
          .select('*')
          .single();

        if (cmErr) throw cmErr;
        onAuthenticated(createdMaster as RAUser);
        return;
      } else {
        const { data: existing } = await supabase
          .from('ra_users')
          .select('*')
          .eq('phone', DEMO_DRIVER_PHONE)
          .maybeSingle();

        if (existing) {
          onAuthenticated(existing as RAUser);
          return;
        }

        const { data: created, error: createErr } = await supabase
          .from('ra_users')
          .insert({
            role: 'driver',
            full_name: 'Азизбек Каримов',
            phone: DEMO_DRIVER_PHONE,
            password_hash: 'demo1234',
            is_verified: true,
            has_pass: true,
            pro_subscribed: false,
            payment_method: 'Payme',
            vehicle: 'Chevrolet Cobalt',
            plate: '01 M 724 KA',
            district: 'Ташкент',
            lat: 41.2858,
            lng: 69.2036,
            online: false,
          })
          .select('*')
          .single();

        if (createErr) throw createErr;
        onAuthenticated(created as RAUser);
        return;
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Ошибка быстрого входа');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-shell bg-[#F6F7F9] flex flex-col">
      {/* Top Crimson Hero */}
      <div className="relative bg-gradient-to-br from-[#6B0F2B] via-[#881337] to-[#9F1239] text-white px-5 pt-7 pb-8 rounded-b-[28px] shadow-[0_12px_32px_rgba(159,18,57,0.22)] shrink-0">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-[17px] font-extrabold tracking-tight leading-none">RoadAssist</div>
              <div className="text-[11px] text-white/75 font-medium mt-0.5">Ташкент · Помощь 24/7</div>
            </div>
          </div>
          <span className="text-[10.5px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-white/15 border border-white/20">
            {tgHandle ? `TG · ${tgHandle}` : 'Mini App'}
          </span>
        </div>

        <h1 className="text-[22px] font-extrabold tracking-tight leading-tight">
          {mode === 'login' && 'Добро пожаловать'}
          {mode === 'register' && 'Создать аккаунт'}
          {mode === 'otp' && 'Подтверждение номера'}
        </h1>
        <p className="text-[12.5px] text-white/80 mt-1.5 leading-relaxed">
          {mode === 'login' && 'Войдите как водитель или мастер для работы в реальном времени.'}
          {mode === 'register' && 'Выберите роль — аккаунт синхронизируется между устройствами.'}
          {mode === 'otp' && `Мы отправили 6-значный код на номер ${pendingUser?.phone || ''}.`}
        </p>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto clean-scroll px-5 py-5 space-y-4">
        {/* OTP Notification Banner */}
        {mode === 'otp' && generatedOtp && (
          <div className="bg-[#111318] text-white rounded-2xl p-4 shadow-lg border border-white/10">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#FDA4AF]">
                <KeyRound className="w-3.5 h-3.5" />
                SMS-код (демо-режим)
              </div>
              <button
                type="button"
                onClick={() => setOtpInput(generatedOtp)}
                className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#9F1239] text-white tap-scale"
              >
                Вставить код
              </button>
            </div>
            <div className="mt-2 font-mono text-[26px] font-extrabold tracking-[0.28em] text-center text-white">
              {generatedOtp}
            </div>
          </div>
        )}

        {/* Login / Register Switcher */}
        {mode !== 'otp' && (
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-[#ECEEF2]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2.5 rounded-xl text-[13px] font-bold transition-all ${
                mode === 'login'
                  ? 'bg-[#9F1239] text-white shadow-sm'
                  : 'text-[#525866] hover:text-[#111318]'
              }`}
            >
              Вход
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2.5 rounded-xl text-[13px] font-bold transition-all ${
                mode === 'register'
                  ? 'bg-[#9F1239] text-white shadow-sm'
                  : 'text-[#525866] hover:text-[#111318]'
              }`}
            >
              Регистрация
            </button>
          </div>
        )}

        {/* Error Box */}
        {error && (
          <div className="bg-[#FFF1F3] border border-[#FECDD3] text-[#9F1239] text-[12.5px] font-semibold px-3.5 py-2.5 rounded-xl">
            {error}
          </div>
        )}

        {/* LOGIN FORM */}
        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-3.5">
            <div className="bg-white rounded-2xl p-4 border border-[#E5E7EB] space-y-3 shadow-sm">
              <div>
                <label className="block text-[11.5px] font-bold text-[#525866] mb-1.5">Номер телефона</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#868E9B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+998 90 123 45 67"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[14px] font-semibold text-[#111318] focus:outline-none focus:border-[#9F1239] focus:bg-white transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11.5px] font-bold text-[#525866] mb-1.5">Пароль</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#868E9B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Введите пароль"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[14px] font-semibold text-[#111318] focus:outline-none focus:border-[#9F1239] focus:bg-white transition"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-2xl bg-[#9F1239] hover:bg-[#881337] text-white font-bold text-[14.5px] flex items-center justify-center gap-2 shadow-[0_8px_20px_rgba(159,18,57,0.28)] tap-scale disabled:opacity-60"
            >
              {loading ? 'Проверка...' : 'Войти в аккаунт'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* REGISTER FORM */}
        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            {/* Role Selector */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setRole('driver')}
                className={`p-3.5 rounded-2xl border text-left transition-all tap-scale ${
                  role === 'driver'
                    ? 'bg-[#9F1239] border-[#9F1239] text-white shadow-[0_8px_18px_rgba(159,18,57,0.24)]'
                    : 'bg-white border-[#E5E7EB] text-[#111318]'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center mb-2 ${
                    role === 'driver' ? 'bg-white/15 text-white' : 'bg-[#FFF1F3] text-[#9F1239]'
                  }`}
                >
                  <Car className="w-5 h-5" />
                </div>
                <div className="text-[13.5px] font-extrabold leading-tight">Я водитель</div>
                <div className={`text-[11px] mt-0.5 ${role === 'driver' ? 'text-white/80' : 'text-[#525866]'}`}>
                  Вызов помощи и СТО
                </div>
              </button>

              <button
                type="button"
                onClick={() => setRole('master')}
                className={`p-3.5 rounded-2xl border text-left transition-all tap-scale ${
                  role === 'master'
                    ? 'bg-[#9F1239] border-[#9F1239] text-white shadow-[0_8px_18px_rgba(159,18,57,0.24)]'
                    : 'bg-white border-[#E5E7EB] text-[#111318]'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center mb-2 ${
                    role === 'master' ? 'bg-white/15 text-white' : 'bg-[#FFF1F3] text-[#9F1239]'
                  }`}
                >
                  <Wrench className="w-5 h-5" />
                </div>
                <div className="text-[13.5px] font-extrabold leading-tight">Я мастер</div>
                <div className={`text-[11px] mt-0.5 ${role === 'master' ? 'text-white/80' : 'text-[#525866]'}`}>
                  Приём заказов и доход
                </div>
              </button>
            </div>

            {/* Common Fields */}
            <div className="bg-white rounded-2xl p-4 border border-[#E5E7EB] space-y-3 shadow-sm">
              <div>
                <label className="block text-[11.5px] font-bold text-[#525866] mb-1.5">Имя и фамилия</label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#868E9B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={role === 'master' ? 'Например: Бахтиёр Алиев' : 'Например: Азизбек Каримов'}
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[14px] font-semibold text-[#111318] focus:outline-none focus:border-[#9F1239] focus:bg-white transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11.5px] font-bold text-[#525866] mb-1.5">Номер телефона</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#868E9B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+998 90 123 45 67"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[14px] font-semibold text-[#111318] focus:outline-none focus:border-[#9F1239] focus:bg-white transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11.5px] font-bold text-[#525866] mb-1.5">Пароль</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#868E9B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Минимум 4 символа"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[14px] font-semibold text-[#111318] focus:outline-none focus:border-[#9F1239] focus:bg-white transition"
                  />
                </div>
              </div>
            </div>

            {/* Master-specific fields */}
            {role === 'master' && (
              <div className="bg-white rounded-2xl p-4 border border-[#E5E7EB] space-y-3 shadow-sm">
                <div>
                  <label className="block text-[11.5px] font-bold text-[#525866] mb-2">
                    Какие услуги вы оказываете?
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {SERVICES.map((svc) => {
                      const active = selectedServices.includes(svc.id);
                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => toggleService(svc.id)}
                          className={`px-3 py-2 rounded-xl text-[12px] font-bold flex items-center gap-1.5 border transition-all tap-scale ${
                            active
                              ? 'bg-[#9F1239] border-[#9F1239] text-white'
                              : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#111318]'
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5" />}
                          {svc.title}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-[#525866] mb-1">Автомобиль / спецтехника</label>
                    <input
                      type="text"
                      value={vehicle}
                      onChange={(e) => setVehicle(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] text-[12.5px] font-semibold text-[#111318] focus:outline-none focus:border-[#9F1239]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#525866] mb-1">Госномер</label>
                    <input
                      type="text"
                      value={plate}
                      onChange={(e) => setPlate(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] font-mono text-[12.5px] font-bold text-[#111318] focus:outline-none focus:border-[#9F1239]"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-2xl bg-[#9F1239] hover:bg-[#881337] text-white font-bold text-[14.5px] flex items-center justify-center gap-2 shadow-[0_8px_20px_rgba(159,18,57,0.28)] tap-scale disabled:opacity-60"
            >
              {loading ? 'Отправка кода...' : 'Получить 6-значный код'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* OTP FORM */}
        {mode === 'otp' && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="bg-white rounded-2xl p-5 border border-[#E5E7EB] shadow-sm space-y-3">
              <label className="block text-[12px] font-bold text-[#525866] text-center">
                Введите 6-значный код подтверждения
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full h-14 text-center font-mono text-[26px] font-extrabold tracking-[0.35em] rounded-2xl bg-[#F6F7F9] border-2 border-[#E5E7EB] text-[#111318] focus:outline-none focus:border-[#9F1239] focus:bg-white transition"
              />
            </div>

            <button
              type="submit"
              disabled={loading || otpInput.length < 6}
              className="w-full h-12 rounded-2xl bg-[#9F1239] hover:bg-[#881337] text-white font-bold text-[14.5px] flex items-center justify-center gap-2 shadow-[0_8px_20px_rgba(159,18,57,0.28)] tap-scale disabled:opacity-50"
            >
              {loading ? 'Подтверждение...' : 'Подтвердить и войти'}
              <Check className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className="w-full py-2.5 text-[13px] font-bold text-[#525866] flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              Изменить номер телефона
            </button>
          </form>
        )}

        {/* Quick 1-Tap Demo Accounts */}
        {mode !== 'otp' && (
          <div className="pt-2 border-t border-[#E5E7EB]">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#868E9B] mb-2.5">
              <Sparkles className="w-3.5 h-3.5 text-[#9F1239]" />
              Быстрый демо-вход (для теста на 2 телефонах)
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleQuickDemo('driver')}
                className="p-3 rounded-2xl bg-white border border-[#E5E7EB] hover:border-[#9F1239] text-left transition tap-scale"
              >
                <div className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-[#111318]">
                  <Car className="w-4 h-4 text-[#9F1239]" />
                  Демо-Водитель
                </div>
                <div className="text-[11px] text-[#525866] mt-0.5">Азизбек · Cobalt</div>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleQuickDemo('master')}
                className="p-3 rounded-2xl bg-white border border-[#E5E7EB] hover:border-[#9F1239] text-left transition tap-scale"
              >
                <div className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-[#111318]">
                  <Truck className="w-4 h-4 text-[#9F1239]" />
                  Демо-Мастер
                </div>
                <div className="text-[11px] text-[#525866] mt-0.5">Сардор · Эвакуатор</div>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
