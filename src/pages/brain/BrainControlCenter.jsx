import { useCallback, useEffect, useState } from 'react';
import { Brain, CheckCircle2, RefreshCw, Send, Settings, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { restaurantApiRequest } from '../../services/restaurantApi';
import styles from '../RestaurantApp.module.css';
import b from './Brain.module.css';

const money = v => v === null || v === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(v);

const SAMPLE_QUESTIONS = [
  'Aaj kis branch ka profit sabse zyada hai?',
  'Kal kitna stock purchase karna chahiye?',
  'Kaunse products ka margin kam ho raha hai?',
  'Pichhle mahine ke comparison mein sales kyu kam hui?',
  'Kaunsi branch mein food wastage zyada hai?',
  'Mere business ke liye aaj ke top 5 improvement suggestions kya hain?',
];

export default function BrainControlCenter({ token, onNavigate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await restaurantApiRequest('/api/restaurant/brain/control-center', { token });
      setData(res);
      setSettingsDraft(res.settings);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [token]);

  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function toggleAi(enabled) {
    setBusy(true);
    try {
      await restaurantApiRequest('/api/restaurant/brain/settings', {
        method: 'PUT', token, body: JSON.stringify({ aiEnabled: enabled }),
      });
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function saveSettings(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await restaurantApiRequest('/api/restaurant/brain/settings', {
        method: 'PUT', token,
        body: JSON.stringify({
          ...settingsDraft,
          minMarginPercent: Number(settingsDraft.minMarginPercent),
          defaultTransactionFeePercent: Number(settingsDraft.defaultTransactionFeePercent),
          defaultVariableCostPercent: Number(settingsDraft.defaultVariableCostPercent),
          maxAutoCompensation: Number(settingsDraft.maxAutoCompensation),
          briefingHour: Number(settingsDraft.briefingHour),
          kitchenStationCapacity: Number(settingsDraft.kitchenStationCapacity),
          activeKitchenStaff: Number(settingsDraft.activeKitchenStaff),
        }),
      });
      setShowSettings(false);
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function askBrain(qText) {
    const q = (qText ?? question).trim();
    if (!q) return;
    setBusy(true);
    setError('');
    try {
      const res = await restaurantApiRequest('/api/restaurant/brain/ask', {
        method: 'POST', token, body: JSON.stringify({ question: q }),
      });
      setAnswer(res);
      setQuestion(q);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function scanInsights() {
    setBusy(true);
    setError('');
    try {
      await restaurantApiRequest('/api/restaurant/brain/recommendations/generate', { method: 'POST', token });
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function updateRec(id, status, outcomeAchieved) {
    setBusy(true);
    try {
      await restaurantApiRequest(`/api/restaurant/brain/recommendations/${id}`, {
        method: 'PATCH', token,
        body: JSON.stringify({ status, ...(typeof outcomeAchieved === 'boolean' ? { outcomeAchieved } : {}) }),
      });
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (!data && !error) return <section className={styles.panel}><div className={b.cardBody}>Loading Restaurant Brain Control Center…</div></section>;

  const maxTrend = Math.max(1, ...(data?.revenueTrend7d || []).map(x => x.revenue));
  const maxChart = Math.max(1, ...(answer?.chart || []).map(x => Math.abs(x.value)));

  return (
    <div className={b.stack}>
      <div className={b.heroBar}>
        <div className={b.heroTitle}>
          <span className={styles.eyebrow}>RESTAURANT AUTOPILOT AI</span>
          <h1>Restaurant Brain — Control Center</h1>
          <p>Real authorized data across POS, recipes, inventory, kitchen, customers &amp; branches. Freshness: {data ? new Date(data.dataFreshnessUtc).toLocaleTimeString('en-IN') : '—'}</p>
        </div>
        <div className={b.heroActions}>
          <button className={b.inlineBtn} onClick={() => setShowSettings(v => !v)}><Settings size={14} /> AI Guardrails</button>
          <button className={`${b.inlineBtn} ${data?.aiEnabled ? b.inlineBtnDanger : b.inlineBtnPrimary}`} disabled={busy} onClick={() => toggleAi(!data?.aiEnabled)}>
            {data?.aiEnabled ? 'Disable AI' : 'Enable AI'}
          </button>
          {data?.aiEnabled && <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={scanInsights}><Sparkles size={14} /> Scan Insights</button>}
          <button className={b.inlineBtn} onClick={load}><RefreshCw size={14} /></button>
        </div>
      </div>

      {error && <div className={styles.notice} role="alert">{error}</div>}

      {!data?.aiEnabled && (
        <div className={b.disclaimer}>
          <strong>Restaurant Brain AI is currently disabled.</strong> You can inspect dashboards and configure rules at any time. Enable AI above to activate natural-language Hindi/English Q&amp;A, insight scanning, and automation runs.
        </div>
      )}

      {showSettings && settingsDraft && (
        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>AI Guardrails &amp; Configuration</h2><p>Controls thresholds, approval limits, kitchen capacity &amp; privacy consent.</p></div></div>
          <form className={b.cardBody} onSubmit={saveSettings}>
            <div className={b.formGrid}>
              <label className={b.field}>Min margin threshold (%)<input type="number" min="0" max="99" step="0.5" value={settingsDraft.minMarginPercent} onChange={e => setSettingsDraft({ ...settingsDraft, minMarginPercent: e.target.value })} /></label>
              <label className={b.field}>Default tx charge (%)<input type="number" min="0" max="25" step="0.1" value={settingsDraft.defaultTransactionFeePercent} onChange={e => setSettingsDraft({ ...settingsDraft, defaultTransactionFeePercent: e.target.value })} /></label>
              <label className={b.field}>Est. variable cost (%)<input type="number" min="0" max="60" step="0.5" value={settingsDraft.defaultVariableCostPercent} onChange={e => setSettingsDraft({ ...settingsDraft, defaultVariableCostPercent: e.target.value })} /></label>
              <label className={b.field}>Max auto compensation (₹)<input type="number" min="0" step="10" value={settingsDraft.maxAutoCompensation} onChange={e => setSettingsDraft({ ...settingsDraft, maxAutoCompensation: e.target.value })} /></label>
              <label className={b.field}>Kitchen station capacity<input type="number" min="1" max="50" value={settingsDraft.kitchenStationCapacity} onChange={e => setSettingsDraft({ ...settingsDraft, kitchenStationCapacity: e.target.value })} /></label>
              <label className={b.field}>Active kitchen staff<input type="number" min="1" max="100" value={settingsDraft.activeKitchenStaff} onChange={e => setSettingsDraft({ ...settingsDraft, activeKitchenStaff: e.target.value })} /></label>
              <label className={b.field}>Briefing language<select value={settingsDraft.briefingLanguage} onChange={e => setSettingsDraft({ ...settingsDraft, briefingLanguage: e.target.value })}><option value="both">Hindi + English</option><option value="hi">Hindi</option><option value="en">English</option></select></label>
              <label className={b.field}>Briefing hour (0-23)<input type="number" min="0" max="23" value={settingsDraft.briefingHour} onChange={e => setSettingsDraft({ ...settingsDraft, briefingHour: e.target.value })} /></label>
            </div>
            <label className={styles.checkLabel}><input type="checkbox" checked={settingsDraft.dataSharingConsent} onChange={e => setSettingsDraft({ ...settingsDraft, dataSharingConsent: e.target.checked })} /> Opt in to anonymized shared intelligence training (OFF by default — private restaurant data is never shared without consent).</label>
            <div className={b.heroActions}>
              <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy}>Save guardrails</button>
              <button className={b.inlineBtn} type="button" onClick={() => setShowSettings(false)}>Cancel</button>
            </div>
          </form>
        </section>
      )}

      {data && <>
        <div className={b.kpiGrid}>
          <div className={b.kpi}><span>Business Health</span><strong>{data.scores.businessHealthScore ?? '—'}{data.scores.businessHealthScore !== null ? '/100' : ''}</strong><small>{data.dataCoverage.orders30Days} orders (30d)</small></div>
          <div className={b.kpi}><span>Revenue (30d)</span><strong>{money(data.totals.revenue30)}</strong><small>{data.dataCoverage.branches} branch(es)</small></div>
          <div className={b.kpi}><span>Avg Margin</span><strong>{data.scores.avgMarginPercent !== null ? `${data.scores.avgMarginPercent}%` : '—'}</strong><small>{data.dataCoverage.recipesConfigured}/{data.dataCoverage.products} recipes added</small></div>
          <div className={b.kpi}><span>Inventory Health</span><strong>{data.scores.inventoryHealth ?? '—'}{data.scores.inventoryHealth !== null ? '/100' : ''}</strong><small>{data.dataCoverage.trackedIngredients} tracked items</small></div>
          <div className={b.kpi}><span>Wastage (30d)</span><strong>{money(data.totals.wastage30)}</strong><small>Potential save: {money(data.totals.potentialSavings)}</small></div>
          <div className={b.kpi}><span>Kitchen Efficiency</span><strong>{data.scores.kitchenEfficiency !== null ? `${data.scores.kitchenEfficiency}%` : '—'}</strong><small>On-time vs promised ETA</small></div>
          <div className={b.kpi}><span>Customer Retention</span><strong>{data.scores.customerRetentionRate !== null ? `${data.scores.customerRetentionRate}%` : '—'}</strong><small>Repeat consented orders</small></div>
          <div className={b.kpi}><span>Automations / Alerts</span><strong>{data.totals.approvedAutomations} / {data.totals.openRecoveries}</strong><small>Active rules / open recoveries</small></div>
        </div>

        {/* FEATURE 1: RESTAURANT BRAIN NLQ */}
        <section className={b.card}>
          <div className={b.cardHeader}>
            <div><h2><Brain size={15} /> Ask Restaurant Brain (Hindi &amp; English)</h2><p>Answers strictly from your authorized database with explainable math, confidence, and zero fabricated numbers.</p></div>
            <span className={`${b.badge} ${b.badgeInfo}`}><ShieldCheck size={12} /> Explainable SQL</span>
          </div>
          <div className={b.cardBody}>
            <form className={b.askForm} onSubmit={e => { e.preventDefault(); askBrain(); }}>
              <input className={b.askInput} placeholder="Ask in Hindi or English… e.g. Aaj kis branch ka profit sabse zyada hai?" value={question} onChange={e => setQuestion(e.target.value)} />
              <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy || !data.aiEnabled}><Send size={13} /> Ask</button>
            </form>
            <div className={b.chipRow}>
              {SAMPLE_QUESTIONS.map(q => <button type="button" className={b.chip} key={q} disabled={!data.aiEnabled} onClick={() => askBrain(q)}>{q}</button>)}
            </div>
            {answer && (
              <div className={b.answerBox}>
                <div className={b.recHead}>
                  <p className={b.answerSummary}>{answer.summary}</p>
                  <div className={b.chipRow}>
                    <span className={`${b.badge} ${answer.dataStatus === 'real' ? b.badgeOk : b.badgeWarn}`}>{answer.dataStatus === 'real' ? 'Verified data' : 'Insufficient data'}</span>
                    <span className={`${b.badge} ${b.badgeInfo}`}>Confidence: {answer.confidence}</span>
                  </div>
                </div>
                {answer.chart?.length > 0 && (
                  <div className={b.barChart}>
                    {answer.chart.map(row => (
                      <div className={b.barRow} key={row.label}>
                        <span className={b.barLabel}>{row.label}</span>
                        <div className={b.barTrack}><div className={b.barFill} style={{ width: `${Math.max(4, (Math.abs(row.value) / maxChart) * 100)}%` }} /></div>
                        <span className={b.barVal}>{row.unit === 'INR' ? money(row.value) : `${row.value} ${row.unit}`}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className={b.answerMeta}><strong>Calculation:</strong> {answer.explanation} · Freshness: {new Date(answer.dataFreshnessUtc).toLocaleTimeString('en-IN')}</div>
                {answer.recommendations?.length > 0 && <ul className={b.answerList}>{answer.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ul>}
              </div>
            )}
          </div>
        </section>

        <div className={b.twoCol}>
          {/* 7-day trend */}
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>7-Day Revenue Trend</h2><p>Actual non-cancelled orders across all branches</p></div></div>
            <div className={b.cardBody}>
              <div className={b.barChart}>
                {data.revenueTrend7d.map(day => (
                  <div className={b.barRow} key={day.day}>
                    <span className={b.barLabel}>{day.day.slice(5)}</span>
                    <div className={b.barTrack}><div className={`${b.barFill} ${b.barFillGreen}`} style={{ width: `${day.revenue > 0 ? Math.max(4, (day.revenue / maxTrend) * 100) : 0}%` }} /></div>
                    <span className={b.barVal}>{money(day.revenue)}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Quick Jump Modules */}
          <section className={b.card}>
            <div className={b.cardHeader}><div><h2>Branch Scores &amp; Modules</h2><p>Jump directly to any intelligence module</p></div></div>
            <div className={b.cardBody}>
              <div className={b.chipRow}>
                <button className={b.chip} onClick={() => onNavigate('profit')}>Live Profit Guardian &amp; Time Machine</button>
                <button className={b.chip} onClick={() => onNavigate('rescue')}>Food Rescue Intelligence</button>
                <button className={b.chip} onClick={() => onNavigate('taste')}>Taste Consistency &amp; Promise ETA</button>
                <button className={b.chip} onClick={() => onNavigate('customers')}>Customer Taste DNA &amp; Recovery</button>
                <button className={b.chip} onClick={() => onNavigate('automation')}>Daily Briefing &amp; Automations</button>
              </div>
              {data.branches.length > 0 ? (
                <div className={styles.tableWrap}><table className={styles.dataTable}>
                  <thead><tr><th>Branch</th><th>Rev 30d</th><th>Margin</th><th>Waste</th><th>Score</th></tr></thead>
                  <tbody>{data.branches.map(br => (
                    <tr key={br.id}>
                      <td><strong>{br.name}</strong></td>
                      <td>{money(br.revenue30)}</td>
                      <td>{br.marginPercent30 !== null ? `${br.marginPercent30}%` : '—'}</td>
                      <td>{money(br.wastage30)}</td>
                      <td>{br.performanceScore !== null ? `${br.performanceScore}/100` : 'No data'}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              ) : <p className={styles.helperText}>Add branches first to compare branch scores.</p>}
            </div>
          </section>
        </div>

        {/* FEATURE 11 & 12: Explainable Recommendations & Outcome Learning */}
        <section className={b.card}>
          <div className={b.cardHeader}>
            <div><h2>Explainable AI Recommendations &amp; Outcome Tracking</h2><p>{data.totals.outcomesAchieved}/{data.totals.outcomesTracked} tracked outcomes achieved · Realized savings: {money(data.totals.realizedSavings)}</p></div>
          </div>
          <div className={b.cardBody}>
            {data.recommendations.length === 0 ? (
              <p className={styles.helperText}>No recommendations yet. Add orders, recipes, or stock records and click <strong>Scan Insights</strong>.</p>
            ) : data.recommendations.map(rec => (
              <div className={b.recCard} key={rec.id}>
                <div className={b.recHead}>
                  <strong>{rec.title}</strong>
                  <div className={b.chipRow}>
                    <span className={`${b.badge} ${b.badgeInfo}`}>{rec.module}</span>
                    <span className={`${b.badge} ${b.badgeMuted}`}>Confidence: {rec.confidence}</span>
                    <span className={`${b.badge} ${rec.status === 'Approved' || rec.status === 'Applied' ? b.badgeOk : rec.status === 'Rejected' ? b.badgeDanger : b.badgeWarn}`}>{rec.status}</span>
                  </div>
                </div>
                <div className={b.recGrid}>
                  <div><b>What happened</b>{rec.whatHappened}</div>
                  <div><b>Why it happened</b>{rec.whyItHappened}</div>
                  <div><b>Recommended action</b>{rec.recommendedAction}</div>
                  <div><b>Est. impact &amp; approver</b>{rec.estimatedImpact !== null ? money(rec.estimatedImpact) : 'Not estimated'} · {rec.approverRole}</div>
                  <div><b>Assumptions</b>{rec.assumptions || '—'}</div>
                  <div><b>Risks</b>{rec.risks || '—'}</div>
                </div>
                <div className={b.recActions}>
                  {rec.status === 'Pending' && <>
                    <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={() => updateRec(rec.id, 'Approved')}><CheckCircle2 size={12} /> Approve</button>
                    <button className={`${b.inlineBtn} ${b.inlineBtnDanger}`} disabled={busy} onClick={() => updateRec(rec.id, 'Rejected')}><XCircle size={12} /> Reject</button>
                  </>}
                  {rec.status === 'Approved' && <>
                    <button className={b.inlineBtn} disabled={busy} onClick={() => updateRec(rec.id, 'Applied', true)}>Outcome Achieved</button>
                    <button className={b.inlineBtn} disabled={busy} onClick={() => updateRec(rec.id, 'Applied', false)}>Outcome Not Met</button>
                  </>}
                  {rec.outcomeAchieved !== null && <span className={`${b.badge} ${rec.outcomeAchieved ? b.badgeOk : b.badgeWarn}`}>Outcome: {rec.outcomeAchieved ? 'Achieved' : 'Missed'}</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      </>}
    </div>
  );
}
