import { useCallback, useEffect, useState } from 'react';
import { Award, Clock3 } from 'lucide-react';
import { restaurantApiRequest } from '../../services/restaurantApi';
import styles from '../RestaurantApp.module.css';
import b from './Brain.module.css';

export default function BrainTasteAndPromise({ token }) {
  const [tab, setTab] = useState('taste');
  const [taste, setTaste] = useState(null);
  const [promise, setPromise] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [t, p] = await Promise.all([
        restaurantApiRequest('/api/restaurant/brain/taste', { token }),
        restaurantApiRequest('/api/restaurant/brain/promise', { token }),
      ]);
      setTaste(t);
      setPromise(p);
      setError('');
    } catch (err) { setError(err.message); }
  }, [token]);

  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function saveStandard(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await restaurantApiRequest(`/api/restaurant/brain/taste/recipe/${editing.productId}`, {
        method: 'PUT', token,
        body: JSON.stringify({
          portionSize: editing.portionSize || '',
          prepInstructions: editing.prepInstructions || '',
          qualityChecklist: editing.qualityChecklist || '',
          prepMinutes: Number(editing.prepMinutes) || 12,
          complexity: editing.complexity || 'Medium',
          kitchenStation: editing.kitchenStation || 'Main Kitchen',
        }),
      });
      setTaste(res);
      setEditing(null);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function logDeviation(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const res = await restaurantApiRequest('/api/restaurant/brain/taste/deviations', {
        method: 'POST', token,
        body: JSON.stringify({
          branchId: form.get('branchId'),
          productId: form.get('productId'),
          deviationType: form.get('deviationType'),
          expectedValue: form.get('expectedValue'),
          actualValue: form.get('actualValue'),
          severity: form.get('severity'),
          checklistPassed: form.get('checklistPassed') === 'on',
          notes: form.get('notes'),
        }),
      });
      setTaste(res);
      e.currentTarget.reset();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <div className={b.stack}>
      <div className={b.heroBar}>
        <div className={b.heroTitle}>
          <span className={styles.eyebrow}>QUALITY &amp; KITCHEN SPEED</span>
          <h1>Taste Consistency &amp; Promise Engine</h1>
          <p>Standardize dish recipes across branches and track realistic ETA accuracy.</p>
        </div>
        <div className={b.tabs}>
          <button className={`${b.tab} ${tab === 'taste' ? b.tabActive : ''}`} onClick={() => setTab('taste')}><Award size={13} /> Taste Consistency</button>
          <button className={`${b.tab} ${tab === 'promise' ? b.tabActive : ''}`} onClick={() => setTab('promise')}><Clock3 size={13} /> Promise Engine (ETA)</button>
        </div>
      </div>

      {error && <div className={styles.notice} role="alert">{error}</div>}

      {tab === 'taste' && taste && <>
        {editing && (
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Standardize: {editing.name} (v{editing.recipeVersion} → v{editing.recipeVersion + 1})</h2></div></div>
            <form className={b.cardBody} onSubmit={saveStandard}>
              <div className={b.formGrid}>
                <label className={b.field}>Portion size<input value={editing.portionSize || ''} onChange={e => setEditing({ ...editing, portionSize: e.target.value })} placeholder="e.g. 320g bowl" /></label>
                <label className={b.field}>Std. prep minutes<input type="number" min="1" max="240" value={editing.prepMinutes} onChange={e => setEditing({ ...editing, prepMinutes: e.target.value })} /></label>
                <label className={b.field}>Complexity<select value={editing.complexity} onChange={e => setEditing({ ...editing, complexity: e.target.value })}><option>Low</option><option>Medium</option><option>High</option></select></label>
                <label className={b.field}>Kitchen station<input value={editing.kitchenStation || ''} onChange={e => setEditing({ ...editing, kitchenStation: e.target.value })} /></label>
              </div>
              <label className={b.field}>Preparation instructions<textarea value={editing.prepInstructions || ''} onChange={e => setEditing({ ...editing, prepInstructions: e.target.value })} placeholder="Step-by-step cooking standard..." /></label>
              <label className={b.field}>Quality checklist<textarea value={editing.qualityChecklist || ''} onChange={e => setEditing({ ...editing, qualityChecklist: e.target.value })} placeholder="Temp, garnish, spice balance, plating..." /></label>
              <div className={b.heroActions}>
                <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy}>Save new recipe version</button>
                <button className={b.inlineBtn} type="button" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </form>
          </section>
        )}

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Centralized Dish Standards</h2></div></div>
          <div className={styles.tableWrap}><table className={styles.dataTable}>
            <thead><tr><th>Dish</th><th>Version</th><th>Portion</th><th>Prep / Station</th><th>Std Cost</th><th>Action</th></tr></thead>
            <tbody>{taste.products.map(p => (
              <tr key={p.productId}>
                <td><strong>{p.name}</strong></td>
                <td><span className={`${b.badge} ${b.badgeInfo}`}>v{p.recipeVersion}</span></td>
                <td>{p.portionSize || '—'}</td>
                <td>{p.prepMinutes}m · {p.kitchenStation} ({p.complexity})</td>
                <td>{p.hasRecipe ? `₹${p.ingredientCost}` : 'No recipe'}</td>
                <td><button className={b.inlineBtn} onClick={() => setEditing({ ...p })}>Edit standard</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>

        <div className={b.twoCol}>
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Log Quality / Recipe Check</h2></div></div>
            <form className={b.cardBody} onSubmit={logDeviation}>
              <div className={b.formGrid}>
                <label className={b.field}>Branch<select name="branchId" required>{taste.branches.map(br => <option key={br.id} value={br.id}>{br.name}</option>)}</select></label>
                <label className={b.field}>Dish<select name="productId" required>{taste.products.map(p => <option key={p.productId} value={p.productId}>{p.name}</option>)}</select></label>
                <label className={b.field}>Type<select name="deviationType"><option>Ingredient-variance</option><option>Portion-mismatch</option><option>Prep-time</option><option>Quality-checklist</option><option>Taste-feedback</option></select></label>
                <label className={b.field}>Severity<select name="severity"><option>Low</option><option>Medium</option><option>High</option></select></label>
                <label className={b.field}>Expected<input name="expectedValue" placeholder="e.g. 320g" /></label>
                <label className={b.field}>Actual<input name="actualValue" placeholder="e.g. 280g" /></label>
              </div>
              <label className={styles.checkLabel}><input name="checklistPassed" type="checkbox" defaultChecked /> Quality checklist passed</label>
              <label className={b.field}>Notes<input name="notes" maxLength="300" /></label>
              <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy || !taste.branches.length || !taste.products.length}>Record check</button>
            </form>
          </section>

          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Branch Consistency Report</h2></div></div>
            <div className={styles.tableWrap}><table className={styles.dataTable}>
              <thead><tr><th>Branch</th><th>Checks</th><th>Pass Rate</th><th>High Issues</th></tr></thead>
              <tbody>{taste.branchReport.map(r => (
                <tr key={r.branchId}>
                  <td><strong>{r.branchName}</strong></td>
                  <td>{r.totalChecks}</td>
                  <td>{r.checklistPassRate !== null ? `${r.checklistPassRate}%` : '—'}</td>
                  <td>{r.highSeverity}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        </div>
      </>}

      {tab === 'promise' && promise && <>
        <div className={b.kpiGrid}>
          <div className={b.kpi}><span>Station Capacity</span><strong>{promise.settings.kitchenStationCapacity}</strong><small>Simultaneous tickets</small></div>
          <div className={b.kpi}><span>Active Staff</span><strong>{promise.settings.activeKitchenStaff}</strong><small>Configurable in Control Center</small></div>
          <div className={b.kpi}><span>Branches Tracked</span><strong>{promise.metrics.length}</strong><small>Live queue adjusted</small></div>
        </div>
        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>ETA Prediction Accuracy by Branch</h2><p>Automatically recorded when orders move Pending → Preparing → Ready</p></div></div>
          <div className={styles.tableWrap}><table className={styles.dataTable}>
            <thead><tr><th>Branch</th><th>Active Queue</th><th>Measured</th><th>On-Time</th><th>Avg Promised</th><th>Avg Actual</th><th>Accuracy</th></tr></thead>
            <tbody>{promise.metrics.map(m => (
              <tr key={m.branchId}>
                <td><strong>{m.branchName}</strong></td>
                <td>{m.activeQueue}</td>
                <td>{m.measuredOrders}</td>
                <td>{m.onTimeOrders}</td>
                <td>{m.avgPromisedMinutes !== null ? `${m.avgPromisedMinutes}m` : '—'}</td>
                <td>{m.avgActualMinutes !== null ? `${m.avgActualMinutes}m` : '—'}</td>
                <td>{m.accuracyPercent !== null ? <span className={`${b.badge} ${m.accuracyPercent >= 80 ? b.badgeOk : b.badgeWarn}`}>{m.accuracyPercent}%</span> : 'No data yet'}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      </>}
    </div>
  );
}
