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
  Volume2,
  RotateCcw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { RAUser } from '@/lib/types';

export const CALL_SIG_PREFIX = '__CALL_SIG__';

export interface OutgoingCallRequest {
  mode: 'audio' | 'video';
  targetUserId: string;
  targetName: string;
  targetPhone?: string;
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
  sigId: string;
  type: 'ring' | 'ring-ack' | 'accept' | 'offer' | 'answer' | 'ice' | 'ice-batch' | 'hangup' | 'reject';
  callId: string;
  fromUserId: string;
  fromName: string;
  fromPhone?: string;
  toUserId: string;
  mode: 'audio' | 'video';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  candidates?: RTCIceCandidateInit[];
  ts: number;
}

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.relay.metered.ca:80' },
];

function makeSigId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
  const [peerPhone, setPeerPhone] = useState<string>('');
  const [ringDelivered, setRingDelivered] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [needsAudioTap, setNeedsAudioTap] = useState(false);
  const [slowConnect, setSlowConnect] = useState(false);

  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [torchOn, setTorchOn] = useState(false);

  // Stable refs so the Realtime + DB signaling effect NEVER tears down on re-renders
  const onClearOutgoingRef = useRef(onClearOutgoing);
  onClearOutgoingRef.current = onClearOutgoing;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const userNameRef = useRef(currentUser.full_name);
  userNameRef.current = currentUser.full_name;
  const userPhoneRef = useRef(currentUser.phone);
  userPhoneRef.current = currentUser.phone;
  const userRoleRef = useRef(currentUser.role);
  userRoleRef.current = currentUser.role;
  const userIdRef = useRef(currentUser.id);
  userIdRef.current = currentUser.id;

  const iceServersRef = useRef<RTCIceServer[]>(FALLBACK_ICE_SERVERS);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const ringIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const outboundIceBatchRef = useRef<RTCIceCandidateInit[]>([]);
  const iceFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const processedSigIdsRef = useRef<Set<string>>(new Set());
  const offerCreatedForRef = useRef<string>('');
  const answerCreatedForRef = useRef<string>('');
  const lastHandledOutgoingIdRef = useRef<string>('');

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const statusRef = useRef<CallStatus>(status);
  statusRef.current = status;
  const callIdRef = useRef<string>('');
  const peerIdRef = useRef<string>('');
  const callModeRef = useRef<'audio' | 'video'>(callMode);
  callModeRef.current = callMode;
  const isCallerRef = useRef<boolean>(false);

  // Pre-fetch dynamic STUN/TURN servers from /api/turn once on mount
  useEffect(() => {
    fetch('/api/turn', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers;
        }
      })
      .catch(() => {});
  }, []);

  const stopRingLoop = useCallback(() => {
    if (ringIntervalRef.current) {
      clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
  }, []);

  const clearIceFlush = useCallback(() => {
    if (iceFlushTimerRef.current) {
      clearTimeout(iceFlushTimerRef.current);
      iceFlushTimerRef.current = null;
    }
    outboundIceBatchRef.current = [];
  }, []);

  const cleanupCall = useCallback(() => {
    stopRingLoop();
    clearIceFlush();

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
    offerCreatedForRef.current = '';
    answerCreatedForRef.current = '';
    lastHandledOutgoingIdRef.current = '';
    isCallerRef.current = false;

    setStatus('idle');
    setRingDelivered(false);
    setElapsedSec(0);
    setHasRemoteStream(false);
    setNeedsAudioTap(false);
    setSlowConnect(false);
    setMicMuted(false);
    setCamOff(false);
    setTorchOn(false);
    setPeerPhone('');
    onClearOutgoingRef.current();
  }, [clearIceFlush, stopRingLoop]);

  // Dual-transport sender: instant Broadcast + durable Postgres ra_notifications fallback
  const sendSignal = useCallback(
    (
      partial: Omit<SignalPayload, 'sigId' | 'ts' | 'fromUserId' | 'fromName' | 'fromPhone'>,
      persistToDb = true
    ) => {
      const payload: SignalPayload = {
        ...partial,
        sigId: makeSigId(),
        fromUserId: userIdRef.current,
        fromName: userNameRef.current,
        fromPhone: userPhoneRef.current,
        ts: Date.now(),
      };

      // 1. Instant WebSocket Broadcast (< 50ms)
      channelRef.current?.send({
        type: 'broadcast',
        event: 'ra-call-v6',
        payload,
      });

      // 2. Durable Postgres delivery (survives mobile WebView sleep / 4G reconnect!)
      if (persistToDb && partial.toUserId) {
        const targetRole = userRoleRef.current === 'driver' ? 'master' : 'driver';
        void supabase
          .from('ra_notifications')
          .insert({
            user_id: partial.toUserId,
            role: targetRole,
            title: `${CALL_SIG_PREFIX}:${payload.type}`,
            body: JSON.stringify(payload),
            order_id: null,
            is_read: true,
          })
          .then(() => {});
      }
    },
    []
  );

  const attachStreams = useCallback(() => {
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.play().catch(() => {});
    }

    const rStream = remoteStreamRef.current;
    if (rStream && rStream.getTracks().length > 0) {
      if (callModeRef.current === 'video' && remoteVideoRef.current) {
        if (remoteVideoRef.current.srcObject !== rStream) {
          remoteVideoRef.current.srcObject = rStream;
        }
        remoteVideoRef.current.muted = false;
        remoteVideoRef.current
          .play()
          .then(() => setNeedsAudioTap(false))
          .catch(() => setNeedsAudioTap(true));
      } else if (callModeRef.current === 'audio' && remoteAudioRef.current) {
        if (remoteAudioRef.current.srcObject !== rStream) {
          remoteAudioRef.current.srcObject = rStream;
        }
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current
          .play()
          .then(() => setNeedsAudioTap(false))
          .catch(() => setNeedsAudioTap(true));
      }
    }
  }, []);

  useEffect(() => {
    attachStreams();
  }, [status, callMode, hasRemoteStream, attachStreams]);

  // Call timer
  useEffect(() => {
    if (status !== 'connected') return;
    setSlowConnect(false);
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  // Detect slow connection (e.g. symmetric 4G CGNAT blocking P2P without TURN)
  useEffect(() => {
    if (status !== 'connecting') {
      setSlowConnect(false);
      return;
    }
    const timer = setTimeout(() => {
      if (statusRef.current === 'connecting') {
        setSlowConnect(true);
      }
    }, 10000);
    return () => clearTimeout(timer);
  }, [status]);

  const getLocalMedia = useCallback(async (mode: 'audio' | 'video'): Promise<MediaStream> => {
    if (localStreamRef.current) return localStreamRef.current;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Камера и микрофон недоступны в этом браузере (нужен HTTPS)');
    }
    const isVideo = mode === 'video';
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: isVideo
          ? { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 640 }, frameRate: { ideal: 24 } }
          : false,
      });
    } catch {
      // Fallback to audio-only if camera permission denied or camera busy
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
    localStreamRef.current = stream;
    return stream;
  }, []);

  const flushOutboundIceToDb = useCallback(
    (targetUserId: string, activeCallId: string, mode: 'audio' | 'video') => {
      if (outboundIceBatchRef.current.length === 0) return;
      const batch = outboundIceBatchRef.current.splice(0, 40);
      sendSignal(
        {
          type: 'ice-batch',
          callId: activeCallId,
          toUserId: targetUserId,
          mode,
          candidates: batch,
        },
        true
      );
    },
    [sendSignal]
  );

  const createPeerConnection = useCallback(
    (targetUserId: string, activeCallId: string, mode: 'audio' | 'video') => {
      if (pcRef.current) {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }
      clearIceFlush();

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 8,
      });
      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      // Accumulate BOTH audio and video tracks safely in one MediaStream
      pc.ontrack = (event) => {
        const track = event.track;
        if (track && !remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
          track.onunmute = () => {
            setHasRemoteStream(true);
            setStatus('connected');
            attachStreams();
          };
        }
        setHasRemoteStream(true);
        attachStreams();
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          const json = event.candidate.toJSON();
          // Fast trickle via Broadcast
          sendSignal(
            {
              type: 'ice',
              callId: activeCallId,
              toUserId: targetUserId,
              mode,
              candidate: json,
            },
            false
          );
          // Batch into durable DB row every 700ms so zero ICE candidates drop on mobile 4G
          outboundIceBatchRef.current.push(json);
          if (!iceFlushTimerRef.current) {
            iceFlushTimerRef.current = setTimeout(() => {
              iceFlushTimerRef.current = null;
              flushOutboundIceToDb(targetUserId, activeCallId, mode);
            }, 700);
          }
        } else {
          // ICE gathering finished -> flush any remaining candidates immediately
          if (iceFlushTimerRef.current) {
            clearTimeout(iceFlushTimerRef.current);
            iceFlushTimerRef.current = null;
          }
          flushOutboundIceToDb(targetUserId, activeCallId, mode);
        }
      };

      pc.oniceconnectionstatechange = () => {
        const st = pc.iceConnectionState;
        if (st === 'connected' || st === 'completed') {
          setStatus('connected');
          setSlowConnect(false);
          attachStreams();
        } else if (st === 'disconnected') {
          pc.restartIce?.();
        } else if (st === 'failed') {
          setSlowConnect(true);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setStatus('connected');
          setSlowConnect(false);
          attachStreams();
        } else if (pc.connectionState === 'failed') {
          setSlowConnect(true);
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [attachStreams, clearIceFlush, flushOutboundIceToDb, sendSignal]
  );

  // Unified incoming signal handler (deduplicates Broadcast + Postgres Realtime + Poll)
  const handleSignal = useCallback(
    async (sig: SignalPayload) => {
      const myId = userIdRef.current;
      if (!sig || sig.toUserId !== myId) return;
      if (sig.sigId && processedSigIdsRef.current.has(sig.sigId)) return;
      if (sig.sigId) {
        processedSigIdsRef.current.add(sig.sigId);
        if (processedSigIdsRef.current.size > 400) {
          const arr = Array.from(processedSigIdsRef.current).slice(-200);
          processedSigIdsRef.current = new Set(arr);
        }
      }
      // Ignore stale signals older than 40 seconds
      if (sig.ts && Date.now() - sig.ts > 40000) return;

      // 1. Incoming RING
      if (sig.type === 'ring') {
        if (callIdRef.current === sig.callId && statusRef.current !== 'idle') {
          if (statusRef.current === 'ringing') {
            sendSignal({ type: 'ring-ack', callId: sig.callId, toUserId: sig.fromUserId, mode: sig.mode }, false);
          }
          return;
        }
        if (statusRef.current !== 'idle') {
          sendSignal({ type: 'reject', callId: sig.callId, toUserId: sig.fromUserId, mode: sig.mode }, true);
          return;
        }

        isCallerRef.current = false;
        callIdRef.current = sig.callId;
        peerIdRef.current = sig.fromUserId;
        callModeRef.current = sig.mode;
        pendingIceRef.current = [];
        offerCreatedForRef.current = '';
        answerCreatedForRef.current = '';

        setPeerName(sig.fromName);
        if (sig.fromPhone) setPeerPhone(sig.fromPhone);
        setCallMode(sig.mode);
        setStatus('ringing');

        sendSignal({ type: 'ring-ack', callId: sig.callId, toUserId: sig.fromUserId, mode: sig.mode }, true);
        return;
      }

      // 2. Caller received RING-ACK
      if (sig.type === 'ring-ack') {
        if (sig.callId === callIdRef.current) {
          setRingDelivered(true);
          stopRingLoop();
        }
        return;
      }

      // 3. Callee pressed ACCEPT -> Caller sends Offer ONCE (or on reconnect)
      if (sig.type === 'accept') {
        if (sig.callId !== callIdRef.current) return;
        if (offerCreatedForRef.current === sig.callId) return;
        offerCreatedForRef.current = sig.callId;
        stopRingLoop();
        setStatus('connecting');
        if (sig.fromPhone) setPeerPhone(sig.fromPhone);

        try {
          const stream = await getLocalMedia(callModeRef.current);
          const pc = createPeerConnection(sig.fromUserId, sig.callId, callModeRef.current);
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));

          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: callModeRef.current === 'video',
          });
          await pc.setLocalDescription(offer);

          sendSignal(
            {
              type: 'offer',
              callId: sig.callId,
              toUserId: sig.fromUserId,
              mode: callModeRef.current,
              sdp: offer,
            },
            true
          );
          attachStreams();
        } catch {
          onToastRef.current('Разрешите доступ к микрофону и камере');
          cleanupCall();
        }
        return;
      }

      // 4. Callee received OFFER (supports ICE restart re-offer!)
      if (sig.type === 'offer') {
        if (sig.callId !== callIdRef.current || !sig.sdp) return;
        const isRestart = answerCreatedForRef.current === sig.callId && Boolean(pcRef.current);
        try {
          const stream = await getLocalMedia(sig.mode);
          const pc = isRestart && pcRef.current
            ? pcRef.current
            : createPeerConnection(sig.fromUserId, sig.callId, sig.mode);

          if (!isRestart) {
            stream.getTracks().forEach((track) => pc.addTrack(track, stream));
            answerCreatedForRef.current = sig.callId;
          }

          await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
          for (const c of pendingIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          pendingIceRef.current = [];

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          sendSignal(
            {
              type: 'answer',
              callId: sig.callId,
              toUserId: sig.fromUserId,
              mode: sig.mode,
              sdp: answer,
            },
            true
          );
          attachStreams();
        } catch {
          onToastRef.current('Не удалось подключить микрофон или камеру');
          cleanupCall();
        }
        return;
      }

      // 5. Caller received ANSWER
      if (sig.type === 'answer') {
        if (sig.callId !== callIdRef.current || !pcRef.current || !sig.sdp) return;
        if (pcRef.current.signalingState !== 'have-local-offer') return;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        for (const c of pendingIceRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        attachStreams();
        return;
      }

      // 6. Single ICE candidate (Broadcast)
      if (sig.type === 'ice') {
        if (sig.callId !== callIdRef.current || !sig.candidate) return;
        if (pcRef.current && pcRef.current.remoteDescription) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate)).catch(() => {});
        } else {
          pendingIceRef.current.push(sig.candidate);
        }
        return;
      }

      // 7. Batched ICE candidates (DB fallback)
      if (sig.type === 'ice-batch') {
        if (sig.callId !== callIdRef.current || !Array.isArray(sig.candidates)) return;
        for (const cand of sig.candidates) {
          if (pcRef.current && pcRef.current.remoteDescription) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            pendingIceRef.current.push(cand);
          }
        }
        return;
      }

      // 8. Hangup / Reject
      if (sig.type === 'hangup') {
        if (sig.callId === callIdRef.current) {
          onToastRef.current('Собеседник завершил звонок');
          cleanupCall();
        }
        return;
      }
      if (sig.type === 'reject') {
        if (sig.callId === callIdRef.current) {
          onToastRef.current('Собеседник отклонил звонок');
          cleanupCall();
        }
      }
    },
    [attachStreams, cleanupCall, createPeerConnection, getLocalMedia, sendSignal, stopRingLoop]
  );

  const handleSignalRef = useRef(handleSignal);
  handleSignalRef.current = handleSignal;

  // PERMANENT Dual-Channel Subscription (Broadcast + Postgres Realtime + Safety Poll)
  // Depends ONLY on [currentUser.id] so it NEVER tears down on UI re-renders!
  useEffect(() => {
    const myId = currentUser.id;
    let active = true;

    const consumeDbRow = (row: { id?: string; title?: string; body?: string }) => {
      if (!row?.title?.startsWith(CALL_SIG_PREFIX) || !row.body) return;
      try {
        const parsed = JSON.parse(row.body) as SignalPayload;
        void handleSignalRef.current(parsed);
      } catch {
        // ignore malformed
      }
      if (row.id) {
        void supabase.from('ra_notifications').delete().eq('id', row.id).then(() => {});
      }
    };

    const pollDbSignals = async () => {
      if (!active) return;
      const cutoff = new Date(Date.now() - 40000).toISOString();
      const { data } = await supabase
        .from('ra_notifications')
        .select('id,title,body,created_at')
        .eq('user_id', myId)
        .like('title', `${CALL_SIG_PREFIX}%`)
        .gte('created_at', cutoff)
        .order('created_at', { ascending: true })
        .limit(20);
      if (active && data && data.length > 0) {
        for (const r of data) consumeDbRow(r);
      }
    };

    const ch = supabase
      .channel('ra-webrtc-calls', {
        config: { broadcast: { self: false } },
      })
      .on('broadcast', { event: 'ra-call-v6' }, ({ payload }) => {
        void handleSignalRef.current(payload as SignalPayload);
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'ra_notifications',
          filter: `user_id=eq.${myId}`,
        },
        (payload) => {
          consumeDbRow(payload.new as { id?: string; title?: string; body?: string });
        }
      )
      .subscribe();

    channelRef.current = ch;

    // Initial check + lightweight 2.2s fallback poll so calls NEVER get missed even if WS paused
    void pollDbSignals();
    const pollTimer = setInterval(() => {
      void pollDbSignals();
    }, 2200);

    return () => {
      active = false;
      clearInterval(pollTimer);
      stopRingLoop();
      supabase.removeChannel(ch);
      channelRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.id]);

  // Trigger Outgoing Call cleanly (only once per callId)
  useEffect(() => {
    if (!outgoingRequest) return;
    if (lastHandledOutgoingIdRef.current === outgoingRequest.callId) return;
    if (statusRef.current !== 'idle') return;

    lastHandledOutgoingIdRef.current = outgoingRequest.callId;
    isCallerRef.current = true;
    callIdRef.current = outgoingRequest.callId;
    peerIdRef.current = outgoingRequest.targetUserId;
    callModeRef.current = outgoingRequest.mode;
    pendingIceRef.current = [];
    offerCreatedForRef.current = '';
    answerCreatedForRef.current = '';

    setPeerName(outgoingRequest.targetName);
    setPeerPhone(outgoingRequest.targetPhone || '');
    setCallMode(outgoingRequest.mode);
    setFacingMode('user');
    setRingDelivered(false);
    setSlowConnect(false);
    setStatus('calling');

    // First ring goes over BOTH Broadcast + Postgres DB (100% guaranteed delivery!)
    sendSignal(
      {
        type: 'ring',
        callId: outgoingRequest.callId,
        toUserId: outgoingRequest.targetUserId,
        mode: outgoingRequest.mode,
      },
      true
    );

    // Subsequent quick retries use Broadcast (zero DB spam), every 5th retry re-persists to DB
    let tries = 0;
    stopRingLoop();
    ringIntervalRef.current = setInterval(() => {
      tries += 1;
      if (statusRef.current !== 'calling' || tries > 22) {
        stopRingLoop();
        if (statusRef.current === 'calling' && tries > 22) {
          sendSignal(
            {
              type: 'hangup',
              callId: outgoingRequest.callId,
              toUserId: outgoingRequest.targetUserId,
              mode: outgoingRequest.mode,
            },
            true
          );
          onToastRef.current('Собеседник не отвечает');
          cleanupCall();
        }
        return;
      }
      sendSignal(
        {
          type: 'ring',
          callId: outgoingRequest.callId,
          toUserId: outgoingRequest.targetUserId,
          mode: outgoingRequest.mode,
        },
        tries % 6 === 0
      );
    }, 1500);

    // Pre-warm camera/mic in parallel
    getLocalMedia(outgoingRequest.mode)
      .then(() => attachStreams())
      .catch(() => {
        onToastRef.current('Разрешите доступ к микрофону и камере');
      });
  }, [outgoingRequest, attachStreams, cleanupCall, getLocalMedia, sendSignal, stopRingLoop]);

  const handleAcceptIncoming = async () => {
    if (!callIdRef.current || !peerIdRef.current) return;
    setStatus('connecting');
    // Unlock audio element directly inside user tap gesture
    remoteVideoRef.current?.play().catch(() => {});
    remoteAudioRef.current?.play().catch(() => {});
    try {
      await getLocalMedia(callModeRef.current);
      attachStreams();
      sendSignal(
        {
          type: 'accept',
          callId: callIdRef.current,
          toUserId: peerIdRef.current,
          mode: callModeRef.current,
        },
        true
      );
    } catch {
      onToastRef.current('Разрешите доступ к микрофону и камере');
      cleanupCall();
    }
  };

  const handleRetryIce = async () => {
    if (!pcRef.current || !peerIdRef.current || !callIdRef.current) return;
    setSlowConnect(false);
    try {
      if (isCallerRef.current) {
        const offer = await pcRef.current.createOffer({ iceRestart: true });
        await pcRef.current.setLocalDescription(offer);
        sendSignal(
          {
            type: 'offer',
            callId: callIdRef.current,
            toUserId: peerIdRef.current,
            mode: callModeRef.current,
            sdp: offer,
          },
          true
        );
      } else {
        pcRef.current.restartIce?.();
        sendSignal(
          {
            type: 'accept',
            callId: callIdRef.current,
            toUserId: peerIdRef.current,
            mode: callModeRef.current,
          },
          true
        );
      }
      onToastRef.current('Переподключаем аудио и видео...');
    } catch {
      onToastRef.current('Не удалось переподключить');
    }
  };

  const handleRejectIncoming = () => {
    if (callIdRef.current && peerIdRef.current) {
      sendSignal(
        {
          type: 'reject',
          callId: callIdRef.current,
          toUserId: peerIdRef.current,
          mode: callModeRef.current,
        },
        true
      );
    }
    cleanupCall();
  };

  const handleHangup = () => {
    if (peerIdRef.current && callIdRef.current) {
      sendSignal(
        {
          type: 'hangup',
          callId: callIdRef.current,
          toUserId: peerIdRef.current,
          mode: callModeRef.current,
        },
        true
      );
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
      onToastRef.current('Не удалось переключить камеру');
    }
  };

  const toggleFlashlight = async () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) {
      onToastRef.current('Фонарик доступен только во время видеозвонка');
      return;
    }
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      onToastRef.current('Переключитесь на тыловую камеру, чтобы включить фонарик');
    }
  };

  if (status === 'idle') return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-[1800] bg-[#111318] text-white flex flex-col justify-between overflow-hidden">
      {/* Keep audio element mounted for audio-only calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Full-screen remote video */}
      {callMode === 'video' && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          onClick={() => attachStreams()}
          className="absolute inset-0 w-full h-full object-cover bg-[#111318]"
        />
      )}

      {/* Local PiP video */}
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
          {status === 'calling' && (ringDelivered ? 'Гудки · ожидаем ответа...' : 'Дозваниваемся...')}
          {status === 'connecting' && 'Соединение аудио и видео...'}
          {status === 'connected' && `${mins}:${secs}`}
        </p>
      </div>

      {/* Center Avatar for Audio + Helpful Inline Actions */}
      <div className="relative z-10 flex flex-col items-center justify-center gap-4 px-6">
        {callMode === 'audio' && (
          <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[#9F1239] to-[#6B0F2B] flex items-center justify-center text-[36px] font-extrabold shadow-[0_0_0_16px_rgba(159,18,57,0.22)]">
            {(peerName || 'M').slice(0, 1).toUpperCase()}
          </div>
        )}

        {needsAudioTap && (
          <button
            type="button"
            onClick={() => attachStreams()}
            className="px-4 py-2 rounded-full bg-[#9F1239] text-white text-[12.5px] font-bold flex items-center gap-2 shadow-lg tap-scale"
          >
            <Volume2 className="w-4 h-4" />
            Нажмите, чтобы включить звук
          </button>
        )}

        {slowConnect && status === 'connecting' && (
          <div className="w-full max-w-[310px] rounded-2xl bg-black/75 backdrop-blur-md border border-white/15 p-3.5 text-center space-y-2.5">
            <div className="text-[12px] font-semibold text-white/90 leading-snug">
              Мобильная сеть долго соединяет P2P-канал. Попробуйте переподключить (или включите Wi-Fi).
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleRetryIce}
                className="px-3.5 py-2 rounded-xl bg-white text-[#111318] text-[12px] font-bold inline-flex items-center gap-1.5 tap-scale"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Повторить
              </button>
              {peerPhone && (
                <a
                  href={`tel:${peerPhone}`}
                  className="px-3.5 py-2 rounded-xl bg-[#9F1239] text-white text-[12px] font-bold inline-flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5" />
                  По номеру
                </a>
              )}
            </div>
          </div>
        )}
      </div>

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
