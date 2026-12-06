'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Power, ShieldAlert, Radio } from 'lucide-react';

interface HoldDutyButtonProps {
  online: boolean;
  hasActiveUrgentOrders: boolean;
  onToggleDuty: (nextOnline: boolean) => void;
  onBlockedOffline: () => void;
}

const HOLD_DURATION_MS = 5000;

export default function HoldDutyButton({
  online,
  hasActiveUrgentOrders,
  onToggleDuty,
  onBlockedOffline,
}: HoldDutyButtonProps) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0); // 0..1
  const rafRef = useRef<number | null>(null);
  const startTsRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);

  const stopHold = () => {
    setHolding(false);
    setProgress(0);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const startHold = (e: React.PointerEvent) => {
    e.preventDefault();
    if (online && hasActiveUrgentOrders) {
      onBlockedOffline();
      return;
    }

    completedRef.current = false;
    setHolding(true);
    startTsRef.current = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTsRef.current;
      const p = Math.min(1, elapsed / HOLD_DURATION_MS);
      setProgress(p);

      if (p >= 1) {
        if (!completedRef.current) {
          completedRef.current = true;
          stopHold();
          onToggleDuty(!online);
        }
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const remainingSec = Math.max(0.1, ((1 - progress) * HOLD_DURATION_MS) / 1000).toFixed(1);
  const isBlocked = online && hasActiveUrgentOrders;

  return (
    <div className="pt-2">
      <button
        type="button"
        onPointerDown={startHold}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
        onContextMenu={(e) => e.preventDefault()}
        style={{ touchAction: 'none', userSelect: 'none' }}
        className={`relative w-full h-12 rounded-2xl overflow-hidden font-bold text-[13px] transition-all border select-none ${
          isBlocked
            ? 'bg-[#FFF1F3] border-[#FECDD3] text-[#9F1239]'
            : online
            ? 'bg-[#111318] border-[#111318] text-white'
            : 'bg-[#9F1239] border-[#9F1239] text-white shadow-[0_8px_20px_rgba(159,18,57,0.28)]'
        }`}
      >
        {/* Smooth 5-second progress fill */}
        <div
          className="absolute inset-y-0 left-0 transition-none pointer-events-none"
          style={{
            width: `${progress * 100}%`,
            background: online ? '#9F1239' : '#6B0F2B',
          }}
        />

        <div className="relative z-10 flex items-center justify-center gap-2 px-3">
          {isBlocked ? (
            <>
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Завершите активный заказ, чтобы уйти с линии</span>
            </>
          ) : holding ? (
            <>
              <Power className="w-4 h-4 shrink-0 animate-pulse" />
              <span>
                {online ? 'Уход с линии' : 'Выход на линию'} · удерживайте {remainingSec}с
              </span>
            </>
          ) : online ? (
            <>
              <Power className="w-4 h-4 shrink-0 text-[#FDA4AF]" />
              <span>Удерживайте 5 сек, чтобы уйти с линии</span>
            </>
          ) : (
            <>
              <Radio className="w-4 h-4 shrink-0" />
              <span>Удерживайте 5 сек, чтобы выйти на линию</span>
            </>
          )}
        </div>
      </button>
    </div>
  );
}
