import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Printer, RefreshCw } from 'lucide-react';
import { isNativeApp, printPage } from '../services/printer';
import styles from './RestaurantApp.module.css';

// Guests open the menu on the public website, also when the owner uses the app.
const siteOrigin = () => (isNativeApp() ? 'https://devdukaan.in' : window.location.origin);
const escapeHtml = value => value.replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`);

export default function RestaurantQr({ server, restaurantName, onError, readOnly }) {
  const [link, setLink] = useState(null);
  const [table, setTable] = useState('');
  const [image, setImage] = useState('');
  const { branchId, request } = server;

  useEffect(() => {
    if (!branchId) return undefined;
    let active = true;
    request(`branches/${branchId}/qr`)
      // Guests see the restaurant name from Settings; the default name never replaces one already saved.
      .then(data => (readOnly || data.displayName === restaurantName || (data.displayName && restaurantName === 'BillBites')
        ? data : request(`branches/${branchId}/qr`, 'PUT', { displayName: restaurantName })))
      .then(data => { if (active) setLink({ ...data, branchId }); })
      .catch(error => { if (active) onError(error.message); });
    return () => { active = false; };
  }, [branchId, request, restaurantName, onError, readOnly]);

  const ready = link?.branchId === branchId;
  const url = ready ? `${siteOrigin()}/menu/${link.token}${table.trim() ? `?table=${encodeURIComponent(table.trim())}` : ''}` : '';

  useEffect(() => {
    if (!url) return undefined;
    let active = true;
    QRCode.toDataURL(url, { width: 640, margin: 2 })
      .then(data => { if (active) setImage(data); })
      .catch(() => onError('Could not create the QR code.'));
    return () => { active = false; };
  }, [url, onError]);

  async function update(changes) {
    try {
      setLink({ ...await request(`branches/${branchId}/qr`, 'PUT', changes), branchId });
    } catch (error) {
      onError(error.message);
    }
  }

  const branch = server.branches.find(item => item.id === branchId);
  const caption = `${restaurantName} · ${branch?.name || ''}${table.trim() ? ` · Table ${table.trim()}` : ''}`;

  return (
    <>
      <div className={styles.pageHeading}><div><span className={styles.eyebrow}>TABLE ORDERING</span><h1>QR Menu</h1><p>Guests scan the code to see the menu and order.</p></div></div>
      {!ready ? <p className={styles.helperText}>{branchId ? 'Creating the QR code…' : 'Add a branch first.'}</p> : (
        <section className={`${styles.panel} ${styles.qrPanel}`}>
          {!readOnly && <label className={styles.checkLabel}><input type="checkbox" checked={link.enabled} onChange={event => update({ enabled: event.target.checked })} /> QR ordering is on</label>}
          <label className={styles.qrField}>Table number to print in the QR (guests must enter one if empty)
            <input value={table} onChange={event => setTable(event.target.value)} maxLength="40" inputMode="numeric" />
          </label>
          {link.enabled ? <>
            {image && <img className={styles.qrImage} src={image} alt="Menu QR code" />}
            <strong>{caption}</strong>
            <a className={styles.qrLink} href={url} target="_blank" rel="noreferrer">{url}</a>
          </> : <p className={styles.helperText}>QR ordering is off. Printed QR codes will not work until you turn it on.</p>}
          <div className={styles.qrActions}>
            <button className={styles.primaryButton} disabled={!link.enabled || !image} onClick={() => printPage(`<div style="text-align:center;font-family:sans-serif"><h2>${escapeHtml(caption)}</h2><img src="${image}" style="width:80%;max-width:360px"><p>Scan to order</p></div>`).catch(error => onError(error.message))}><Printer size={16} /> Print QR</button>
            <button className={styles.secondaryButton} disabled={!link.enabled} onClick={() => navigator.clipboard.writeText(url).then(() => onError('Menu link copied.')).catch(() => onError('Could not copy the link.'))}><Copy size={16} /> Copy link</button>
            {!readOnly && <button className={styles.secondaryButton} onClick={() => { if (window.confirm('A new link stops all printed QR codes from working. Create it?')) update({ regenerate: true }); }}><RefreshCw size={16} /> New link</button>}
          </div>
        </section>
      )}
    </>
  );
}
