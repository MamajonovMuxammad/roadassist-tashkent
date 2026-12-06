'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Send,
  ImagePlus,
  Phone,
  Video,
  Pencil,
  Trash2,
  Check,
  Loader2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { RAMessage, RAUser } from '@/lib/types';
import { compressImageFile } from '@/lib/imageUtils';

interface ChatSheetProps {
  open: boolean;
  onClose: () => void;
  channelType: 'order' | 'consultation';
  channelId: string;
  title: string;
  subtitle: string;
  currentUser: RAUser;
  peerUserId: string | null;
  peerName: string;
  quickReplies?: string[];
  onStartCall: (mode: 'audio' | 'video', targetUserId: string, targetName: string) => void;
  onToast: (msg: string) => void;
}

export default function ChatSheet({
  open,
  onClose,
  channelType,
  channelId,
  title,
  subtitle,
  currentUser,
  peerUserId,
  peerName,
  quickReplies = [],
  onStartCall,
  onToast,
}: ChatSheetProps) {
  const [messages, setMessages] = useState<RAMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const upsertMessage = React.useCallback((incoming: RAMessage) => {
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === incoming.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = incoming;
        return next;
      }
      return [...prev, incoming];
    });
  }, []);

  // Fetch + Realtime (Postgres Changes + Instant Broadcast) for ra_messages
  useEffect(() => {
    if (!open || !channelId) return;
    let active = true;

    const loadMessages = async () => {
      setLoading(true);
      const { data } = await supabase
        .from('ra_messages')
        .select('*')
        .eq('channel_type', channelType)
        .eq('channel_id', channelId)
        .order('created_at', { ascending: true });
      if (active && data) {
        setMessages(data as RAMessage[]);
      }
      if (active) setLoading(false);
    };

    const fetchSingleById = async (msgId: string) => {
      const { data } = await supabase.from('ra_messages').select('*').eq('id', msgId).maybeSingle();
      if (active && data) upsertMessage(data as RAMessage);
    };

    loadMessages();

    const sub = supabase
      .channel(`chat:${channelType}:${channelId}`, {
        config: { broadcast: { self: false } },
      })
      .on('broadcast', { event: 'msg-sync' }, ({ payload }) => {
        const p = payload as { msg?: RAMessage; fetchId?: string };
        if (p?.msg) {
          upsertMessage(p.msg);
        } else if (p?.fetchId) {
          fetchSingleById(p.fetchId);
        }
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'ra_messages',
        },
        (payload) => {
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const incoming = payload.new as RAMessage;
            if (incoming.channel_type !== channelType || incoming.channel_id !== channelId) return;
            upsertMessage(incoming);
          } else if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string })?.id;
            if (oldId) setMessages((prev) => prev.filter((m) => m.id !== oldId));
          }
        }
      )
      .subscribe();

    channelRef.current = sub;

    return () => {
      active = false;
      channelRef.current = null;
      supabase.removeChannel(sub);
    };
  }, [open, channelType, channelId, upsertMessage]);

  useEffect(() => {
    if (open) {
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  }, [open, messages.length]);

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 720, 0.66);
      setPendingImage(compressed);
    } catch {
      onToast('Не удалось обработать изображение');
    }
  };

  const broadcastSync = (saved: RAMessage) => {
    // If image is large, broadcast a tiny ping so receiver fetches the full row immediately in ~80ms
    const isLarge = Boolean(saved.image_data && saved.image_data.length > 24000);
    channelRef.current?.send({
      type: 'broadcast',
      event: 'msg-sync',
      payload: isLarge ? { fetchId: saved.id } : { msg: saved },
    });
  };

  const handleSend = async (customText?: string) => {
    const cleanText = (customText !== undefined ? customText : text).trim();
    const imgToSend = customText !== undefined ? null : pendingImage;
    if (!cleanText && !imgToSend) return;

    if (customText === undefined) {
      setText('');
      setPendingImage(null);
    }

    setSending(true);
    try {
      const { data, error } = await supabase
        .from('ra_messages')
        .insert({
          channel_type: channelType,
          channel_id: channelId,
          sender_id: currentUser.id,
          sender_role: currentUser.role,
          sender_name: currentUser.full_name,
          text: cleanText,
          image_data: imgToSend,
        })
        .select('*')
        .single();
      if (error) throw error;
      if (data) {
        const saved = data as RAMessage;
        upsertMessage(saved);
        broadcastSync(saved);
      }
    } catch {
      onToast('Не удалось отправить сообщение');
    } finally {
      setSending(false);
    }
  };

  const handleSaveEdit = async (msgId: string) => {
    const clean = editingText.trim();
    if (!clean) return;
    const { data, error } = await supabase
      .from('ra_messages')
      .update({ text: clean, is_edited: true, updated_at: new Date().toISOString() })
      .eq('id', msgId)
      .select('*')
      .single();
    if (error) {
      onToast('Ошибка при редактировании');
      return;
    }
    if (data) {
      upsertMessage(data as RAMessage);
      broadcastSync(data as RAMessage);
    }
    setEditingId(null);
    setEditingText('');
  };

  const handleDelete = async (msgId: string) => {
    const { data, error } = await supabase
      .from('ra_messages')
      .update({ text: '', image_data: null, is_deleted: true, updated_at: new Date().toISOString() })
      .eq('id', msgId)
      .select('*')
      .single();
    if (error) {
      onToast('Не удалось удалить сообщение');
      return;
    }
    if (data) {
      upsertMessage(data as RAMessage);
      broadcastSync(data as RAMessage);
    }
  };

  const triggerCall = (mode: 'audio' | 'video') => {
    if (!peerUserId) {
      onToast('Собеседник ещё не подключился к чату');
      return;
    }
    onStartCall(mode, peerUserId, peerName);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[1400] flex justify-center bg-black/40 backdrop-blur-[2px]">
      <div className="w-full sm:max-w-[430px] h-full bg-[#F6F7F9] flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-200">
        {/* Header */}
        <div className="bg-white border-b border-[#E5E7EB] px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-[15px] font-extrabold text-[#111318] truncate">{title}</div>
            <div className="text-[11.5px] font-semibold text-[#525866] truncate">{subtitle}</div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => triggerCall('audio')}
              title="Аудиозвонок по интернету"
              className="w-9 h-9 rounded-full bg-[#FFF1F3] text-[#9F1239] hover:bg-[#9F1239] hover:text-white flex items-center justify-center transition tap-scale"
            >
              <Phone className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => triggerCall('video')}
              title="Видеозвонок по интернету"
              className="w-9 h-9 rounded-full bg-[#9F1239] text-white hover:bg-[#881337] flex items-center justify-center transition tap-scale shadow-sm"
            >
              <Video className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[#ECEEF2] text-[#111318] flex items-center justify-center tap-scale"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto clean-scroll px-4 py-3.5 space-y-2.5">
          {loading && messages.length === 0 && (
            <div className="flex items-center justify-center py-10 text-[#868E9B] gap-2 text-[13px] font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" />
              Загрузка чата...
            </div>
          )}

          {!loading && messages.length === 0 && (
            <div className="text-center py-10 px-6">
              <div className="text-[13.5px] font-bold text-[#111318]">Чат открыт</div>
              <div className="text-[12px] text-[#525866] mt-1">
                Напишите сообщение, отправьте фото поломки или начните аудио/видеозвонок сверху.
              </div>
            </div>
          )}

          {messages.map((m) => {
            const isMine = m.sender_id === currentUser.id || m.sender_role === currentUser.role;
            const timeStr = new Date(m.created_at).toLocaleTimeString('ru-RU', {
              hour: '2-digit',
              minute: '2-digit',
            });

            if (m.is_deleted) {
              return (
                <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <div className="px-3 py-1.5 rounded-xl bg-[#ECEEF2] text-[#868E9B] text-[12px] italic">
                    Сообщение удалено
                  </div>
                </div>
              );
            }

            return (
              <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                {!isMine && (
                  <span className="text-[10.5px] font-bold text-[#868E9B] ml-1 mb-0.5">{m.sender_name}</span>
                )}

                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 shadow-sm ${
                    isMine
                      ? 'bg-[#9F1239] text-white rounded-br-sm'
                      : 'bg-white text-[#111318] border border-[#E5E7EB] rounded-bl-sm'
                  }`}
                >
                  {m.image_data && (
                    <button
                      type="button"
                      onClick={() => setLightboxImg(m.image_data)}
                      className="block mb-2 rounded-xl overflow-hidden border border-black/10"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={m.image_data}
                        alt="Вложение"
                        className="max-h-56 w-auto object-cover rounded-xl"
                      />
                    </button>
                  )}

                  {editingId === m.id ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit(m.id)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white text-[#111318] text-[13px] font-medium focus:outline-none"
                        autoFocus
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2 py-1 rounded-md text-[11px] font-bold bg-white/15 text-white"
                        >
                          Отмена
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(m.id)}
                          className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-white text-[#9F1239] flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" />
                          Сохранить
                        </button>
                      </div>
                    </div>
                  ) : (
                    m.text && <div className="text-[13.5px] leading-snug whitespace-pre-wrap">{m.text}</div>
                  )}

                  <div
                    className={`mt-1 flex items-center justify-end gap-2 text-[10px] font-semibold ${
                      isMine ? 'text-white/75' : 'text-[#868E9B]'
                    }`}
                  >
                    {m.is_edited && <span>(изменено)</span>}
                    <span>{timeStr}</span>

                    {isMine && editingId !== m.id && (
                      <span className="inline-flex items-center gap-1.5 ml-1">
                        {m.text && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(m.id);
                              setEditingText(m.text);
                            }}
                            title="Изменить"
                            className="hover:text-white opacity-80 hover:opacity-100"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(m.id)}
                          title="Удалить"
                          className="hover:text-white opacity-80 hover:opacity-100"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        {/* Quick Replies */}
        {quickReplies.length > 0 && (
          <div className="px-3.5 pt-2 pb-1 flex gap-1.5 overflow-x-auto clean-scroll bg-white border-t border-[#ECEEF2]">
            {quickReplies.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleSend(q)}
                className="shrink-0 px-3 py-1.5 rounded-full bg-[#F6F7F9] border border-[#E5E7EB] text-[11.5px] font-bold text-[#111318] hover:border-[#9F1239] tap-scale"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {/* Pending Image Preview */}
        {pendingImage && (
          <div className="px-4 py-2 bg-white border-t border-[#ECEEF2] flex items-center gap-3">
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pendingImage} alt="Превью" className="w-14 h-14 object-cover rounded-xl border border-[#E5E7EB]" />
              <button
                type="button"
                onClick={() => setPendingImage(null)}
                className="w-5 h-5 rounded-full bg-[#111318] text-white flex items-center justify-center absolute -top-1.5 -right-1.5"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <div className="text-[12px] font-semibold text-[#525866]">Фото прикреплено · нажмите отправить</div>
          </div>
        )}

        {/* Composer */}
        <div className="p-3 bg-white border-t border-[#E5E7EB] flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFilePick}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Прикрепить фото"
            className="w-10 h-10 rounded-full bg-[#F6F7F9] border border-[#E5E7EB] text-[#525866] hover:text-[#9F1239] flex items-center justify-center shrink-0 tap-scale"
          >
            <ImagePlus className="w-5 h-5" />
          </button>

          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Напишите сообщение..."
            className="flex-1 h-10 px-3.5 rounded-full bg-[#F6F7F9] border border-[#E5E7EB] text-[13.5px] font-medium text-[#111318] focus:outline-none focus:border-[#9F1239] focus:bg-white"
          />

          <button
            type="button"
            disabled={sending || (!text.trim() && !pendingImage)}
            onClick={() => handleSend()}
            className="w-10 h-10 rounded-full bg-[#9F1239] text-white flex items-center justify-center shrink-0 tap-scale disabled:opacity-45 shadow-sm"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Lightbox */}
      {lightboxImg && (
        <div
          onClick={() => setLightboxImg(null)}
          className="fixed inset-0 z-[1600] bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImg(null)}
            className="absolute top-5 right-5 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightboxImg} alt="Фото" className="max-w-full max-h-[85vh] rounded-2xl object-contain" />
        </div>
      )}
    </div>
  );
}
