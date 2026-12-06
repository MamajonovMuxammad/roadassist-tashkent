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

type CallStatus = 'idle' | 'calling' | 'ringing' | 'connecting' | 'connected';

interface SignalPayload {
  type: 'ring' | 'ring-ack' | 'accept' | 'offer' | 'answer' | 'ice' | 'hangup' | 'reject';
  callId: string;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  mode: 'audio' | 'video';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

// Official OpenRelay TURN (UDP + TCP + 443) + Google STUN
const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:openrelay.metered.ca:80' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 8,
};

export default function CallOverlay({
  currentUser,
  outgoingRequest,
  onClearOutgoing,
  onToast,
}: CallOverlayProps) {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [callMode, setCallMode] = useState<'audio' | 'video'>('audio');
  const [peerName, setPeerName] = useState<string>('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);

  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [torchOn, setTorchOn] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const channelReadyRef = useRef<boolean>(false);
  const ringIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const statusRef = useRef<CallStatus>(status);
  statusRef.current = status;
  const callIdRef = useRef<string>('');
  const peerIdRef = useRef<string>('');
  const callModeRef = useRef<'audio' | 'video'>(callMode);
  callModeRef.current = callMode;

  const stopRingLoop = useCallback(() => {
    if (ringIntervalRef.current) {
      clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
  }, []);

  const cleanupCall = useCallback(() => {
    stopRingLoop();
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;

    remoteStreamRef.current = null;
    pendingIceRef.current = [];
    callIdRef.current = '';
    peerIdRef.current = '';

    setStatus('idle');
    setElapsedSec(0);
    setHasRemoteStream(false);
    setMicMuted(false);
    setCamOff(false);
    setTorchOn(false);
    onClearOutgoing();
  }, [onClearOutgoing, stopRingLoop]);

  const sendSignal = useCallback((payload: SignalPayload) => {
    if (!channelRef.current) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'ra-call-v4',
      payload,
    });
  }, []);

  const attachStreams = useCallback(() => {
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.play().catch(() => {});
    }

    if (remoteStreamRef.current) {
      if (callModeRef.current === 'video' && remoteVideoRef.current) {
        if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
          remoteVideoRef.current.srcObject = remoteStreamRef.current;
        }
        remoteVideoRef.current.muted = false;
        remoteVideoRef.current.play().catch(() => {});
      } else if (callModeRef.current === 'audio' && remoteAudioRef.current) {
        if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
          remoteAudioRef.current.srcObject = remoteStreamRef.current;
        }
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.play().catch(() => {});
      }
    }
  }, []);

  useEffect(() => {
    attachStreams();
  }, [status, callMode, hasRemoteStream, attachStreams]);

  useEffect(() => {
    if (status !== 'connected') return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  const getLocalMedia = useCallback(async (mode: 'audio' | 'video'): Promise<MediaStream> => {
    if (localStreamRef.current) return localStreamRef.current;
    const isVideo = mode === 'video';
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: isVideo ? { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 640 } } : false,
      });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
    localStreamRef.current = stream;
    return stream;
  }, []);

  const createPeerConnection = useCallback(
    (targetUserId: string, activeCallId: string, mode: 'audio' | 'video') => {
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
      const pc = new RTCPeerConnection(RTC_CONFIG);
      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          remoteStreamRef.current = event.streams[0];
        } else if (event.track) {
          remoteStream.addTrack(event.track);
        }
        setHasRemoteStream(true);
        attachStreams();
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

      pc.oniceconnectionstatechange = () => {
        const st = pc.iceConnectionState;
        if (st === 'connected' || st === 'completed') {
          setStatus('connected');
          attachStreams();
        } else if (st === 'disconnected') {
          pc.restartIce?.();
        } else if (st === 'failed') {
          onToast('Слабое соединение — попробуйте перезвонить');
          cleanupCall();
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setStatus('connected');
          attachStreams();
        } else if (pc.connectionState === 'failed') {
          onToast('Соединение прервано');
          cleanupCall();
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [attachStreams, cleanupCall, currentUser.full_name, currentUser.id, onToast, sendSignal]
  );

  // Global Supabase Realtime signaling channel (Ring -> Accept -> Offer -> Answer -> ICE)
  useEffect(() => {
    const ch = supabase.channel('ra-webrtc-calls', {
      config: { broadcast: { self: false } },
    });

    ch.on('broadcast', { event: 'ra-call-v4' }, async ({ payload }) => {
      const sig = payload as SignalPayload;
      if (!sig || sig.toUserId !== currentUser.id) return;

      // 1. Incoming RING (may be retried every 1.5s until we ACK!)
      if (sig.type === 'ring') {
        if (statusRef.current === 'ringing' && callIdRef.current === sig.callId) {
          // Duplicate retry of the same ring -> just ACK again
          sendSignal({
            type: 'ring-ack',
            callId: sig.callId,
            fromUserId: currentUser.id,
            fromName: currentUser.full_name,
            toUserId: sig.fromUserId,
            mode: sig.mode,
          });
          return;
        }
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

        callIdRef.current = sig.callId;
        peerIdRef.current = sig.fromUserId;
        callModeRef.current = sig.mode;
        pendingIceRef.current = [];

        setPeerName(sig.fromName);
        setCallMode(sig.mode);
        setStatus('ringing');

        sendSignal({
          type: 'ring-ack',
          callId: sig.callId,
          fromUserId: currentUser.id,
          fromName: currentUser.full_name,
          toUserId: sig.fromUserId,
          mode: sig.mode,
        });
      }

      // 2. Caller got RING-ACK -> stop spamming ring
      else if (sig.type === 'ring-ack') {
        if (sig.callId === callIdRef.current) {
          stopRingLoop();
        }
      }

      // 3. Callee pressed ACCEPT -> Caller now creates Offer and sends it cleanly!
      else if (sig.type === 'accept') {
        if (sig.callId !== callIdRef.current) return;
        stopRingLoop();
        setStatus('connecting');
        try {
          const stream = await getLocalMedia(callModeRef.current);
          const pc = createPeerConnection(sig.fromUserId, sig.callId, callModeRef.current);
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));

          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: callModeRef.current === 'video',
          });
          await pc.setLocalDescription(offer);

          sendSignal({
            type: 'offer',
            callId: sig.callId,
            fromUserId: currentUser.id,
            fromName: currentUser.full_name,
            toUserId: sig.fromUserId,
            mode: callModeRef.current,
            sdp: offer,
          });
          attachStreams();
        } catch {
          onToast('Разрешите доступ к микрофону и камере');
          cleanupCall();
        }
      }

      // 4. Callee received OFFER -> setRemoteDescription + createAnswer + flush ICE
      else if (sig.type === 'offer') {
        if (sig.callId !== callIdRef.current || !sig.sdp) return;
        try {
          const stream = await getLocalMedia(sig.mode);
          const pc = createPeerConnection(sig.fromUserId, sig.callId, sig.mode);
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));

          await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
          for (const c of pendingIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          pendingIceRef.current = [];

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          sendSignal({
            type: 'answer',
            callId: sig.callId,
            fromUserId: currentUser.id,
            fromName: currentUser.full_name,
            toUserId: sig.fromUserId,
            mode: sig.mode,
            sdp: answer,
          });
          attachStreams();
        } catch {
          onToast('Не удалось подключить камеру или микрофон');
          cleanupCall();
        }
      }

      // 5. Caller received ANSWER -> setRemoteDescription + flush ICE
      else if (sig.type === 'answer') {
        if (sig.callId !== callIdRef.current || !pcRef.current || !sig.sdp) return;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        for (const c of pendingIceRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        attachStreams();
      }

      // 6. ICE candidate
      else if (sig.type === 'ice') {
        if (sig.callId !== callIdRef.current || !sig.candidate) return;
        if (pcRef.current && pcRef.current.remoteDescription) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate)).catch(() => {});
        } else {
          pendingIceRef.current.push(sig.candidate);
        }
      }

      // 7. Hangup / Reject
      else if (sig.type === 'hangup') {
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
    }).subscribe((state) => {
      channelReadyRef.current = state === 'SUBSCRIBED';
    });

    channelRef.current = ch;
    return () => {
      stopRingLoop();
      channelReadyRef.current = false;
      supabase.removeChannel(ch);
      channelRef.current = null;
    };
  }, [
    attachStreams,
    cleanupCall,
    createPeerConnection,
    currentUser.full_name,
    currentUser.id,
    getLocalMedia,
    onToast,
    sendSignal,
    stopRingLoop,
  ]);

  // Start outgoing call: ring IMMEDIATELY with 1.5s retry + warm up local media in parallel!
  useEffect(() => {
    if (!outgoingRequest || statusRef.current !== 'idle') return;

    callIdRef.current = outgoingRequest.callId;
    peerIdRef.current = outgoingRequest.targetUserId;
    callModeRef.current = outgoingRequest.mode;
    pendingIceRef.current = [];

    setPeerName(outgoingRequest.targetName);
    setCallMode(outgoingRequest.mode);
    setFacingMode('user');
    setStatus('calling');

    const emitRing = () => {
      sendSignal({
        type: 'ring',
        callId: outgoingRequest.callId,
        fromUserId: currentUser.id,
        fromName: currentUser.full_name,
        toUserId: outgoingRequest.targetUserId,
        mode: outgoingRequest.mode,
      });
    };

    // Send immediately AND retry every 1.5s until callee ACKs or 35s timeout
    emitRing();
    let tries = 0;
    stopRingLoop();
    ringIntervalRef.current = setInterval(() => {
      tries += 1;
      if (statusRef.current !== 'calling' || tries > 22) {
        stopRingLoop();
        if (statusRef.current === 'calling' && tries > 22) {
          onToast('Собеседник не отвечает');
          cleanupCall();
        }
        return;
      }
      emitRing();
    }, 1500);

    // Pre-warm camera/mic in parallel so Offer is instant when callee accepts
    getLocalMedia(outgoingRequest.mode)
      .then(() => attachStreams())
      .catch(() => {
        onToast('Разрешите доступ к микрофону и камере');
      });
  }, [
    outgoingRequest,
    attachStreams,
    cleanupCall,
    currentUser.full_name,
    currentUser.id,
    getLocalMedia,
    onToast,
    sendSignal,
    stopRingLoop,
  ]);

  const handleAcceptIncoming = async () => {
    if (!callIdRef.current || !peerIdRef.current) return;
    setStatus('connecting');
    try {
      await getLocalMedia(callModeRef.current);
      attachStreams();
      sendSignal({
        type: 'accept',
        callId: callIdRef.current,
        fromUserId: currentUser.id,
        fromName: currentUser.full_name,
        toUserId: peerIdRef.current,
        mode: callModeRef.current,
      });
    } catch {
      onToast('Разрешите доступ к микрофону и камере');
      cleanupCall();
    }
  };

  const handleRejectIncoming = () => {
    if (callIdRef.current && peerIdRef.current) {
      sendSignal({
        type: 'reject',
        callId: callIdRef.current,
        fromUserId: currentUser.id,
        fromName: currentUser.full_name,
        toUserId: peerIdRef.current,
        mode: callModeRef.current,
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
        mode: callModeRef.current,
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
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 480 }, height: { ideal: 640 } },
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
      attachStreams();
    } catch {
      onToast('Не удалось переключить камеру');
    }
  };

  const toggleFlashlight = async () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) {
      onToast('Фонарик доступен только во время видеозвонка');
      return;
    }
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      onToast('Переключитесь на тыловую камеру, чтобы включить фонарик');
    }
  };

  if (status === 'idle') return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-[1800] bg-[#111318] text-white flex flex-col justify-between overflow-hidden">
      {callMode === 'audio' && <audio ref={remoteAudioRef} autoPlay playsInline />}

      {callMode === 'video' && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          onClick={() => remoteVideoRef.current?.play().catch(() => {})}
          className="absolute inset-0 w-full h-full object-cover bg-[#111318]"
        />
      )}

      {callMode === 'video' && (
        <div className="absolute top-5 right-4 z-20 w-24 h-36 rounded-2xl overflow-hidden border-2 border-white/30 shadow-2xl bg-black">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
        </div>
      )}

      {/* Top Info */}
      <div className="relative z-10 pt-10 px-6 text-center bg-gradient-to-b from-black/75 via-black/35 to-transparent pb-10 pointer-events-none">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md text-[11px] font-bold uppercase tracking-wider mb-3">
          {callMode === 'video' ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
          {callMode === 'video' ? 'Видеозвонок · AvtoYordam' : 'Аудиозвонок · AvtoYordam'}
        </div>
        <h2 className="text-[24px] font-extrabold tracking-tight">{peerName || 'Собеседник'}</h2>
        <p className="text-[13.5px] font-semibold text-white/80 mt-1">
          {status === 'ringing' && 'Входящий звонок...'}
          {status === 'calling' && 'Вызов... ожидаем ответа'}
          {status === 'connecting' && 'Соединение...'}
          {status === 'connected' && `${mins}:${secs}`}
        </p>
      </div>

      {/* Center Avatar for Audio */}
      {callMode === 'audio' && (
        <div className="relative z-10 flex flex-col items-center justify-center">
          <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[#9F1239] to-[#6B0F2B] flex items-center justify-center text-[36px] font-extrabold shadow-[0_0_0_16px_rgba(159,18,57,0.22)]">
            {(peerName || 'M').slice(0, 1).toUpperCase()}
          </div>
        </div>
      )}

      {/* Bottom Native Controls */}
      <div className="relative z-10 pb-10 pt-8 px-6 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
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
              className={`p-3.5 rounded-full flex items-center justify-center transition tap-scale ${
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
                  title="Фонарик"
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
