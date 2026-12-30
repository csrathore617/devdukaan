import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Recycle, Trash2 } from 'lucide-react';
import { restaurantApiRequest } from '../../services/restaurantApi';
import styles from '../RestaurantApp.module.css';
import b from './Brain.module.css';

const money = v => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(v) || 0);

export default function BrainFoodRescue({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await restaurantApiRequest('/api/restaurant/brain/rescue', { token }));
      setError('');
    } catch (err) { setError(err.message); }
  }, [token]);

  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function submitStock(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const res = await restaurantApiRequest('/api/restaurant/brain/rescue/stock', {
        method: 'PUT', token,
        body: JSON.stringify({
          branchId: form.get('branchId'),
          ingredientId: form.get('ingredientId'),
          quantity: Number(form.get('quantity')),
          minLevel: Number(form.get('minLevel') || 0),
          maxCapacity: Number(form.get('maxCapacity') || 100),
          dailyDemand: Number(form.get('dailyDemand') || 0),
          expiryDate: form.get('expiryDate') || null,
          storageTemp: form.get('storageTemp'),
          foodSafetyNote: form.get('foodSafetyNote'),
        }),
      });
      setData(res);
      e.currentTarget.reset();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function createTransferFromRec(rec) {
    setBusy(true);
    try {
      const res = await restaurantApiRequest('/api/restaurant/brain/rescue/transfers', {
        method: 'POST', token,
        body: JSON.stringify({
          fromBranchId: rec.fromBranchId,
          toBranchId: rec.toBranchId,
          ingredientId: rec.ingredientId,
          quantity: rec.quantity,
          estimatedTransportCost: rec.estimatedTransportCost,
          estimatedSavings: rec.estimatedSavings,
          estimatedTransferMinutes: rec.estimatedTransferMinutes,
          foodSafetyVerified: rec.storageMatch,
          reason: rec.reason,
        }),
      });
      setData(res);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function moveTransfer(id, status) {
    setBusy(true);
    try {
      const res = await restaurantApiRequest(`/api/restaurant/brain/rescue/transfers/${id}`, {
        method: 'PATCH', token, body: JSON.stringify({ status, foodSafetyVerified: true }),
      });
      setData(res);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function logWastage(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const res = await restaurantApiRequest('/api/restaurant/brain/rescue/wastage', {
        method: 'POST', token,
        body: JSON.stringify({
          branchId: form.get('branchId'),
          ingredientId: form.get('ingredientId') || null,
          quantity: Number(form.get('quantity')),
          unit: form.get('unit'),
          estimatedCost: Number(form.get('estimatedCost')),
          reason: form.get('reason'),
          notes: form.get('notes'),
        }),
      });
      setData(res);
      e.currentTarget.reset();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <div className={b.stack}>
      <div className={b.heroBar}>
        <div className={b.heroTitle}>
          <span className={styles.eyebrow}>CROSS-BRANCH REDISTRIBUTION</span>
          <h1><Recycle size={20} /> Food Rescue Intelligence</h1>
          <p>Detect excess stock, near-expiry items, and shortages — transfer with owner approval, dispatch &amp; receipt checks.</p>
        </div>
      </div>

      {error && <div className={styles.notice} role="alert">{error}</div>}
      {data && <>
        <div className={b.kpiGrid}>
          <div className={b.kpi}><span>Wastage Logged</span><strong>{money(data.impactSummary.totalWastageLogged30d)}</strong><small>{data.wastage.length} log(s)</small></div>
          <div className={b.kpi}><span>Realized Savings</span><strong>{money(data.impactSummary.avoidedCostRealized)}</strong><small>Completed transfers</small></div>
          <div className={b.kpi}><span>Potential Savings</span><strong>{money(data.impactSummary.avoidedCostPotential)}</strong><small>{data.recommendedTransfers.length} match(es)</small></div>
        </div>

        {/* Recommended Cross-branch transfers */}
        <section className={b.card}>
          <div className={b.cardHeader}><div><h2><ArrowRightLeft size={14} /> Recommended Cross-Branch Transfers</h2><p>Considers expiry, demand, storage match, capacity &amp; transport cost. No automatic transfer occurs.</p></div></div>
          <div className={b.cardBody}>
            {data.recommendedTransfers.length === 0 ? (
              <p className={styles.helperText}>No profitable cross-branch transfer matches right now. Log stock, min levels, demand, and expiry dates across 2+ branches below.</p>
            ) : data.recommendedTransfers.map((rec, i) => (
              <div className={b.recCard} key={i}>
                <div className={b.recHead}>
                  <strong>{rec.ingredientName}: {rec.quantity} {rec.unit} ({rec.fromBranchName} → {rec.toBranchName})</strong>
                  <span className={`${b.badge} ${b.badgeOk}`}>Est. Save {money(rec.estimatedSavings)}</span>
                </div>
                <div className={b.answerMeta}>{rec.reason} · Transport est: {money(rec.estimatedTransportCost)} · Storage match: {rec.storageMatch ? 'Yes' : 'Verify temp'} · ETA: {rec.estimatedTransferMinutes}m</div>
                <div className={b.recActions}><button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={() => createTransferFromRec(rec)}>Create Transfer Request</button></div>
              </div>
            ))}
          </div>
        </section>

        {/* Active Transfer Workflow */}
        {data.transfers.length > 0 && (
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Stock Transfer Workflow</h2><p>Suggested → Owner Approved → Dispatched → Received</p></div></div>
            <div className={styles.tableWrap}><table className={styles.dataTable}>
              <thead><tr><th>Ingredient</th><th>Route</th><th>Qty</th><th>Est. Savings</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>{data.transfers.map(t => (
                <tr key={t.id}>
                  <td><strong>{t.ingredientName}</strong></td>
                  <td>{t.fromBranchName} → {t.toBranchName}</td>
                  <td>{t.quantity} {t.unit}</td>
                  <td>{money(t.estimatedSavings)}</td>
                  <td><span className={`${b.badge} ${t.status === 'Received' ? b.badgeOk : t.status === 'Rejected' || t.status === 'Cancelled' ? b.badgeDanger : b.badgeInfo}`}>{t.status}</span></td>
                  <td className={b.chipRow}>
                    {t.status === 'Suggested' && <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={() => moveTransfer(t.id, 'Approved')}>Approve</button>}
                    {t.status === 'Suggested' && <button className={`${b.inlineBtn} ${b.inlineBtnDanger}`} disabled={busy} onClick={() => moveTransfer(t.id, 'Rejected')}>Reject</button>}
                    {t.status === 'Approved' && <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={() => moveTransfer(t.id, 'Dispatched')}>Dispatch</button>}
                    {t.status === 'Dispatched' && <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={() => moveTransfer(t.id, 'Received')}>Confirm Received</button>}
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        )}

        <div className={b.twoCol}>
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Update Branch Ingredient Stock</h2><p>Add ingredients on Costing page first if empty</p></div></div>
            <form className={b.cardBody} onSubmit={submitStock}>
              <div className={b.formGrid}>
                <label className={b.field}>Branch<select name="branchId" required>{data.branches.map(br => <option key={br.id} value={br.id}>{br.name}</option>)}</select></label>
                <label className={b.field}>Ingredient<select name="ingredientId" required>{data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}</select></label>
                <label className={b.field}>Quantity<input name="quantity" type="number" min="0" step="0.01" required /></label>
                <label className={b.field}>Min level<input name="minLevel" type="number" min="0" step="0.01" defaultValue="2" /></label>
                <label className={b.field}>Max capacity<input name="maxCapacity" type="number" min="1" step="0.01" defaultValue="50" /></label>
                <label className={b.field}>Daily demand<input name="dailyDemand" type="number" min="0" step="0.01" defaultValue="1" /></label>
                <label className={b.field}>Expiry date<input name="expiryDate" type="date" /></label>
                <label className={b.field}>Storage<select name="storageTemp"><option>Ambient</option><option>Chilled (2-5C)</option><option>Frozen (-18C)</option></select></label>
              </div>
              <label className={b.field}>Food safety note<input name="foodSafetyNote" maxLength="200" placeholder="e.g. Keep sealed under 5°C" /></label>
              <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy || !data.branches.length || !data.ingredients.length}>Save stock batch</button>
            </form>
          </section>

          <section className={b.card}>
            <div className={b.cardHeader}><div><h2><Trash2 size={14} /> Log Food Wastage</h2></div></div>
            <form className={b.cardBody} onSubmit={logWastage}>
              <div className={b.formGrid}>
                <label className={b.field}>Branch<select name="branchId" required>{data.branches.map(br => <option key={br.id} value={br.id}>{br.name}</option>)}</select></label>
                <label className={b.field}>Ingredient (opt)<select name="ingredientId"><option value="">—</option>{data.ingredients.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
                <label className={b.field}>Quantity<input name="quantity" type="number" min="0.01" step="0.01" required /></label>
                <label className={b.field}>Unit<input name="unit" defaultValue="kg" maxLength="16" /></label>
                <label className={b.field}>Est. Cost (₹)<input name="estimatedCost" type="number" min="0" step="1" required /></label>
                <label className={b.field}>Reason<select name="reason"><option>Expired</option><option>Spoiled</option><option>Over-prep</option><option>Portion-variance</option><option>Spillage</option><option>Order-error</option></select></label>
              </div>
              <label className={b.field}>Notes<input name="notes" maxLength="300" /></label>
              <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy || !data.branches.length}>Record wastage</button>
            </form>
          </section>
        </div>

        {data.stock.length > 0 && (
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Tracked Ingredient Inventory</h2></div></div>
            <div className={styles.tableWrap}><table className={styles.dataTable}>
              <thead><tr><th>Branch</th><th>Ingredient</th><th>Qty</th><th>Min / Cap</th><th>Days Cover</th><th>Expiry</th><th>Flags</th></tr></thead>
              <tbody>{data.stock.map(s => (
                <tr key={s.id}>
                  <td>{s.branchName}</td>
                  <td><strong>{s.ingredientName}</strong></td>
                  <td>{s.quantity} {s.unit}</td>
                  <td>{s.minLevel} / {s.maxCapacity}</td>
                  <td>{s.daysCover ?? '—'}</td>
                  <td>{s.expiryDate || '—'}</td>
                  <td className={b.chipRow}>{s.tags.map(tag => <span key={tag} className={`${b.badge} ${tag === 'Expired' || tag === 'Shortage' ? b.badgeDanger : b.badgeWarn}`}>{tag}</span>)}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        )}
      </>}
    </div>
  );
}
