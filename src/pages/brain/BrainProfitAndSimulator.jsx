import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Calculator, FlaskConical, ShieldAlert } from 'lucide-react';
import { restaurantApiRequest } from '../../services/restaurantApi';
import styles from '../RestaurantApp.module.css';
import b from './Brain.module.css';

const money = v => v === null || v === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(v);

export default function BrainProfitAndSimulator({ token }) {
  const [tab, setTab] = useState('profit');
  const [profit, setProfit] = useState(null);
  const [sims, setSims] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [simForm, setSimForm] = useState({ scenarioType: 'discount', value: 10 });
  const [latestSim, setLatestSim] = useState(null);

  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([
        restaurantApiRequest('/api/restaurant/brain/profit', { token }),
        restaurantApiRequest('/api/restaurant/brain/simulations', { token }),
      ]);
      setProfit(p);
      setSims(s);
      setLatestSim(cur => cur || (s[0] ?? null));
      setError('');
    } catch (err) { setError(err.message); }
  }, [token]);

  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function saveThreshold(productId, variableCostPerUnit, minMarginPercent) {
    setBusy(true);
    try {
      const res = await restaurantApiRequest(`/api/restaurant/brain/profit/product/${productId}`, {
        method: 'PUT', token,
        body: JSON.stringify({
          variableCostPerUnit: Number(variableCostPerUnit) || 0,
          minMarginPercent: minMarginPercent === '' ? null : Number(minMarginPercent),
        }),
      });
      setProfit(res);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function runSim(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await restaurantApiRequest('/api/restaurant/brain/simulations', {
        method: 'POST', token,
        body: JSON.stringify({ scenarioType: simForm.scenarioType, value: Number(simForm.value) }),
      });
      setLatestSim(created);
      setSims(cur => [created, ...cur]);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <div className={b.stack}>
      <div className={b.heroBar}>
        <div className={b.heroTitle}>
          <span className={styles.eyebrow}>PROFITABILITY &amp; FORECASTING</span>
          <h1>Live Profit Guardian &amp; Business Time Machine</h1>
          <p>Real contribution margins per product and order, plus hypothetical decision simulation.</p>
        </div>
        <div className={b.tabs}>
          <button className={`${b.tab} ${tab === 'profit' ? b.tabActive : ''}`} onClick={() => setTab('profit')}><ShieldAlert size={13} /> Profit Guardian</button>
          <button className={`${b.tab} ${tab === 'sim' ? b.tabActive : ''}`} onClick={() => setTab('sim')}><FlaskConical size={13} /> Time Machine</button>
        </div>
      </div>

      {error && <div className={styles.notice} role="alert">{error}</div>}

      {tab === 'profit' && profit && <>
        <div className={b.disclaimer}><AlertTriangle size={13} /> <strong>Guardrail:</strong> {profit.notice} Default threshold: {profit.settings.minMarginPercent}% · Tx fee: {profit.settings.defaultTransactionFeePercent}% · Variable cost: {profit.settings.defaultVariableCostPercent}%.</div>

        {profit.alerts.length > 0 && (
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Active Margin Alerts ({profit.alerts.length})</h2></div></div>
            <div className={b.cardBody}>
              {profit.alerts.slice(0, 10).map((a, i) => (
                <div className={b.recHead} key={i}>
                  <span><strong>{a.title}</strong> — {a.detail}</span>
                  <span className={`${b.badge} ${a.severity === 'High' ? b.badgeDanger : b.badgeWarn}`}>{a.type}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Product Contribution Margin Matrix</h2><p>Edit per-product variable cost or min margin threshold (press Tab / blur to save)</p></div></div>
          <div className={styles.tableWrap}><table className={styles.dataTable}>
            <thead><tr><th>Product</th><th>Price</th><th>Ingredient</th><th>Packaging</th><th>Tx Fee (est)</th><th>Var. Cost</th><th>Margin</th><th>Min %</th></tr></thead>
            <tbody>{profit.products.map(p => (
              <tr key={p.productId}>
                <td><strong>{p.name}</strong></td>
                <td>{money(p.price)}</td>
                <td>{p.hasRecipe ? money(p.ingredientCost) : 'Add recipe'}</td>
                <td>{money(p.packagingCost)}</td>
                <td>{money(p.estimatedTransactionFee)}</td>
                <td><input className={styles.stockInput} type="number" min="0" step="0.5" defaultValue={p.variableCostPerUnit} onBlur={e => saveThreshold(p.productId, e.target.value, p.minMarginPercent ?? '')} disabled={busy} /></td>
                <td>{p.hasRecipe ? <span className={`${b.badge} ${p.contributionMargin < 0 ? b.badgeDanger : p.marginPercent < p.minMarginThreshold ? b.badgeWarn : b.badgeOk}`}>{money(p.contributionMargin)} ({p.marginPercent}%)</span> : '—'}</td>
                <td><input className={styles.stockInput} type="number" min="0" max="99" placeholder={String(profit.settings.minMarginPercent)} defaultValue={p.minMarginPercent ?? ''} onBlur={e => saveThreshold(p.productId, p.variableCostPerUnit, e.target.value)} disabled={busy} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Order-Level Profitability</h2><p>Includes discounts, transaction charges, refunds &amp; recipe costs</p></div></div>
          {profit.orderProfits.length === 0 ? <div className={b.cardBody}><p className={styles.helperText}>No non-cancelled orders recorded yet.</p></div> : (
            <div className={styles.tableWrap}><table className={styles.dataTable}>
              <thead><tr><th>Order</th><th>Branch</th><th>Subtotal</th><th>Discount</th><th>Tx Fee</th><th>Refund</th><th>Contribution</th></tr></thead>
              <tbody>{profit.orderProfits.map(o => (
                <tr key={o.id}>
                  <td><strong>{o.number}</strong></td>
                  <td>{o.branchName}</td>
                  <td>{money(o.subtotal)}</td>
                  <td>{o.discount > 0 ? `${money(o.discount)} (${o.discountPct}%)` : '—'}</td>
                  <td>{money(o.txCharge)}</td>
                  <td>{o.refund > 0 ? money(o.refund) : '—'}</td>
                  <td>{o.contributionMargin !== null ? <span className={`${b.badge} ${o.contributionMargin < 0 ? b.badgeDanger : b.badgeOk}`}>{money(o.contributionMargin)} ({o.marginPercent}%)</span> : <span className={`${b.badge} ${b.badgeMuted}`}>{o.missingRecipes} missing recipe(s)</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
      </>}

      {tab === 'sim' && <>
        <div className={b.disclaimer}><Calculator size={13} /> <strong>Estimate Only:</strong> All Business Time Machine outputs are scenario estimates based on historical data and configurable assumptions — <strong>not guaranteed outcomes</strong>.</div>
        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Run a What-If Simulation</h2></div></div>
          <form className={b.cardBody} onSubmit={runSim}>
            <div className={b.formGrid}>
              <label className={b.field}>Scenario
                <select value={simForm.scenarioType} onChange={e => setSimForm({ ...simForm, scenarioType: e.target.value })}>
                  <option value="discount">Offer X% Discount</option>
                  <option value="new_combo">Launch New Combo (₹ Price)</option>
                  <option value="ingredient_cost">Ingredient Cost Change (±%)</option>
                  <option value="extend_hours">Extend Hours (+h / day)</option>
                  <option value="delivery_charge">Change Delivery Charge (±₹)</option>
                  <option value="new_branch">Open New Branch (% of scale)</option>
                </select>
              </label>
              <label className={b.field}>Parameter value<input type="number" step="1" value={simForm.value} onChange={e => setSimForm({ ...simForm, value: e.target.value })} required /></label>
              <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy}>Simulate Scenario</button>
            </div>
          </form>
        </section>

        {latestSim && (
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>{latestSim.title}</h2><p>{latestSim.results.disclaimer}</p></div><span className={`${b.badge} ${b.badgeInfo}`}>ESTIMATE</span></div>
            <div className={b.cardBody}>
              <div className={b.scenarioGrid}>
                <div className={b.scenarioCard}><span>Worst Case</span><strong>{money(latestSim.results.worstCase.contributionMargin)}</strong><small>Rev {money(latestSim.results.worstCase.revenue)} · Cost {money(latestSim.results.worstCase.cost)}</small></div>
                <div className={b.scenarioCard}><span>Expected Case</span><strong>{money(latestSim.results.expected.contributionMargin)}</strong><small>Rev {money(latestSim.results.expected.revenue)} · Cost {money(latestSim.results.expected.cost)}</small></div>
                <div className={b.scenarioCard}><span>Best Case</span><strong>{money(latestSim.results.bestCase.contributionMargin)}</strong><small>Rev {money(latestSim.results.bestCase.revenue)} · Cost {money(latestSim.results.bestCase.cost)}</small></div>
              </div>
              <div className={b.answerMeta}><strong>Assumptions:</strong> {latestSim.results.assumptions}</div>
              <ul className={b.answerList}>{latestSim.results.risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </div>
          </section>
        )}

        {sims.length > 0 && (
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Saved Scenarios</h2></div></div>
            <div className={styles.tableWrap}><table className={styles.dataTable}>
              <thead><tr><th>Scenario</th><th>Expected Rev</th><th>Expected Margin</th><th>Date</th></tr></thead>
              <tbody>{sims.map(s => (
                <tr key={s.id} onClick={() => setLatestSim(s)} style={{ cursor: 'pointer' }}>
                  <td><strong>{s.title}</strong></td>
                  <td>{money(s.results.expected.revenue)}</td>
                  <td>{money(s.results.expected.contributionMargin)}</td>
                  <td>{new Date(s.createdAtUtc).toLocaleDateString('en-IN')}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        )}
      </>}
    </div>
  );
}
