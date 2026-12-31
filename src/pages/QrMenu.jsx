import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { restaurantApiRequest } from '../services/restaurantApi';
import styles from './QrMenu.module.css';

const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);

// The page a guest sees after scanning the table QR code. No sign-in.
export default function QrMenu({ path }) {
  const token = path.split('/')[2] || '';
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [cart, setCart] = useState({});
  const [table, setTable] = useState(() => new URLSearchParams(window.location.search).get('table') || '');
  const [guestName, setGuestName] = useState('');
  const [sending, setSending] = useState(false);
  const [placed, setPlaced] = useState(null);

  useEffect(() => {
    let active = true;
    restaurantApiRequest(`/api/restaurant/public/menu/${encodeURIComponent(token)}`)
      .then(data => { if (active) setMenu(data); })
      .catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [token, placed]);

  const categories = useMemo(() => [...new Set((menu?.items || []).map(item => item.category))], [menu]);
  const lines = (menu?.items || []).filter(item => cart[item.id]);
  const count = lines.reduce((sum, item) => sum + cart[item.id], 0);
  const subtotal = lines.reduce((sum, item) => sum + item.price * cart[item.id], 0);
  const tax = Math.round(subtotal * (menu?.taxRate || 0)) / 100;

  const change = (id, delta) => setCart(current => ({ ...current, [id]: Math.min(20, Math.max(0, (current[id] || 0) + delta)) }));

  async function placeOrder(event) {
    event.preventDefault();
    setSending(true);
    setError('');
    try {
      const result = await restaurantApiRequest(`/api/restaurant/public/menu/${encodeURIComponent(token)}/orders`, {
        method: 'POST',
        body: JSON.stringify({ table, guestName, items: lines.map(item => ({ productId: item.id, quantity: cart[item.id] })) }),
      });
      setCart({});
      setPlaced(result);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setSending(false);
    }
  }

  if (!menu) return <main className={styles.page}><p className={styles.message}>{error || 'Menu load ho raha hai…'}</p></main>;

  if (placed) {
    return (
      <main className={styles.page}>
        <section className={styles.done}>
          <h1>Order bhej diya gaya ✓</h1>
          <p>Order number <b>{placed.number}</b></p>
          {placed.table && <p>Table {placed.table}</p>}
          <p>Total <b>{money(placed.total)}</b> — payment counter par karein.</p>
          {placed.minutes && <p>Lagbhag {placed.minutes} minute lagenge.</p>}
          <button className={styles.primary} onClick={() => setPlaced(null)}>Aur order karein</button>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1>{menu.restaurant}</h1>
        <p>{menu.branch}</p>
      </header>
      {!menu.items.length && <p className={styles.message}>Menu abhi khali hai.</p>}
      {categories.map(category => (
        <section key={category} className={styles.group}>
          <h2>{category}</h2>
          {menu.items.filter(item => item.category === category).map(item => (
            <div key={item.id} className={styles.item}>
              <span className={item.veg ? styles.veg : styles.nonVeg} aria-label={item.veg ? 'Veg' : 'Non-veg'} />
              <div><strong>{item.name}</strong><small>{money(item.price)}</small></div>
              {!item.inStock ? <em>Sold out</em> : cart[item.id] ? (
                <div className={styles.stepper}>
                  <button type="button" onClick={() => change(item.id, -1)} aria-label={`Remove one ${item.name}`}><Minus size={16} /></button>
                  <b>{cart[item.id]}</b>
                  <button type="button" onClick={() => change(item.id, 1)} aria-label={`Add one ${item.name}`}><Plus size={16} /></button>
                </div>
              ) : <button type="button" className={styles.add} onClick={() => change(item.id, 1)} aria-label={`Add ${item.name}`}>Add</button>}
            </div>
          ))}
        </section>
      ))}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {count > 0 && (
        <form className={styles.checkout} onSubmit={placeOrder}>
          <div className={styles.fields}>
            <input value={table} onChange={event => setTable(event.target.value)} placeholder="Table number" maxLength="40" aria-label="Table number" />
            <input value={guestName} onChange={event => setGuestName(event.target.value)} placeholder="Aapka naam" maxLength="60" aria-label="Your name" />
          </div>
          <div className={styles.totals}><span>{count} items · tax {money(tax)}</span><b>{money(subtotal + tax)}</b></div>
          <button className={styles.primary} disabled={sending}>{sending ? 'Bhej rahe hain…' : 'Order karein'}</button>
        </form>
      )}
    </main>
  );
}
