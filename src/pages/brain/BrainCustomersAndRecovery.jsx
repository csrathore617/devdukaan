import { useCallback, useEffect, useState } from 'react';
import { HeartHandshake, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { restaurantApiRequest } from '../../services/restaurantApi';
import styles from '../RestaurantApp.module.css';
import b from './Brain.module.css';

export default function BrainCustomersAndRecovery({ token }) {
  const [tab, setTab] = useState('customers');
  const [customers, setCustomers] = useState([]);
  const [dna, setDna] = useState(null);
  const [recovery, setRecovery] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, r] = await Promise.all([
        restaurantApiRequest('/api/restaurant/brain/customers', { token }),
        restaurantApiRequest('/api/restaurant/brain/recovery', { token }),
      ]);
      setCustomers(c);
      setRecovery(r);
      setError('');
    } catch (err) { setError(err.message); }
  }, [token]);

  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function addCustomer(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      setCustomers(await restaurantApiRequest('/api/restaurant/brain/customers', {
        method: 'POST', token,
        body: JSON.stringify({
          displayName: form.get('displayName'),
          phone: form.get('phone'),
          email: form.get('email'),
          dietaryPreference: form.get('dietaryPreference'),
          offerPreference: form.get('offerPreference'),
          favoriteNotes: form.get('favoriteNotes'),
          personalizationOptIn: form.get('personalizationOptIn') === 'on',
        }),
      }));
      e.currentTarget.reset();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function toggleOptIn(c) {
    setBusy(true);
    try {
      setCustomers(await restaurantApiRequest(`/api/restaurant/brain/customers/${c.id}`, {
        method: 'PUT', token,
        body: JSON.stringify({
          displayName: c.displayName,
          dietaryPreference: c.dietaryPreference,
          offerPreference: c.offerPreference,
          favoriteNotes: c.favoriteNotes,
          personalizationOptIn: !c.personalizationOptIn,
        }),
      }));
      if (dna?.customer?.id === c.id) setDna(null);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function deleteCustomer(id) {
    setBusy(true);
    try {
      setCustomers(await restaurantApiRequest(`/api/restaurant/brain/customers/${id}`, { method: 'DELETE', token }));
      if (dna?.customer?.id === id) setDna(null);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function viewDna(id) {
    try { setDna(await restaurantApiRequest(`/api/restaurant/brain/customers/${id}/dna`, { token })); }
    catch (err) { setError(err.message); }
  }

  async function logFeedback(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      setRecovery(await restaurantApiRequest('/api/restaurant/brain/recovery/feedback', {
        method: 'POST', token,
        body: JSON.stringify({
          branchId: form.get('branchId'),
          rating: Number(form.get('rating')),
          category: form.get('category'),
          comment: form.get('comment'),
        }),
      }));
      e.currentTarget.reset();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function scanDelayed() {
    setBusy(true);
    try { setRecovery(await restaurantApiRequest('/api/restaurant/brain/recovery/scan', { method: 'POST', token })); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function updateRecovery(id, status) {
    setBusy(true);
    try {
      setRecovery(await restaurantApiRequest(`/api/restaurant/brain/recovery/${id}`, {
        method: 'PATCH', token, body: JSON.stringify({ status }),
      }));
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <div className={b.stack}>
      <div className={b.heroBar}>
        <div className={b.heroTitle}>
          <span className={styles.eyebrow}>GUEST EXPERIENCE</span>
          <h1>Customer Taste DNA &amp; Service Recovery</h1>
          <p>Opt-in privacy-first guest preferences plus automated delay/complaint recovery approvals.</p>
        </div>
        <div className={b.tabs}>
          <button className={`${b.tab} ${tab === 'customers' ? b.tabActive : ''}`} onClick={() => setTab('customers')}><UserRound size={13} /> Taste DNA</button>
          <button className={`${b.tab} ${tab === 'recovery' ? b.tabActive : ''}`} onClick={() => setTab('recovery')}><HeartHandshake size={13} /> Service Recovery</button>
        </div>
      </div>

      {error && <div className={styles.notice} role="alert">{error}</div>}

      {tab === 'customers' && <>
        <div className={b.disclaimer}><ShieldCheck size={13} /> <strong>Privacy Guardrail:</strong> Profiles use only voluntarily provided preferences and permitted order history. Customers can opt out, update, or delete their data anytime. No sensitive personal traits are inferred.</div>

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Add Customer Profile</h2></div></div>
          <form className={b.cardBody} onSubmit={addCustomer}>
            <div className={b.formGrid}>
              <label className={b.field}>Display name<input name="displayName" required maxLength="120" /></label>
              <label className={b.field}>Phone (opt)<input name="phone" maxLength="24" /></label>
              <label className={b.field}>Dietary pref (voluntary)<input name="dietaryPreference" placeholder="e.g. Vegetarian, Less spicy" /></label>
              <label className={b.field}>Offer preference<input name="offerPreference" placeholder="e.g. Combo deals" /></label>
            </div>
            <label className={b.field}>Favorite notes<input name="favoriteNotes" maxLength="240" /></label>
            <label className={styles.checkLabel}><input name="personalizationOptIn" type="checkbox" /> Customer explicitly consents to Taste DNA personalization</label>
            <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy}>Save profile</button>
          </form>
        </section>

        {dna && (
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Taste DNA: {dna.customer.displayName}</h2><p>{dna.privacyNote || dna.message}</p></div><button className={b.inlineBtn} onClick={() => setDna(null)}>Close</button></div>
            {!dna.optedOut && (
              <div className={b.cardBody}>
                <div className={b.recGrid}>
                  <div><b>Dietary Preference</b>{dna.customer.dietaryPreference || 'Not provided'}</div>
                  <div><b>Offer Preference</b>{dna.customer.offerPreference || 'Not provided'}</div>
                  <div><b>Favorite Categories</b>{dna.favoriteCategories.length ? dna.favoriteCategories.join(', ') : 'No order history yet'}</div>
                </div>
                {dna.favoriteProducts.length > 0 && <div className={b.chipRow}>{dna.favoriteProducts.map(fp => <span key={fp.productId} className={`${b.badge} ${b.badgeInfo}`}>{fp.name} ({fp.qtyTotal}×)</span>)}</div>}
                {dna.recommendations.length > 0 && <div className={b.answerMeta}><strong>Relevant Recommendations:</strong> {dna.recommendations.map(r => `${r.name} (₹${r.price})`).join(', ')}</div>}
              </div>
            )}
          </section>
        )}

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Customer Directory ({customers.length})</h2></div></div>
          <div className={styles.tableWrap}><table className={styles.dataTable}>
            <thead><tr><th>Name</th><th>Dietary</th><th>Orders</th><th>Consent</th><th>Actions</th></tr></thead>
            <tbody>{customers.map(c => (
              <tr key={c.id}>
                <td><strong>{c.displayName}</strong></td>
                <td>{c.dietaryPreference || '—'}</td>
                <td>{c.orderCount} (₹{c.totalSpend})</td>
                <td><button className={`${b.badge} ${c.personalizationOptIn ? b.badgeOk : b.badgeMuted}`} onClick={() => toggleOptIn(c)} style={{ border: 0, cursor: 'pointer' }}>{c.personalizationOptIn ? 'Opted In' : 'Opted Out'}</button></td>
                <td className={b.chipRow}>
                  <button className={b.inlineBtn} onClick={() => viewDna(c.id)}>View DNA</button>
                  <button className={`${b.inlineBtn} ${b.inlineBtnDanger}`} onClick={() => deleteCustomer(c.id)} title="Delete profile"><Trash2 size={12} /></button>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      </>}

      {tab === 'recovery' && recovery && <>
        <div className={b.heroActions}>
          <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={scanDelayed}><RefreshCw size={13} /> Scan Delayed Orders</button>
          <span className={`${b.badge} ${b.badgeInfo}`}>Auto-compensation limit: ₹{recovery.maxAutoCompensation}</span>
        </div>

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Service Recovery Queue ({recovery.recoveries.length})</h2><p>Compensations above ₹{recovery.maxAutoCompensation} require owner approval.</p></div></div>
          <div className={b.cardBody}>
            {recovery.recoveries.length === 0 ? <p className={styles.helperText}>No recovery issues detected.</p> : recovery.recoveries.map(r => (
              <div className={b.recCard} key={r.id}>
                <div className={b.recHead}>
                  <strong>{r.issueType} · {r.branchName} {r.orderNumber ? `(${r.orderNumber})` : ''}</strong>
                  <div className={b.chipRow}>
                    <span className={`${b.badge} ${r.severity === 'High' ? b.badgeDanger : b.badgeWarn}`}>{r.severity}</span>
                    <span className={`${b.badge} ${r.status === 'Resolved' ? b.badgeOk : r.status === 'Pending Approval' ? b.badgeDanger : b.badgeInfo}`}>{r.status}</span>
                  </div>
                </div>
                <div className={b.answerMeta}>{r.description} · Suggested: {r.suggestedAction} {r.proposedCompensation > 0 ? `(Suggested ₹${r.proposedCompensation})` : ''}</div>
                <div className={b.recActions}>
                  {r.status === 'Pending Approval' && <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={() => updateRecovery(r.id, 'Approved')}>Approve Compensation</button>}
                  {['Open', 'Approved'].includes(r.status) && <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={() => updateRecovery(r.id, 'Resolved')}>Mark Resolved</button>}
                  {r.status !== 'Dismissed' && r.status !== 'Resolved' && <button className={b.inlineBtn} disabled={busy} onClick={() => updateRecovery(r.id, 'Dismissed')}>Dismiss</button>}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Record Customer Feedback</h2><p>Ratings ≤ 2 automatically trigger a recovery review task.</p></div></div>
          <form className={b.cardBody} onSubmit={logFeedback}>
            <div className={b.formGrid}>
              <label className={b.field}>Branch<select name="branchId" required>{recovery.branches.map(br => <option key={br.id} value={br.id}>{br.name}</option>)}</select></label>
              <label className={b.field}>Rating<select name="rating"><option value="5">5 ★</option><option value="4">4 ★</option><option value="3">3 ★</option><option value="2">2 ★ (Triggers recovery)</option><option value="1">1 ★ (High severity)</option></select></label>
              <label className={b.field}>Category<select name="category"><option>Overall</option><option>Taste</option><option>Delay</option><option>Wrong-order</option><option>Packaging</option><option>Staff</option><option>Refund</option></select></label>
            </div>
            <label className={b.field}>Comment<input name="comment" maxLength="400" /></label>
            <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy || !recovery.branches.length}>Save feedback</button>
          </form>
        </section>
      </>}
    </div>
  );
}
