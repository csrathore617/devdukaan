import { useEffect, useState } from 'react';
import { restaurantApiRequest } from '../services/restaurantApi';
import styles from './RestaurantApp.module.css';

const emptyBranch = { name: '', address: '' };

export default function RestaurantBranches({ token }) {
  const [branches, setBranches] = useState([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [form, setForm] = useState(emptyBranch);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      restaurantApiRequest('/api/restaurant/branches', { token }),
      restaurantApiRequest('/api/restaurant/settings', { token }),
    ])
      .then(([list, settings]) => {
        if (!active) return;
        setBranches(list);
        setAiEnabled(settings.aiEnabled);
        setLoaded(true);
      })
      .catch(requestError => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  async function run(action) {
    setSaving(true);
    setError('');
    try {
      await action();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function addBranch(event) {
    event.preventDefault();
    run(async () => {
      const branch = await restaurantApiRequest('/api/restaurant/branches', {
        method: 'POST',
        token,
        body: JSON.stringify({ ...form, isActive: true }),
      });
      setBranches(current => [...current, branch].sort((a, b) => a.name.localeCompare(b.name)));
      setForm(emptyBranch);
    });
  }

  function toggleBranch(branch) {
    run(async () => {
      const updated = await restaurantApiRequest(`/api/restaurant/branches/${branch.id}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({ name: branch.name, address: branch.address, isActive: !branch.isActive }),
      });
      setBranches(current => current.map(item => item.id === updated.id ? updated : item));
    });
  }

  function toggleAi() {
    run(async () => {
      const settings = await restaurantApiRequest('/api/restaurant/settings', {
        method: 'PUT',
        token,
        body: JSON.stringify({ aiEnabled: !aiEnabled }),
      });
      setAiEnabled(settings.aiEnabled);
    });
  }

  return (
    <>
      <div className={styles.pageHeading}>
        <div><span className={styles.eyebrow}>MULTI-BRANCH</span><h1>Branches</h1><p>Branches are saved on the server, not only on this device.</p></div>
      </div>
      {error && <div className={styles.notice} role="alert">{error}</div>}
      {loading && <section className={styles.panel}><p>Loading branches…</p></section>}
      {loaded && <>
        <section className={styles.panel}>
          <form className={styles.form} onSubmit={addBranch}>
            <div className={styles.formRow}>
              <label>Branch name<input value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} required maxLength="120" /></label>
              <label>Address<input value={form.address} onChange={event => setForm({ ...form, address: event.target.value })} maxLength="300" /></label>
            </div>
            <button className={styles.primaryButton} type="submit" disabled={saving}>Add branch</button>
          </form>
        </section>
        <section className={styles.panel}>
          {branches.length ? <div className={styles.tableWrap}><table className={styles.dataTable}>
            <thead><tr><th>Branch</th><th>Address</th><th>Status</th></tr></thead>
            <tbody>{branches.map(branch => <tr key={branch.id}>
              <td><strong>{branch.name}</strong></td>
              <td>{branch.address || '—'}</td>
              <td><button className={`${styles.availability} ${branch.isActive ? styles.available : styles.unavailable}`} onClick={() => toggleBranch(branch)} disabled={saving}>{branch.isActive ? 'Active' : 'Inactive'}</button></td>
            </tr>)}</tbody>
          </table></div> : <p className={styles.emptyState}>No branches yet. Add your first branch above.</p>}
        </section>
        <section className={`${styles.panel} ${styles.togglePanel}`}>
          <label className={styles.checkLabel}><input type="checkbox" checked={aiEnabled} onChange={toggleAi} disabled={saving} /> Enable Restaurant Brain AI features</label>
          <p className={styles.helperText}>Controls natural-language business Q&amp;A, insight scanning, and automation rules in Control Center.</p>
        </section>
      </>}
    </>
  );
}
