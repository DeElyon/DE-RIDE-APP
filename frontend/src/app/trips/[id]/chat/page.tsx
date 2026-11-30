'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Clock3, MessageCircle, Paperclip, RefreshCw, Send, ShieldAlert, Wifi, WifiOff } from 'lucide-react';
import { apiGet } from '@/lib/api-client';
import { friendlyError } from '@/lib/error-messages';
import { realtimeLabel, useRealtime } from '@/lib/realtime';
import { uploadMedia } from '@/lib/media-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { EscalationDialog } from '@/components/escalation-dialog';

type Message = { id: string; sender_id: string; content: string; attachment_media_id?: string | null; created_at: string };
export default function TripChatPage() {
  const params = useParams<{ id: string }>();
  const tripId = params.id;
  const { channel, status, send, subscribe } = useRealtime();
  const [messages, setMessages] = useState<Message[]>([]);
  const [content, setContent] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [escalationOpen, setEscalationOpen] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [escalationError, setEscalationError] = useState('');
  const [escalated, setEscalated] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const data = await apiGet<{ messages: Message[] }>(`/trips/${tripId}/messages`);
      setMessages(data.messages ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Trip chat could not be loaded.');
    }
  }, [tripId]);

  useEffect(() => { void loadHistory(); }, [loadHistory]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);
  useEffect(() => subscribe((message) => {
    const event = String(message.event ?? '');
    if (String(message.trip_id ?? '') !== tripId) return;
    if (event === 'chat:message' || event === 'chat:created' || event === 'message:new') {
      const incoming = message as unknown as Partial<Message>;
      if (incoming.id && incoming.content !== undefined) {
        setMessages((current) => current.some((existing) => existing.id === incoming.id) ? current : [...current, incoming as Message]);
      } else {
        // Cross-instance events carry only the message ID to stay within the
        // Postgres NOTIFY payload limit. Reload from the durable store.
        void loadHistory();
      }
    }
    if (event === 'error') setError(friendlyError(message.code, 'The live chat rejected that action.'));
    if (event === 'escalation:created') setEscalated(true);
  }), [subscribe, tripId, loadHistory]);
  useEffect(() => {
    if (status !== 'online') return;
    try { send({ event: 'room:join', trip_id: tripId }); } catch { /* retry on next status change */ }
  }, [status, send, tripId]);

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    const text = content.trim();
    if ((!text && !file) || busy) return;
    setBusy(true); setError('');
    try {
      let attachment: string | undefined;
      if (file) attachment = (await uploadMedia(file, 'CHAT_ATTACHMENT')).id;
      send({ event: 'chat:send_message', trip_id: tripId, content: text, attachment_media_id: attachment });
      setContent(''); setFile(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Message could not be sent.');
    } finally {
      setBusy(false);
    }
  }

  function submitEscalation(payload: { category: string; description: string }) {
    setEscalating(true); setEscalationError('');
    const dispatch = (lat = 0, lng = 0) => {
      try {
        send({ event: 'escalation:create', trip_id: tripId, category: payload.category, description: payload.description, lat, lng });
        setEscalated(true);
        setEscalationOpen(false);
        setError('Urgent report sent. A DE RIDE admin has been alerted.');
      } catch (error) {
        setEscalationError(error instanceof Error ? error.message : 'The live connection is not ready. Try again in a moment.');
      } finally {
        setEscalating(false);
      }
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => dispatch(position.coords.latitude, position.coords.longitude),
        () => dispatch(),
        { maximumAge: 30_000, timeout: 5000 },
      );
    } else dispatch();
  }

  return (
    <WorkspaceShell
      title="Trip chat"
      subtitle="Messages are deleted six minutes after arrival unless an urgent report keeps the case open."
      backHref="/tickets"
    >
      <div className="realtime-bar">
        {status === 'online' ? <Wifi size={15} /> : <WifiOff size={15} />}
        <span className={`dot is-${status}`} aria-hidden="true" />
        <span>Live chat · {realtimeLabel(status)}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Clock3 size={13} /> 6-minute retention after arrival</span>
        <button type="button" className="retry-button" onClick={() => { channel.reconnectNow(); void loadHistory(); }}><RefreshCw size={13} /> Reconnect</button>
      </div>

      {error && <p className="inline-error" role="alert">{error}</p>}
      {escalated && <p className="inline-success" role="status"><ShieldAlert size={14} /> Urgent report is open with DE RIDE Admin.</p>}

      <section className="chat-frame">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 13, borderBottom: '1px solid var(--line)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#dce8ea', fontSize: 12, fontWeight: 800 }}><MessageCircle size={16} /> Trip {tripId.slice(0, 8)}</span>
          <button type="button" className="button-danger" style={{ minHeight: 40 }} disabled={escalated} onClick={() => setEscalationOpen(true)}><ShieldAlert size={15} /> {escalated ? 'Report open' : 'Escalate to DE RIDE Admin'}</button>
        </div>
        <div className="chat-messages" aria-live="polite">
          {messages.length === 0 && <div className="empty-state">No messages yet. This chat is available to confirmed passengers, the trip driver and assigned operators.</div>}
          {messages.map((message) => (
            <article key={message.id} className="chat-bubble">
              {message.content}
              {message.attachment_media_id && (
                <button type="button" className="copy-button" style={{ marginTop: 8 }} onClick={async () => {
                  const response = await apiGet<{ url: string }>(`/media/${message.attachment_media_id}/access`);
                  window.open(response.url, '_blank', 'noopener,noreferrer');
                }}><Paperclip size={13} /> Open attachment</button>
              )}
              <small>{new Date(message.created_at).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}</small>
            </article>
          ))}
          <div ref={endRef} />
        </div>
        <form className="chat-compose" onSubmit={(event) => void sendMessage(event)}>
          <input aria-label="Message" placeholder={status === 'online' ? 'Write a message…' : 'Waiting for live connection…'} value={content} maxLength={2000} disabled={status !== 'online'} onChange={(event) => setContent(event.target.value)} />
          <label className="button-secondary" style={{ position: 'relative', overflow: 'hidden' }}>
            <Paperclip size={16} />
            <input type="file" accept="image/jpeg,image/png,image/webp" style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </label>
          <button type="submit" className="button-primary" disabled={busy || status !== 'online' || (!content.trim() && !file)}>{busy ? 'Sending…' : <><Send size={15} /> Send</>}</button>
        </form>
      </section>
      {file && <p className="inline-success"><Paperclip size={14} /> {file.name} ready to send.</p>}

      <EscalationDialog
        open={escalationOpen}
        busy={escalating}
        error={escalationError}
        onCancel={() => setEscalationOpen(false)}
        onSubmit={submitEscalation}
      />
    </WorkspaceShell>
  );
}
