'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Banknote, CheckCircle2, Clock3, Landmark, Plus, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import { AccountProfile, ApiError, apiGet, apiPost } from '@/lib/api-client';
import { useConfirm } from '@/components/confirm-provider';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import {
  Bank, BankAccount, FALLBACK_BANKS, Withdrawal, bankAccountLabel, money,
  statusBadgeClass, statusCopy,
} from '@/lib/withdrawals';

type ResolvedAccount = { account_name: string; bank_name: string; bank_code: string; last4: string };
type WithdrawalResult = {
  id: string; status: string; amount_ngn: number; net_amount_ngn: number;
  wallet_balance_ngn: number; replayed?: boolean;
};

export default function WithdrawPage() {
  const { t } = useLanguage();
  const { confirmAction } = useConfirm();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [banks, setBanks] = useState<Bank[]>(FALLBACK_BANKS);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [recent, setRecent] = useState<Withdrawal[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [amount, setAmount] = useState('5000');
  const [bankCode, setBankCode] = useState('058');
  const [accountNumber, setAccountNumber] = useState('');
  const [resolved, setResolved] = useState<ResolvedAccount | null>(null);
  const [makeDefault, setMakeDefault] = useState(false);
  const [bankHint, setBankHint] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [me, savedAccounts, withdrawals] = await Promise.all([
        apiGet<AccountProfile>('/me'),
        apiGet<{ bank_accounts: BankAccount[] }>('/wallet/bank-accounts'),
        apiGet<{ withdrawals: Withdrawal[] }>('/wallet/withdrawals'),
      ]);
      setProfile(me);
      setAccounts(savedAccounts.bank_accounts ?? []);
      setRecent((withdrawals.withdrawals ?? []).slice(0, 4));
      setSelectedId((current) => {
        if (current && (savedAccounts.bank_accounts ?? []).some((item) => item.id === current)) return current;
        const preferred = (savedAccounts.bank_accounts ?? []).find((item) => item.is_default) ?? savedAccounts.bank_accounts?.[0];
        return preferred?.id ?? '';
      });
      setError('');
    } catch (loadError) {
      setError(loadError instanceof ApiError && loadError.status === 401
        ? t('Sign in to continue.')
        : loadError instanceof Error ? loadError.message : t('Bank accounts could not be loaded.'));
    }
    try {
      const data = await apiGet<{ banks: Bank[] }>('/banks');
      if ((data.banks ?? []).length) {
        setBanks(data.banks);
        setBankHint('');
      }
    } catch {
      setBankHint('Using a short offline bank list. Account verification still requires Paystack.');
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === selectedId) ?? null,
    [accounts, selectedId],
  );
  const selectedBankName = banks.find((bank) => bank.code === bankCode)?.name ?? resolved?.bank_name ?? bankCode;
  const amountNumber = Number(amount);
  const amountValid = Number.isSafeInteger(amountNumber) && amountNumber >= 1_000 && amountNumber <= 5_000_000;

  async function verifyAccount() {
    const digits = accountNumber.replace(/\D/g, '');
    if (digits.length !== 10 || !bankCode) {
      setError('Enter a 10-digit Nigerian account number and choose a bank.');
      return;
    }
    setBusy('verify'); setError(''); setNotice('');
    try {
      const data = await apiPost<ResolvedAccount>('/wallet/bank-accounts/resolve', { account_number: digits, bank_code: bankCode });
      setResolved(data);
      setAccountNumber(digits);
    } catch (verifyError) {
      setResolved(null);
      setError(verifyError instanceof Error ? verifyError.message : 'That account could not be verified.');
    } finally {
      setBusy('');
    }
  }

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resolved) { setError('Verify the account before saving it.'); return; }
    setBusy('save'); setError(''); setNotice('');
    try {
      const created = await apiPost<BankAccount>('/wallet/bank-accounts', {
        account_number: accountNumber.replace(/\D/g, ''),
        bank_code: bankCode,
        is_default: makeDefault || accounts.length === 0,
      });
      setNotice(`${created.bank_name} •••• ${created.last4} is ready for withdrawals.`);
      setAccountNumber(''); setResolved(null); setMakeDefault(false);
      await load();
      setSelectedId(created.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'That bank account could not be saved.');
    } finally {
      setBusy('');
    }
  }

  async function withdraw(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!amountValid) { setError('Enter an amount from ₦1,000 to ₦5,000,000.'); return; }
    if (!selectedAccount) { setError('Choose or add a verified bank account first.'); return; }
    const approved = await confirmAction({
      title: `Request ${money(amountNumber)} withdrawal?`,
      message: `Your wallet will be debited now and sent to ${bankAccountLabel(selectedAccount)} after admin review. Rejected or failed transfers are returned to your wallet automatically.`,
      confirmLabel: 'Request withdrawal',
    });
    if (!approved) return;
    setBusy('withdraw'); setError(''); setNotice('');
    try {
      const result = await apiPost<WithdrawalResult>('/wallet/withdraw', {
        amount_ngn: amountNumber,
        bank_account_id: selectedAccount.id,
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      setNotice(result.replayed
        ? `This withdrawal was already submitted. Current status: ${statusCopy(result.status)}.`
        : `${money(result.amount_ngn)} is awaiting review. New balance: ${money(result.wallet_balance_ngn)}.`);
      setAmount('5000');
      await load();
    } catch (withdrawError) {
      setError(withdrawError instanceof Error ? withdrawError.message : 'Withdrawal could not be submitted.');
    } finally {
      setBusy('');
    }
  }

  return (
    <WorkspaceShell
      title={t('Withdraw to bank')}
      subtitle="Move wallet funds to a verified Nigerian bank account with admin-reviewed, auditable payouts."
      backHref="/wallet"
      role={profile?.active_role}
    >
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status"><ShieldCheck size={14} /> {notice}</p>}

      <div className="split-view">
        <section className="surface-card">
          <div className="workspace-pagehead">
            <div><span className="eyebrow">BANK PAYOUT</span><h2>{t('Request a withdrawal')}</h2><p>No transfer fee. Payouts are reviewed before they are sent.</p></div>
            <Banknote size={21} />
          </div>
          <div className="withdraw-balance">
            <div><span>{t('Available balance')}</span><strong>{profile ? money(profile.wallet_balance_ngn) : '—'}</strong></div>
            <Link href="/wallet" className="button-secondary"><Wallet size={14} /> Wallet</Link>
          </div>
          <form className="support-form" style={{ marginTop: 14 }} onSubmit={(event) => void withdraw(event)}>
            <label className="field"><span>{t('Amount to withdraw (₦)')}</span><input type="number" min="1000" max="5000000" step="100" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
            <div className="ticket-filters">
              {[1_000, 5_000, 10_000, 50_000].map((value) => (
                <button type="button" key={value} className={amount === String(value) ? 'is-active' : ''} onClick={() => setAmount(String(value))}>{money(value)}</button>
              ))}
            </div>
            <div className="withdraw-summary">
              <span>Bank fee <b>{money(0)}</b></span>
              <span>You receive <b>{amountValid ? money(amountNumber) : '—'}</b></span>
              <span>Destination <b>{selectedAccount ? bankAccountLabel(selectedAccount) : 'Not selected'}</b></span>
            </div>
            <button type="submit" className="button-primary" disabled={busy !== '' || amountNumber < 1000 || !selectedAccount || !profile?.email_verified}>
              {busy === 'withdraw' ? 'Submitting request…' : t('Continue to review')} <ArrowUpRight size={15} />
            </button>
            {!profile?.email_verified && <p className="inline-hint">Verify your email before withdrawing funds.</p>}
            <p className="inline-hint"><Clock3 size={14} /> Approved payouts are usually sent within minutes. You will be notified at each status change.</p>
          </form>
        </section>

        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">DESTINATIONS</span><h2>{t('Bank accounts')}</h2><p>{accounts.length} saved account{accounts.length === 1 ? '' : 's'}</p></div><Landmark size={20} /></div>
          <div className="bank-account-list">
            {accounts.length === 0 ? <div className="empty-state" style={{ marginTop: 12 }}><Landmark size={22} style={{ marginBottom: 8 }} /><br />No bank account saved yet. Add one below.</div> : accounts.map((account) => (
              <button type="button" key={account.id} className={`bank-account-card${selectedId === account.id ? ' is-selected' : ''}`} onClick={() => setSelectedId(account.id)} aria-pressed={selectedId === account.id}>
                <span className="bank-account-icon"><Landmark size={17} /></span>
                <span className="bank-account-copy"><strong>{account.bank_name}</strong><small>{bankAccountLabel(account)} · {account.account_name}</small></span>
                {account.is_default && <span className="badge">Default</span>}
              </button>
            ))}
          </div>
          <div className="withdraw-add-account">
            <strong><Plus size={15} /> Add a bank account</strong>
            <p>We verify the account name with Paystack before saving. Full account numbers are never displayed.</p>
            <form className="support-form" onSubmit={(event) => void saveAccount(event)}>
              <div className="field-row">
                <label className="field"><span>Bank</span><select value={bankCode} onChange={(event) => { setBankCode(event.target.value); setResolved(null); }} required>
                  {banks.map((bank) => <option key={`${bank.code}-${bank.name}`} value={bank.code}>{bank.name} ({bank.code})</option>)}
                </select></label>
                <label className="field"><span>Account number</span><input inputMode="numeric" pattern="[0-9]{10}" maxLength={10} placeholder="0123456789" value={accountNumber} onChange={(event) => { setAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 10)); setResolved(null); }} required /></label>
              </div>
              <button type="button" className="button-secondary" disabled={busy !== '' || accountNumber.replace(/\D/g, '').length !== 10} onClick={() => void verifyAccount()}>{busy === 'verify' ? 'Verifying…' : 'Verify account'}</button>
              {resolved && (
                <div className="bank-resolved" role="status">
                  <CheckCircle2 size={16} />
                  <span><b>{resolved.account_name}</b><small>{selectedBankName} •••• {resolved.last4}</small></span>
                </div>
              )}
              <label className="check-row"><input type="checkbox" checked={makeDefault} onChange={(event) => setMakeDefault(event.target.checked)} /> Make this my default payout account</label>
              <button type="submit" className="button-primary" disabled={busy !== '' || !resolved}>{busy === 'save' ? 'Saving account…' : 'Save verified account'}</button>
              {bankHint && <p className="inline-hint">{bankHint}</p>}
            </form>
          </div>
        </section>
      </div>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead">
          <div><span className="eyebrow">RECENT PAYOUTS</span><h2>{t('Withdrawal history')}</h2><p>{recent.length} most recent request{recent.length === 1 ? '' : 's'}</p></div>
          <div className="console-actions">
            <Link href="/withdrawals" className="button-secondary">View all <ArrowUpRight size={14} /></Link>
            <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button>
          </div>
        </div>
        {recent.length === 0 ? <div className="empty-state" style={{ marginTop: 12 }}><Banknote size={22} style={{ marginBottom: 8 }} /><br />No withdrawals yet.</div> : (
          <div className="transaction-list" style={{ marginTop: 12 }}>
            {recent.map((item) => (
              <article className="transaction-row" key={item.id}>
                <span className="transaction-icon"><ArrowUpRight size={18} /></span>
                <div className="transaction-info"><b>{bankAccountLabel(item)}</b><small>{new Date(item.created_at).toLocaleString('en-NG')} · {item.reference}</small></div>
                <span className={statusBadgeClass(item.status)}>{statusCopy(item.status)}</span>
                <strong className="transaction-debit">-{money(item.amount_ngn)}</strong>
              </article>
            ))}
          </div>
        )}
      </section>
    </WorkspaceShell>
  );
}
