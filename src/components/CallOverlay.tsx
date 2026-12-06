'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff, Video, Volume2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { RAUser } from '@/lib/types';

export interface OutgoingCallRequest {
  mode: 'audio' | 'video';
  targetUserId: string;
  targetName: string;
  callId: string;
}

interface CallOverlayProps {
  currentUser: RAUser;
  outgoingRequest: OutgoingCallRequest | null;
  onClearOutgoing: () => void;
  onToast: (msg: string) => void;
}

type CallStatus = 'idle' | 'calling' | 'ringing' | 'connected';

interface SignalPayload {
  type: 'ring' | 'accept' | 'hangup' | 'reject';
  callId: string;
  roomId: string;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  mode: 'audio' | 'video';
}

function makeRoomId(callId: string): string {
  const clean = callId.replace(/[^a-zA-Z0-9]/g, '').slice(-16);
  return `ra${clean || Date.now()}`;
}

export default function CallOverlay({
  currentUser,
  outgoingRequest,
  onClearOutgoing,
  onToast,
}: CallOverlayProps) {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [callMode, setCallMode] = useState<'audio' | 'video'>('audio');
  const [peerName, setPeerName] = useState<string>('');
  const [roomId, setRoomId] = useState<string>('');
  const [elapsedSec, setElapsedSec] = useState(0);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const statusRef = useRef<CallStatus>(status);
  statusRef.current = status;
  const callIdRef = useRef<string>('');
  const roomIdRef = useRef<string>('');
  const peerIdRef = useRef<string>('');
  const callModeRef = useRef<'audio' | 'video'>(callMode);
  callModeRef.current = callMode;

  const cleanupCall = useCallback(() => {
    callIdRef.current = '';
    roomIdRef.current = '';
    peerIdRef.current = '';
    setStatus('idle');
    setRoomId('');
    setElapsedSec(0);
    onClearOutgoing();
  }, [onClearOutgoing]);

  const sendSignal = useCallback((payload: SignalPayload) => {
    channelRef.current?.send({
      type: 'broadcast',
      event: 'call-signal',
      payload,
    });
  }, []);

  // Live call timer
  useEffect(() => {
    if (status !== 'connected') return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  // Subscribe to global Supabase Realtime Broadcast signaling
  useEffect(() => {
    const ch = supabase.channel('ra-webrtc-calls', {
      config: { broadcast: { self: false } },
    });

    ch.on('broadcast', { event: 'call-signal' }, ({ payload }) => {
      const sig = payload as SignalPayload;
      if (!sig || sig.toUserId !== currentUser.id) return;

      if (sig.type === 'ring') {
        if (statusRef.current !== 'idle') {
          sendSignal({
            type: 'reject',
            callId: sig.callId,
            roomId: sig.roomId,
            fromUserId: currentUser.id,
            fromName: currentUser.full_name,
            toUserId: sig.fromUserId,
            mode: sig.mode,
          });
          return;
        }
        callIdRef.current = sig.callId;
        roomIdRef.current = sig.roomId;
        peerIdRef.current = sig.fromUserId;
        callModeRef.current = sig.mode;

        setRoomId(sig.roomId);
        setPeerName(sig.fromName);
        setCallMode(sig.mode);
        setStatus('ringing');
      } else if (sig.type === 'accept') {
        if (sig.callId !== callIdRef.current) return;
        setRoomId(sig.roomId);
        setStatus('connected');
      } else if (sig.type === 'hangup') {
        if (sig.callId === callIdRef.current) {
          onToast('Собеседник завершил звонок');
          cleanupCall();
        }
      } else if (sig.type === 'reject') {
        if (sig.callId === callIdRef.current) {
          onToast('Собеседник отклонил звонок');
          cleanupCall();
        }
      }
    }).subscribe();

    channelRef.current = ch;
    return () => {
      supabase.removeChannel(ch);
      channelRef.current = null;
    };
  }, [cleanupCall, currentUser.full_name, currentUser.id, onToast, sendSignal]);

  // Start outgoing call
  useEffect(() => {
    if (!outgoingRequest || statusRef.current !== 'idle') return;

    const newRoom = makeRoomId(outgoingRequest.callId);
    callIdRef.current = outgoingRequest.callId;
    roomIdRef.current = newRoom;
    peerIdRef.current = outgoingRequest.targetUserId;
    callModeRef.current = outgoingRequest.mode;

    setRoomId(newRoom);
    setPeerName(outgoingRequest.targetName);
    setCallMode(outgoingRequest.mode);
    setStatus('calling');

    sendSignal({
      type: 'ring',
      callId: outgoingRequest.callId,
      roomId: newRoom,
      fromUserId: currentUser.id,
      fromName: currentUser.full_name,
      toUserId: outgoingRequest.targetUserId,
      mode: outgoingRequest.mode,
    });
  }, [outgoingRequest, currentUser.full_name, currentUser.id, sendSignal]);

  const handleAcceptIncoming = () => {
    if (!callIdRef.current || !peerIdRef.current) return;
    sendSignal({
      type: 'accept',
      callId: callIdRef.current,
      roomId: roomIdRef.current,
      fromUserId: currentUser.id,
      fromName: currentUser.full_name,
      toUserId: peerIdRef.current,
      mode: callModeRef.current,
    });
    setStatus('connected');
  };

  const handleRejectIncoming = () => {
    if (callIdRef.current && peerIdRef.current) {
      sendSignal({
        type: 'reject',
        callId: callIdRef.current,
        roomId: roomIdRef.current,
        fromUserId: currentUser.id,
        fromName: currentUser.full_name,
        toUserId: peerIdRef.current,
        mode: callModeRef.current,
      });
    }
    cleanupCall();
  };

  const handleHangup = () => {
    if (callIdRef.current && peerIdRef.current) {
      sendSignal({
        type: 'hangup',
        callId: callIdRef.current,
        roomId: roomIdRef.current,
        fromUserId: currentUser.id,
        fromName: currentUser.full_name,
        toUserId: peerIdRef.current,
        mode: callModeRef.current,
      });
    }
    cleanupCall();
  };

  if (status === 'idle') return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');
  const safeLabel = encodeURIComponent(currentUser.full_name || 'User');

  // VDO.Ninja room URL with global TURN relays (works on all mobile 4G/5G NATs without login)
  const vdoUrl =
    callMode === 'video'
      ? `https://vdo.ninja/?room=${roomId}&password=ra2026&autostart&nopreview&noheader&label=${safeLabel}&quality=2&codec=vp8`
      : `https://vdo.ninja/?room=${roomId}&password=ra2026&autostart&nopreview&noheader&miconly&label=${safeLabel}`;

  return (
    <div className="fixed inset-0 z-[1800] bg-[#111318] text-white flex flex-col justify-between">
      {/* Top Bar */}
      <div className="relative z-20 px-4 py-3 bg-[#111318]/95 border-b border-white/10 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#9F1239] flex items-center justify-center shrink-0">
            {callMode === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="text-[14.5px] font-extrabold truncate">{peerName || 'Собеседник'}</div>
            <div className="text-[11.5px] font-semibold text-white/75">
              {status === 'ringing' && 'Входящий звонок по интернету...'}
              {status === 'calling' && 'Вызов... ожидаем ответа'}
              {status === 'connected' && `${callMode === 'video' ? 'Видеозвонок' : 'Аудиозвонок'} · ${mins}:${secs}`}
            </div>
          </div>
        </div>

        {status === 'connected' && (
          <button
            type="button"
            onClick={handleHangup}
            className="px-3.5 py-2 rounded-full bg-[#BE123C] text-white text-[12px] font-bold flex items-center gap-1.5 tap-scale shrink-0"
          >
            <PhoneOff className="w-4 h-4" />
            Завершить
          </button>
        )}
      </div>

      {/* Main Call Area */}
      {status === 'connected' && roomId ? (
        <div className="relative flex-1 w-full bg-black overflow-hidden">
          <iframe
            src={vdoUrl}
            title="RoadAssist Live Call"
            allow="camera *; microphone *; autoplay; fullscreen; speaker-selection; display-capture"
            className="w-full h-full border-0"
          />
          {callMode === 'audio' && (
            <div className="pointer-events-none absolute inset-x-0 top-6 flex flex-col items-center">
              <div className="px-3.5 py-1.5 rounded-full bg-[#111318]/85 border border-white/15 text-[12px] font-bold flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#FDA4AF]" />
                Аудиосвязь активна · {mins}:{secs}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-5">
          <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[#9F1239] to-[#6B0F2B] flex items-center justify-center text-[36px] font-extrabold shadow-[0_0_0_18px_rgba(159,18,57,0.22)] animate-pulse">
            {(peerName || 'M').slice(0, 1).toUpperCase()}
          </div>
          <div>
            <div className="text-[22px] font-extrabold">{peerName || 'Собеседник'}</div>
            <div className="text-[13.5px] text-white/75 mt-1">
              {status === 'ringing'
                ? callMode === 'video'
                  ? 'Входящий видеозвонок...'
                  : 'Входящий аудиозвонок...'
                : 'Идёт вызов...'}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Controls for Ringing / Calling */}
      {status !== 'connected' && (
        <div className="relative z-20 pb-10 pt-6 px-6 bg-gradient-to-t from-black/85 to-transparent">
          {status === 'ringing' ? (
            <div className="flex items-center justify-center gap-14">
              <button
                type="button"
                onClick={handleRejectIncoming}
                className="flex flex-col items-center gap-2 tap-scale"
              >
                <div className="w-16 h-16 rounded-full bg-[#BE123C] flex items-center justify-center shadow-lg">
                  <PhoneOff className="w-7 h-7 text-white" />
                </div>
                <span className="text-[12.5px] font-bold text-white/85">Отклонить</span>
              </button>

              <button
                type="button"
                onClick={handleAcceptIncoming}
                className="flex flex-col items-center gap-2 tap-scale"
              >
                <div className="w-16 h-16 rounded-full bg-[#15803D] flex items-center justify-center shadow-lg animate-pulse">
                  {callMode === 'video' ? (
                    <Video className="w-7 h-7 text-white" />
                  ) : (
                    <Phone className="w-7 h-7 text-white" />
                  )}
                </div>
                <span className="text-[12.5px] font-bold text-white/85">Принять</span>
              </button>
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={handleHangup}
                className="flex flex-col items-center gap-2 tap-scale"
              >
                <div className="w-16 h-16 rounded-full bg-[#BE123C] flex items-center justify-center shadow-lg">
                  <PhoneOff className="w-7 h-7 text-white" />
                </div>
                <span className="text-[12.5px] font-bold text-white/85">Отменить</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
