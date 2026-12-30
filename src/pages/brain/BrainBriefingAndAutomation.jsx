import { useCallback, useEffect, useState } from 'react';
import { Newspaper, Play, RotateCcw, Workflow } from 'lucide-react';
import { restaurantApiRequest } from '../../services/restaurantApi';
import styles from '../RestaurantApp.module.css';
import b from './Brain.module.css';

export default function BrainBriefingAndAutomation({ token }) {
  const [tab, setTab] = useState('briefing');
  const [briefings, setBriefings] = useState([]);
  const [auto, setAuto] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [br, au] = await Promise.all([
        restaurantApiRequest('/api/restaurant/brain/briefing', { token }),
        restaurantApiRequest('/api/restaurant/brain/automations', { token }),
      ]);
      setBriefings(br);
      setAuto(au);
      setError('');
    } catch (err) { setError(err.message); }
  }, [token]);

  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function generateBriefing(language) {
    setBusy(true);
    setError('');
    try {
      const saved = await restaurantApiRequest('/api/restaurant/brain/briefing/generate', {
        method: 'POST', token, body: JSON.stringify({ language }),
      });
      setBriefings(cur => [saved, ...cur.filter(x => x.id !== saved.id)]);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function addRule(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await restaurantApiRequest('/api/restaurant/brain/automations', {
        method: 'POST', token,
        body: JSON.stringify({
          name: form.get('name'),
          triggerEvent: form.get('triggerEvent'),
          actionType: form.get('actionType'),
          requiredRole: form.get('requiredRole'),
          requiresApproval: form.get('requiresApproval') === 'on',
        }),
      });
      e.currentTarget.reset();
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function toggleRule(rule) {
    setBusy(true);
    try {
      await restaurantApiRequest(`/api/restaurant/brain/automations/${rule.id}`, {
        method: 'PATCH', token, body: JSON.stringify({ isEnabled: !rule.isEnabled }),
      });
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function runAllRules() {
    setBusy(true);
    setError('');
    try {
      await restaurantApiRequest('/api/restaurant/brain/automations/run', { method: 'POST', token });
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function rollbackLog(id) {
    setBusy(true);
    try {
      await restaurantApiRequest(`/api/restaurant/brain/automations/logs/${id}/rollback`, {
        method: 'POST', token, body: JSON.stringify({ note: 'Rolled back manually by owner' }),
      });
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const latest = briefings[0];

  return (
    <div className={b.stack}>
      <div className={b.heroBar}>
        <div className={b.heroTitle}>
          <span className={styles.eyebrow}>REPORTS &amp; WORKFLOWS</span>
          <h1>AI Daily Briefing &amp; Automation Engine</h1>
          <p>Bilingual Hindi/English daily business digests and configurable IF/THEN workflows with execution history &amp; rollback.</p>
        </div>
        <div className={b.tabs}>
          <button className={`${b.tab} ${tab === 'briefing' ? b.tabActive : ''}`} onClick={() => setTab('briefing')}><Newspaper size={13} /> Daily Briefing</button>
          <button className={`${b.tab} ${tab === 'automation' ? b.tabActive : ''}`} onClick={() => setTab('automation')}><Workflow size={13} /> Automations</button>
        </div>
      </div>

      {error && <div className={styles.notice} role="alert">{error}</div>}

      {tab === 'briefing' && <>
        <div className={b.heroActions}>
          <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={() => generateBriefing('both')}>Generate Hindi + English Briefing</button>
          <button className={b.inlineBtn} disabled={busy} onClick={() => generateBriefing('hi')}>Hindi Only</button>
          <button className={b.inlineBtn} disabled={busy} onClick={() => generateBriefing('en')}>English Only</button>
        </div>

        {latest ? (
          <div className={b.twoCol}>
            {(latest.language === 'both' || latest.language === 'en') && (
              <section className={b.card}>
                <div className={b.cardHeader}><div><h2>English Briefing ({latest.date})</h2><p>{latest.summary.english.headline}</p></div><span className={`${b.badge} ${b.badgeInfo}`}>EN</span></div>
                <div className={b.cardBody}><ul className={b.answerList}>{latest.summary.english.points.map((pt, i) => <li key={i}>{pt}</li>)}</ul></div>
              </section>
            )}
            {(latest.language === 'both' || latest.language === 'hi') && (
              <section className={b.card}>
                <div className={b.cardHeader}><div><h2>Hindi Briefing ({latest.date})</h2><p>{latest.summary.hindi.headline}</p></div><span className={`${b.badge} ${b.badgeOk}`}>HI</span></div>
                <div className={b.cardBody}><ul className={b.answerList}>{latest.summary.hindi.points.map((pt, i) => <li key={i}>{pt}</li>)}</ul></div>
              </section>
            )}
          </div>
        ) : (
          <section className={b.card}><div className={b.cardBody}><p className={styles.helperText}>No daily briefings generated yet. Click above to compile today’s real data summary.</p></div></section>
        )}
      </>}

      {tab === 'automation' && auto && <>
        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Create IF / THEN Automation Rule</h2><p>Every rule has configurable approval, role &amp; execution history</p></div><button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} disabled={busy} onClick={runAllRules}><Play size={13} /> Evaluate Rules Now</button></div>
          <form className={b.cardBody} onSubmit={addRule}>
            <div className={b.formGrid}>
              <label className={b.field}>Rule name<input name="name" required placeholder="e.g. Auto low-stock purchase draft" /></label>
              <label className={b.field}>IF (Trigger)<select name="triggerEvent">{auto.triggers.map(t => <option key={t} value={t}>{t.replaceAll('_', ' ')}</option>)}</select></label>
              <label className={b.field}>THEN (Action)<select name="actionType">{auto.actions.map(a => <option key={a} value={a}>{a.replaceAll('_', ' ')}</option>)}</select></label>
              <label className={b.field}>Required role<select name="requiredRole"><option>Owner</option><option>Branch Manager</option><option>Cashier</option></select></label>
            </div>
            <label className={styles.checkLabel}><input name="requiresApproval" type="checkbox" defaultChecked /> Require owner approval before executing side effects</label>
            <button className={`${b.inlineBtn} ${b.inlineBtnPrimary}`} type="submit" disabled={busy}>Add automation rule</button>
          </form>
        </section>

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Configured Rules ({auto.rules.length})</h2></div></div>
          {auto.rules.length === 0 ? <div className={b.cardBody}><p className={styles.helperText}>No automation rules configured yet.</p></div> : (
            <div className={styles.tableWrap}><table className={styles.dataTable}>
              <thead><tr><th>Rule</th><th>IF → THEN</th><th>Role</th><th>Approval</th><th>Status</th></tr></thead>
              <tbody>{auto.rules.map(r => (
                <tr key={r.id}>
                  <td><strong>{r.name}</strong></td>
                  <td>{r.triggerEvent} → {r.actionType}</td>
                  <td>{r.requiredRole}</td>
                  <td>{r.requiresApproval ? 'Required' : 'Auto'}</td>
                  <td><button className={`${b.badge} ${r.isEnabled ? b.badgeOk : b.badgeMuted}`} onClick={() => toggleRule(r)} style={{ border: 0, cursor: 'pointer' }}>{r.isEnabled ? 'Enabled' : 'Paused'}</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>

        <section className={b.card}>
          <div className={b.cardHeader}><div><h2>Execution History &amp; Rollback</h2></div></div>
          {auto.logs.length === 0 ? <div className={b.cardBody}><p className={styles.helperText}>No executions yet.</p></div> : (
            <div className={styles.tableWrap}><table className={styles.dataTable}>
              <thead><tr><th>Rule / Trigger</th><th>Status</th><th>Summary</th><th>Time</th><th>Action</th></tr></thead>
              <tbody>{auto.logs.map(l => (
                <tr key={l.id}>
                  <td><strong>{l.ruleName || l.triggerEvent}</strong></td>
                  <td><span className={`${b.badge} ${l.status === 'Executed' ? b.badgeOk : l.status === 'Rolled Back' ? b.badgeMuted : l.status === 'Failed' ? b.badgeDanger : b.badgeWarn}`}>{l.status}</span></td>
                  <td>{l.summary}{l.rollbackNote ? ` (${l.rollbackNote})` : ''}</td>
                  <td>{new Date(l.executedAtUtc).toLocaleString('en-IN')}</td>
                  <td>{l.status !== 'Rolled Back' && <button className={b.inlineBtn} disabled={busy} onClick={() => rollbackLog(l.id)}><RotateCcw size={11} /> Rollback</button>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
      </>}
    </div>
  );
}
