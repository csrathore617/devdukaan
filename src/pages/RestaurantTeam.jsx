import { useEffect, useState } from 'react';
import styles from './RestaurantApp.module.css';

const ROLE_HELP = {
  Franchisee: 'One branch only: billing, orders, kitchen, stock and QR menu. Cannot change the menu or prices.',
  Manager: 'All branches. Cannot manage logins, branches or settings.',
  Cashier: 'Billing, orders and kitchen. No discounts.',
};

// Logins for franchisees and staff. Only the owner sees this screen.
export default function RestaurantTeam({ server, onMessage }) {
  const [people, setPeople] = useState([]);
  const [role, setRole] = useState('Franchisee');
  const [saving, setSaving] = useState(false);
  const { request, branches } = server;

  useEffect(() => {
    let active = true;
    request('staff')
      .then(list => { if (active) setPeople(list); })
      .catch(error => { if (active) onMessage(error.message); });
    return () => { active = false; };
  }, [request, onMessage]);

  async function add(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setSaving(true);
    try {
      setPeople(await request('staff', 'POST', values));
      form.reset();
      setRole('Franchisee');
      onMessage(`Login created for ${values.fullName}. Share the email and password with them.`);
    } catch (error) {
      onMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function change(person, changes, done) {
    try {
      setPeople(await request(`staff/${person.id}`, 'PATCH', changes));
      onMessage(done);
    } catch (error) {
      onMessage(error.message);
    }
  }

  function resetPassword(person) {
    const password = window.prompt(`New password for ${person.fullName} (at least 12 characters)`);
    if (password) change(person, { password }, `Password changed for ${person.fullName}.`);
  }

  return (
    <>
      <div className={styles.pageHeading}><div><span className={styles.eyebrow}>ACCESS</span><h1>Team logins</h1><p>Give franchisees and staff their own sign-in.</p></div></div>
      <section className={`${styles.panel} ${styles.billCard}`}>
        <h3>New login</h3>
        <form className={styles.form} onSubmit={add}>
          <label>Role<select name="role" value={role} onChange={event => setRole(event.target.value)}>{Object.keys(ROLE_HELP).map(item => <option key={item}>{item}</option>)}</select></label>
          <p className={styles.helperText}>{ROLE_HELP[role]}</p>
          {role === 'Franchisee' && <label>Branch<select name="branchId" required>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
          <label>Name<input name="fullName" required maxLength="120" /></label>
          <label>Email<input name="email" type="email" required maxLength="256" autoComplete="off" /></label>
          <label>Password (at least 12 characters)<input name="password" type="password" required minLength="12" maxLength="72" autoComplete="new-password" /></label>
          <button className={styles.primaryButton} disabled={saving || (role === 'Franchisee' && !branches.length)}>Create login</button>
        </form>
      </section>
      <section className={`${styles.panel} ${styles.billCard}`} style={{ marginTop: 14 }}>
        <h3>Logins</h3>
        {!people.length && <p className={styles.helperText}>No team logins yet.</p>}
        <div className={styles.teamGrid}>
          {people.map(person => (
            <div key={person.id} className={styles.teamRow}>
              <div><strong>{person.fullName}</strong><small>{person.email} · {person.role}{person.branchId ? ` · ${branches.find(branch => branch.id === person.branchId)?.name || 'Inactive branch'}` : ''}{person.isActive ? '' : ' · Disabled'}</small></div>
              <div className={styles.billActions}>
                <button className={styles.secondaryButton} onClick={() => resetPassword(person)}>Reset password</button>
                <button className={styles.secondaryButton} onClick={() => change(person, { isActive: !person.isActive }, `${person.fullName} ${person.isActive ? 'disabled' : 'enabled'}.`)}>{person.isActive ? 'Disable' : 'Enable'}</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
