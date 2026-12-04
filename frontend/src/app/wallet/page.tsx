'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, Clock3, RefreshCw, ShieldCheck, Wallet as WalletIcon } from 'lucide-react';
import { AccountProfile, ApiError, apiGet, apiPost } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type Ledger = { id: string; category: string; amount_ngn: number; created_at: string; receipt_id?: string | null };
const naira = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value);

export default function WalletPage() {
  const { t } = useLanguage();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [ledger, setLedger] = useState<Ledger[]>([]);
  const [amount, setAmount] = useState('2000');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [me, tx] = await Promise.all([
        apiGet<AccountProfile>('/me'),
        apiGet<{ transactions: Ledger[] }>('/transactions?category=WALLET_FUNDING'),
      ]);
      setProfile(me);
      setLedger(tx.transactions ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof ApiError && error.status === 401 ? t('Sign in to continue.') : error instanceof Error ? error.message : t('Your wallet') + ' unavailable.');
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') !== 'return') return;
    const reference = params.get('reference');
    if (!reference) { setError('Payment reference was not returned.'); return; }
    setMessage(t('Confirming your Paystack payment…'));
    void (async () => {
      try {
        await apiGet(`/payments/verify?reference=${encodeURIComponent(reference)}`);
        setMessage(t('Payment verified.'));
        window.history.replaceState({}, '', '/wallet');
        await load();
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Payment has not settled yet.');
      }
    })();
  }, [load, t]);

  async function fund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = Number(amount);
    if (!Number.isSafeInteger(parsed) || parsed < 100 || parsed > 5_000_000) {
      setError('Enter an amount from ₦100 to ₦5,000,000.');
      return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await apiPost<{ authorization_url: string }>('/wallet/fund', { amount_ngn: parsed }, { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      if (!result.authorization_url) throw new Error('Payment authorization is still being prepared. Please try again.');
      window.location.assign(result.authorization_url);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Wallet funding failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell title={t('Your wallet')} subtitle="Fund your balance securely and review activity with signed receipts." role={profile?.active_role}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {message && <p className="inline-success" role="status"><ShieldCheck size={14} /> {message}</p>}
      <div className="wallet-workspace-grid">
        <section className="wallet-workspace-balance">
          <span className="eyebrow"><WalletIcon size={15} /> {t('Available balance')}</span>
          <strong>{profile ? naira(profile.wallet_balance_ngn) : '—'}</strong>
          <p>Balance updates only after payment verification.</p>
          <div className="wallet-workspace-foot">
            <span><ShieldCheck size={14} /> Verified account ledger</span>
            <span>{profile?.email_verified ? 'Email verified' : 'Verification required'}</span>
          </div>
          <Link href="/withdraw" className="button-primary wallet-withdraw-cta"><ArrowUpRight size={15} /> Withdraw to bank</Link>
        </section>
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">ADD MONEY</span><h2>{t('Fund wallet')}</h2><p>Pay securely through Paystack. Credits settle only after confirmation.</p></div><ArrowDownLeft size={20} /></div>
          <form className="support-form" style={{ marginTop: 14 }} onSubmit={(event) => void fund(event)}>
            <label className="field"><span>{t('Amount (₦)')}</span><input type="number" min="100" max="5000000" step="100" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
            <div className="ticket-filters">
              {[1000, 2000, 5000, 10000].map((value) => <button type="button" key={value} className={amount === String(value) ? 'is-active' : ''} onClick={() => setAmount(String(value))}>₦{value.toLocaleString('en-NG')}</button>)}
            </div>
            <button type="submit" className="button-primary" disabled={busy || !profile?.email_verified}>{busy ? 'Preparing payment…' : t('Continue to Paystack')} <ArrowUpRight size={15} /></button>
            {!profile?.email_verified && <p className="inline-hint">Verify your email before funding your wallet.</p>}
          </form>
        </section>
      </div>
      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">WALLET HISTORY</span><h2>{t('Recent activity')}</h2><p>{ledger.length} funding entr{ledger.length === 1 ? 'y' : 'ies'}</p></div><Link className="button-secondary" href="/transactions">All transactions <ArrowUpRight size={14} /></Link></div>
        <div className="transaction-list">
          {ledger.length === 0 ? <div className="empty-state"><WalletIcon size={22} style={{ marginBottom: 8 }} /><br />No completed wallet funding yet.</div> : ledger.map((row) => (
            <article className="transaction-row" key={row.id}>
              <span className="transaction-icon"><ArrowDownLeft size={18} /></span>
              <div className="transaction-info"><b>Wallet funding</b><small>{new Date(row.created_at).toLocaleString('en-NG')}</small></div>
              <strong className="transaction-credit">+{naira(row.amount_ngn)}</strong>
              {row.receipt_id ? <Link className="receipt-button" href={`/transactions?receipt=${encodeURIComponent(row.receipt_id)}`}><ShieldCheck size={15} /> {t('Receipt')}</Link> : <span className="receipt-unavailable"><Clock3 size={15} /></span>}
            </article>
          ))}
        </div>
      </section>
      <button type="button" className="inline-link" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>
    </WorkspaceShell>
  );
}
