import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, ChevronDown, LogOut, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { restaurantApiRequest } from '../services/restaurantApi';
import styles from './RestaurantAuth.module.css';

export default function RestaurantAdminPanel({ token, user, onLogout }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');

  async function loadUsers() {
    setError('');
    try {
      setUsers(await restaurantApiRequest('/api/restaurant/admin/users', { token }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    restaurantApiRequest('/api/restaurant/admin/users', { token })
      .then(result => {
        if (active) setUsers(result);
      })
      .catch(requestError => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query
      ? users.filter(account => account.fullName.toLowerCase().includes(query) || account.email.toLowerCase().includes(query))
      : users;
  }, [users, search]);

  const activeCount = users.filter(account => account.isActive && !account.isExpired).length;
  const expiredCount = users.filter(account => account.isExpired).length;
  const disabledCount = users.filter(account => !account.isActive).length;

  async function updateUser(event, account) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const expiryDate = String(form.get('expiresAt') || '');
    if (!expiryDate) {
      setError('Account expiry date is required.');
      return;
    }
    const expiresAt = new Date(`${expiryDate}T23:59:59.999Z`);
    if (Number.isNaN(expiresAt.getTime())) {
      setError('Enter a valid expiry date.');
      return;
    }

    setSavingId(account.id);
    setError('');
    setNotice('');
    try {
      await restaurantApiRequest(`/api/restaurant/admin/users/${account.id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({
          expiresAtUtc: expiresAt.toISOString(),
          isActive: form.get('isActive') === 'on',
        }),
      });
      setNotice(`Account updated for ${account.fullName}.`);
      await loadUsers();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingId('');
    }
  }

  return (
    <main className={styles.adminPage}>
      <header className={styles.adminTopbar}>

        <a className={styles.adminBrand} href="/restaurant" aria-label="Restaurant login">

        <a className={styles.adminBrand} href={window.Capacitor?.isNativePlatform?.() ? undefined : '/restaurant'}>

          <img src="/billbites-logo.svg" alt="" width="32" height="32" /> BillBites <i>ADMIN</i>
        </a>
        <div className={styles.adminProfile}><span>{user.userName}</span><button onClick={onLogout}><LogOut size={15} /> Sign out</button></div>
      </header>

      <div className={styles.adminContent}>
        <div className={styles.adminHeading}>
          <div><span className={styles.formKicker}>ACCOUNT CONTROL</span><h1>Restaurant users</h1><p>Review accounts, renew expiry dates and control workspace access.</p></div>
          <button className={styles.refreshButton} onClick={loadUsers} disabled={loading}><RefreshCw size={15} /> Refresh</button>
        </div>

        <div className={styles.adminStats}>
          <article><span><Users size={17} /></span><small>Total accounts</small><strong>{users.length}</strong></article>
          <article><span className={styles.statGreen}><ShieldCheck size={17} /></span><small>Active &amp; current</small><strong>{activeCount}</strong></article>
          <article><span className={styles.statAmber}><CalendarClock size={17} /></span><small>Expired</small><strong>{expiredCount}</strong></article>
          <article><span className={styles.statRed}><ChevronDown size={17} /></span><small>Disabled</small><strong>{disabledCount}</strong></article>
        </div>

        {error && <div className={styles.adminAlert} role="alert">{error}</div>}
        {notice && <div className={styles.adminSuccess} role="status"><Check size={15} /> {notice}</div>}

        <section className={styles.userPanel}>
          <div className={styles.userPanelHead}>
            <div><h2>Account list</h2><p>Passwords are never shown in this panel.</p></div>
            <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name or email" aria-label="Search users" />
          </div>
          {loading ? <div className={styles.tableMessage}>Loading restaurant accounts…</div>
            : filteredUsers.length ? (
              <div className={styles.adminTableWrap}>
                <table className={styles.adminTable}>
                  <thead><tr><th>User</th><th>Joined</th><th>Expiry</th><th>Access</th><th>Save changes</th></tr></thead>
                  <tbody>{filteredUsers.map(account => (
                    <UserRow key={account.id} account={account} onSubmit={updateUser} saving={savingId === account.id} />
                  ))}</tbody>
                </table>
              </div>
            ) : <div className={styles.tableMessage}>{search ? 'No accounts match your search.' : 'No restaurant accounts yet. New users appear here after signup.'}</div>}
        </section>

        <div className={styles.adminFootnote}><ShieldCheck size={16} /><span>Administrator access is required for account management. Subscription expiry and disabled status are checked at sign-in and during active sessions.</span></div>
      </div>
    </main>
  );
}

function UserRow({ account, onSubmit, saving }) {
  const [expiresAt, setExpiresAt] = useState(() => new Date(account.expiresAtUtc).toISOString().slice(0, 10));
  const [isActive, setIsActive] = useState(account.isActive);
  const expired = account.isExpired;

  return (
    <tr>
      <td><strong>{account.fullName}</strong><small>{account.email}</small><span className={`${styles.accountBadge} ${!account.isActive ? styles.badgeDisabled : expired ? styles.badgeExpired : styles.badgeActive}`}>{!account.isActive ? 'Disabled' : expired ? 'Expired' : 'Active'}</span></td>
      <td>{new Date(account.createdAtUtc).toLocaleDateString('en-IN')}</td>
      <td><form id={`restaurant-user-${account.id}`} onSubmit={event => onSubmit(event, account)}><input className={styles.dateInput} type="date" name="expiresAt" value={expiresAt} onChange={event => setExpiresAt(event.target.value)} required /></form></td>
      <td><label className={styles.accessToggle}><input type="checkbox" name="isActive" form={`restaurant-user-${account.id}`} checked={isActive} onChange={event => setIsActive(event.target.checked)} /><span>{isActive ? 'Enabled' : 'Disabled'}</span></label></td>
      <td><button className={styles.saveUserButton} type="submit" form={`restaurant-user-${account.id}`} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></td>
    </tr>
  );
}
