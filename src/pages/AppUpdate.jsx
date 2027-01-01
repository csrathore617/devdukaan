/* global __APP_VERSION_CODE__ */
import { useEffect, useState } from 'react';
import { registerPlugin } from '@capacitor/core';
import styles from './AppUpdate.module.css';

// Android app only: offers a newer version when the website has one.
const Updater = registerPlugin('AppUpdate');
const SOURCE = 'https://devdukaan.in/downloads';

export default function AppUpdate() {
  const [latest, setLatest] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const check = () => fetch(`${SOURCE}/version.json?t=${Date.now()}`)
      .then(response => (response.ok ? response.json() : null))
      .then(data => { if (active && data?.versionCode > __APP_VERSION_CODE__) setLatest(data); })
      .catch(() => {}); // Offline or not published: nothing to offer.
    // Also when the app comes back to the front, as it can stay open for days.
    const resume = () => { if (document.visibilityState === 'visible') check(); };
    check();
    document.addEventListener('visibilitychange', resume);
    return () => { active = false; document.removeEventListener('visibilitychange', resume); };
  }, []);

  async function update() {
    setBusy(true);
    setError('');
    try {
      await Updater.install({ url: `${SOURCE}/ApnaRestaurant.apk?v=${latest.versionCode}` });
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  if (!latest || hidden) return null;

  return (
    <div className={styles.card} role="dialog" aria-label="Update available">
      <strong>Update available</strong>
      <p>BillBites {latest.versionName} is ready. Your data stays safe.</p>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div>
        <button type="button" className={styles.later} onClick={() => setHidden(true)} disabled={busy}>Later</button>
        <button type="button" className={styles.update} onClick={update} disabled={busy}>{busy ? 'Downloading…' : 'Update app'}</button>
      </div>
    </div>
  );
}
