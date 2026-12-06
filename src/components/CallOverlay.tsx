'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  RefreshCw,
  Flashlight,
  FlashlightOff,
} from 'lucide-react';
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
  type: 'offer' | 'answer' | 'ice' | 'hangup' | 'reject';
  callId: string;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  mode: 'audio' | 'video';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export default function CallOverlay({
  currentUser,
  outgoingRequest,
  onClearOutgoing,
  onToast,
}: CallOverlayProps) {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [callMode, setCallMode] = useState<'audio' | 'video'>('audio');
  const [peerId, setPeerId] = useState<string>('');
  const [peerName, setPeerName] = useState<string>('');
  const [callId, setCallId] = useState<string>('');
  const [elapsedSec, setElapsedSec] = useState(0);

  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [torchOn, setTorchOn] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const pendingOfferRef = useRef<SignalPayload | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const statusRef = useRef(status);
  statusRef.current = status;
  const callIdRef = useRef(callId);
  callIdRef.current = callId;
  const peerIdRef = useRef(peerId);
  peerIdRef.current = peerId;

  const cleanupCall = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    pendingOfferRef.current = null;
    pendingIceRef.current = [];

    setStatus('idle');
    setElapsedSec(0);
    setMicMuted(false);
    setCamOff(false);
    setTorchOn(false);
    onClearOutgoing();
  }, [onClearOutgoing]);

  const sendSignal = useCallback((payload: SignalPayload) => {
    channelRef.current?.send({
      type: 'broadcast',
      event: 'webrtc-signal',
      payload,
    });
  }, []);

  const attachStreamsToElements = useCallback(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
    }
  }, []);

  useEffect(() => {
    attachStreamsToElements();
  }, [status, callMode, attachStreamsToElements]);

  // Call duration timer
  useEffect(() => {
    if (status !== 'connected') return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  const createPeerConnection = useCallback(
    (targetUserId: string, activeCallId: string, mode: 'audio' | 'video') => {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => {
          remoteStream.addTrack(track);
        });
        attachStreamsToElements();
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal({
            type: 'ice',
            callId: activeCallId,
            fromUserId: currentUser.id,
            fromName: currentUser.full_name,
            toUserId: targetUserId,
            mode,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setStatus('connected');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          onToast('Соединение звонка прервано');
          cleanupCall();
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [attachStreamsToElements, cleanupCall, currentUser.full_name, currentUser.id, onToast, sendSignal]
  );

  // Subscribe to global Supabase Realtime Broadcast signaling channel
  useEffect(() => {
    const ch = supabase.channel('ra-webrtc-calls', {
      config: { broadcast: { self: false } },
    });

    ch.on('broadcast', { event: 'webrtc-signal' }, async ({ payload }) => {
      const sig = payload as SignalPayload;
      if (!sig || sig.toUserId !== currentUser.id) return;

      if (sig.type === 'offer') {
        if (statusRef.current !== 'idle') {
          sendSignal({
            type: 'reject',
            callId: sig.callId,
            fromUserId: currentUser.id,
            fromName: currentUser.full_name,
            toUserId: sig.fromUserId,
            mode: sig.mode,
          });
          return;
        }
        pendingOfferRef.current = sig;
        pendingIceRef.current = [];
        setCallId(sig.callId);
        setPeerId(sig.fromUserId);
        setPeerName(sig.fromName);
        setCallMode(sig.mode);
        setStatus('ringing');
      } else if (sig.type === 'answer') {
        if (sig.callId !== callIdRef.current || !pcRef.current || !sig.sdp) return;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        for (const c of pendingIceRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        setStatus('connected');
      } else if (sig.type === 'ice') {
        if (sig.callId !== callIdRef.current || !sig.candidate) return;
        if (pcRef.current && pcRef.current.remoteDescription) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate)).catch(() => {});
        } else {
          pendingIceRef.current.push(sig.candidate);
        }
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

  // Start outgoing call when requested
  useEffect(() => {
    if (!outgoingRequest || statusRef.current !== 'idle') return;

    const startOutgoing = async () => {
      try {
        const isVideo = outgoingRequest.mode === 'video';
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: isVideo ? { facingMode: 'environment' } : false,
        });
        localStreamRef.current = stream;

        setCallId(outgoingRequest.callId);
        setPeerId(outgoingRequest.targetUserId);
        setPeerName(outgoingRequest.targetName);
        setCallMode(outgoingRequest.mode);
        setFacingMode('environment');
        setStatus('calling');

        const pc = createPeerConnection(
          outgoingRequest.targetUserId,
          outgoingRequest.callId,
          outgoingRequest.mode
        );
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        sendSignal({
          type: 'offer',
          callId: outgoingRequest.callId,
          fromUserId: currentUser.id,
          fromName: currentUser.full_name,
          toUserId: outgoingRequest.targetUserId,
          mode: outgoingRequest.mode,
          sdp: offer,
        });
        attachStreamsToElements();
      } catch {
        onToast('Разрешите доступ к микрофону и камере для звонка');
        cleanupCall();
      }
    };

    startOutgoing();
  }, [
    outgoingRequest,
    attachStreamsToElements,
    cleanupCall,
    createPeerConnection,
    currentUser.full_name,
    currentUser.id,
    onToast,
    sendSignal,
  ]);

  const handleAcceptIncoming = async () => {
    const offerSig = pendingOfferRef.current;
    if (!offerSig || !offerSig.sdp) return;

    try {
      const isVideo = offerSig.mode === 'video';
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: isVideo ? { facingMode: 'environment' } : false,
      });
      localStreamRef.current = stream;

      const pc = createPeerConnection(offerSig.fromUserId, offerSig.callId, offerSig.mode);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(offerSig.sdp));
      for (const c of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingIceRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      sendSignal({
        type: 'answer',
        callId: offerSig.callId,
        fromUserId: currentUser.id,
        fromName: currentUser.full_name,
        toUserId: offerSig.fromUserId,
        mode: offerSig.mode,
        sdp: answer,
      });

      setStatus('connected');
      attachStreamsToElements();
    } catch {
      onToast('Не удалось получить доступ к камере/микрофону');
      cleanupCall();
    }
  };

  const handleRejectIncoming = () => {
    const offerSig = pendingOfferRef.current;
    if (offerSig) {
      sendSignal({
        type: 'reject',
        callId: offerSig.callId,
        fromUserId: currentUser.id,
        fromName: currentUser.full_name,
        toUserId: offerSig.fromUserId,
        mode: offerSig.mode,
      });
    }
    cleanupCall();
  };

  const handleHangup = () => {
    if (peerIdRef.current && callIdRef.current) {
      sendSignal({
        type: 'hangup',
        callId: callIdRef.current,
        fromUserId: currentUser.id,
        fromName: currentUser.full_name,
        toUserId: peerIdRef.current,
        mode: callMode,
      });
    }
    cleanupCall();
  };

  const toggleMic = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = micMuted;
    setMicMuted(!micMuted);
  };

  const toggleCamera = () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = camOff;
    setCamOff(!camOff);
  };

  const switchCamera = async () => {
    if (callMode !== 'video' || !localStreamRef.current || !pcRef.current) return;
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: nextFacing } },
        audio: false,
      });
      const newTrack = newStream.getVideoTracks()[0];
      const oldTrack = localStreamRef.current.getVideoTracks()[0];
      if (oldTrack) {
        oldTrack.stop();
        localStreamRef.current.removeTrack(oldTrack);
      }
      localStreamRef.current.addTrack(newTrack);

      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(newTrack);

      setFacingMode(nextFacing);
      setTorchOn(false);
      attachStreamsToElements();
    } catch {
      onToast('Не удалось переключить камеру на этом устройстве');
    }
  };

  const toggleFlashlight = async () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) {
      onToast('Вспышка доступна только во время видеозвонка');
      return;
    }
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      onToast('Фонарик поддерживается только на тыловой камере телефона');
    }
  };

  if (status === 'idle') return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-[1800] bg-[#111318] text-white flex flex-col justify-between">
      {/* Hidden audio element for audio calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Fullscreen Remote Video */}
      {callMode === 'video' && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover bg-[#111318]"
        />
      )}

      {/* Local PiP Video */}
      {callMode === 'video' && (
        <div className="absolute top-5 right-4 z-20 w-28 h-40 rounded-2xl overflow-hidden border-2 border-white/30 shadow-2xl bg-black">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
        </div>
      )}

      {/* Top Info Overlay */}
      <div className="relative z-10 pt-10 px-6 text-center bg-gradient-to-b from-black/75 via-black/35 to-transparent pb-12">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md text-[11px] font-bold uppercase tracking-wider mb-3">
          {callMode === 'video' ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
          {callMode === 'video' ? 'Видеозвонок · RoadAssist' : 'Аудиозвонок · RoadAssist'}
        </div>
        <h2 className="text-[24px] font-extrabold tracking-tight">{peerName || 'Собеседник'}</h2>
        <p className="text-[13.5px] font-semibold text-white/80 mt-1">
          {status === 'ringing' && 'Входящий звонок по интернету...'}
          {status === 'calling' && 'Вызов... ожидаем ответа'}
          {status === 'connected' && `${mins}:${secs}`}
        </p>
      </div>

      {/* Center Avatar for Audio Call */}
      {callMode === 'audio' && (
        <div className="relative z-10 flex flex-col items-center justify-center">
          <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[#9F1239] to-[#6B0F2B] flex items-center justify-center text-[34px] font-extrabold shadow-[0_0_0_16px_rgba(159,18,57,0.22)]">
            {(peerName || 'M').slice(0, 1).toUpperCase()}
          </div>
        </div>
      )}

      {/* Bottom Controls */}
      <div className="relative z-10 pb-10 pt-8 px-6 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
        {status === 'ringing' ? (
          <div className="flex items-center justify-center gap-12">
            <button
              type="button"
              onClick={handleRejectIncoming}
              className="flex flex-col items-center gap-2 tap-scale"
            >
              <div className="w-16 h-16 rounded-full bg-[#BE123C] flex items-center justify-center shadow-lg">
                <PhoneOff className="w-7 h-7 text-white" />
              </div>
              <span className="text-[12px] font-bold text-white/85">Отклонить</span>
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
              <span className="text-[12px] font-bold text-white/85">Принять</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-3.5 flex-wrap">
            <button
              type="button"
              onClick={toggleMic}
              title="Микрофон"
              className={`w-13 h-13 p-3.5 rounded-full flex items-center justify-center transition tap-scale ${
                micMuted ? 'bg-white text-[#111318]' : 'bg-white/15 backdrop-blur-md text-white'
              }`}
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {callMode === 'video' && (
              <>
                <button
                  type="button"
                  onClick={toggleCamera}
                  title="Камера"
                  className={`p-3.5 rounded-full flex items-center justify-center transition tap-scale ${
                    camOff ? 'bg-white text-[#111318]' : 'bg-white/15 backdrop-blur-md text-white'
                  }`}
                >
                  {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>

                <button
                  type="button"
                  onClick={switchCamera}
                  title="Сменить камеру"
                  className="p-3.5 rounded-full bg-white/15 backdrop-blur-md text-white flex items-center justify-center tap-scale"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={toggleFlashlight}
                  title="Фонарик / Вспышка"
                  className={`p-3.5 rounded-full flex items-center justify-center transition tap-scale ${
                    torchOn ? 'bg-[#F59E0B] text-[#111318]' : 'bg-white/15 backdrop-blur-md text-white'
                  }`}
                >
                  {torchOn ? <Flashlight className="w-5 h-5" /> : <FlashlightOff className="w-5 h-5" />}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleHangup}
              title="Завершить звонок"
              className="w-14 h-14 rounded-full bg-[#BE123C] text-white flex items-center justify-center shadow-lg tap-scale"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
