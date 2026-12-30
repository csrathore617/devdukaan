import { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowRight, ChefHat, CircleCheck, LockKeyhole, ShieldCheck, } from 'lucide-react';
import { clearRestaurantSession, readRestaurantSession, restaurantApiRequest, writeRestaurantSession } from '../services/restaurantApi';
import { RestaurantWorkspace } from './RestaurantApp';
import RestaurantAdminPanel from './RestaurantAdminPanel';
import styles from './RestaurantAuth.module.css';

const apkDownloadUrl = import.meta.env.VITE_RESTAURANT_APK_URL || '/downloads/ApnaRestaurant.apk';

function getInitialSession() {
  try {
    return readRestaurantSession();
  } catch {
    return null;
  }
}

export default function RestaurantAppEntry({ path }) {
  const [session, setSession] = useState(getInitialSession);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(session));
  const [sessionError, setSessionError] = useState('');
  const [mode, setMode] = useState(
    path.endsWith('/admin') ? 'admin' : path.endsWith('/signup') ? 'signup' : 'login',
  );

  useEffect(() => {
    if (!session) return undefined;
    let active = true;
    let interval;
    const endpoint = session.role === 'Administrator'
      ? '/api/admin/auth/me'
      : '/api/restaurant/auth/me';
    const verifySession = async () => {
      try {
        const profile = await restaurantApiRequest(endpoint, { token: session.token });
        if (active) {
          setUser(session.role === 'Administrator'
            ? {
              id: `admin-${profile.userName}`,
              fullName: profile.userName,
              userName: profile.userName,
            }
            : profile);
          setSessionError('');
        }
      } catch (error) {
        if (active) {
          clearRestaurantSession();
          setSession(null);
          setUser(null);
          setSessionError(error.message);
        }
        if (interval) window.clearInterval(interval);
      } finally {
        if (active) setLoading(false);
      }
    };

    verifySession().then(() => {
      if (active && session.role !== 'Administrator') {
        interval = window.setInterval(verifySession, 60_000);
      }
    });

    return () => {
      active = false;
      if (interval) window.clearInterval(interval);
    };
  }, [session]);

  async function handleLogin(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const administrator = mode === 'admin';
    const endpoint = administrator
      ? '/api/admin/auth/login'
      : `/api/restaurant/auth/${mode === 'signup' ? 'register' : 'login'}`;
    const payload = administrator
      ? { userName: form.get('userName'), password: form.get('password') }
      : mode === 'signup'
        ? { fullName: form.get('fullName'), email: form.get('email'), password: form.get('password') }
        : { email: form.get('email'), password: form.get('password') };

    setSessionError('');
    setLoading(true);
    try {
      const result = await restaurantApiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const nextSession = {
        token: result.token,
        role: administrator ? 'Administrator' : 'RestaurantUser',
        tokenExpiresAtUtc: result.tokenExpiresAtUtc || result.expiresAtUtc,
      };
      writeRestaurantSession(nextSession);
      setSession(nextSession);
    } catch (error) {
      setSessionError(error.message);
      setLoading(false);
    }
  }

  function signOut() {
    clearRestaurantSession();
    setSession(null);
    setUser(null);
    setSessionError('');
    setMode('login');
    setLoading(false);
  }

  if (loading) {
    return <main className={styles.loading}><span /><p>Restaurant workspace check ho raha hai…</p></main>;
  }

  if (session?.role === 'Administrator' && user) {
    return <RestaurantAdminPanel token={session.token} user={user} onLogout={signOut} />;
  }
  if (session?.role === 'RestaurantUser' && user) {
    return <RestaurantWorkspace user={user} token={session.token} onLogout={signOut} />;
  }

  const isAdmin = mode === 'admin';
  const isSignup = mode === 'signup';

  return (
    <main className={styles.authPage}>
      <section className={styles.authCard}>
        <aside className={styles.brandPanel}>
          <a className={styles.productBrand} href="/restaurant" aria-label="BillBites login">
            <img src="/billbites-logo.svg" alt="" width="42" height="42" />
            <b>BillBites<span>RESTAURANT POS</span></b>
          </a>
          <div className={styles.brandCopy}>
            <span className={styles.kicker}><ChefHat size={15} /> RESTAURANT OPERATIONS</span>
            <h1>Your restaurant.<br /><span>In good hands.</span></h1>
            <p>Billing, kitchen tickets and menu stock—one simple workspace for your team.</p>
            <ul>
              <li><CircleCheck size={17} /> Quick POS billing</li>
              <li><CircleCheck size={17} /> Kitchen order tracking</li>
              <li><CircleCheck size={17} /> Menu and stock in one place</li>
            </ul>
          </div>
          <div className={styles.brandFooter}><ShieldCheck size={15} /> Your account access is managed securely.</div>
          <div className={styles.brandOrb} />
        </aside>

        <section className={styles.formPanel}>
          <a className={styles.backLink} href="/website"><ArrowLeft size={15} /> DevDukaan website</a>
          <div className={styles.formContent}>
            <div className={styles.mobileBrand}><img src="/billbites-logo.svg" alt="" width="32" height="32" /> BillBites</div>
            <span className={styles.formKicker}>{isAdmin ? 'ADMIN CONSOLE' : 'RESTAURANT WORKSPACE'}</span>
            <h2>{isAdmin ? 'Administrator sign in' : isSignup ? 'Create your workspace' : 'Welcome back'}</h2>
            <p className={styles.formIntro}>
              {isAdmin
                ? 'Sign in with your administrator credentials to manage restaurant accounts.'
                : isSignup
                  ? 'Start your restaurant account. New accounts include a limited trial.'
                  : 'Sign in to pick up where your restaurant left off.'}
            </p>

            {sessionError && <div className={styles.errorMessage} role="alert">{sessionError}</div>}

            <form className={styles.authForm} onSubmit={handleLogin}>
              {isAdmin ? (
                <label>Administrator username
                  <input name="userName" autoComplete="username" required maxLength="64" autoFocus />
                </label>
              ) : (
                <>
                  {isSignup && <label>Your name
                    <input name="fullName" autoComplete="name" required maxLength="120" autoFocus />
                  </label>}
                  <label>Email address
                    <input name="email" type="email" autoComplete="email" required maxLength="256" autoFocus={!isSignup} />
                  </label>
                </>
              )}
              <label>Password
                <input name="password" type="password" autoComplete={isSignup ? 'new-password' : 'current-password'} required minLength={isSignup ? 12 : 1} maxLength="128" />
                {isSignup && <small>Use at least 12 characters.</small>}
              </label>
              <button className={styles.submitButton} type="submit" disabled={loading}>
                {loading ? 'Please wait…' : isAdmin ? 'Sign in to admin' : isSignup ? 'Create account' : 'Sign in'}
                {!loading && <ArrowRight size={17} />}
              </button>
            </form>

            {!isAdmin && (
              <div className={styles.switchMode}>
                {isSignup ? 'Already have a workspace?' : 'New to BillBites?'}
                <button onClick={() => { setSessionError(''); setMode(isSignup ? 'login' : 'signup'); }}>
                  {isSignup ? 'Sign in' : 'Create account'}
                </button>
              </div>
            )}

            <div className={styles.apkPanel}>
              <span className={styles.apkIcon}><ArrowDownToLine size={17} /></span>
              <div><strong>Prefer Android?</strong><small>{apkDownloadUrl ? 'Download the latest restaurant app.' : 'Android APK is not published yet.'}</small></div>
              {apkDownloadUrl
                ? <a href={apkDownloadUrl} className={styles.apkButton} download>Get APK</a>
                : <button className={styles.apkButton} disabled title="An APK download will be enabled after a verified release is available.">Coming soon</button>}
            </div>

            <button className={styles.adminLink} onClick={() => { setSessionError(''); setMode(isAdmin ? 'login' : 'admin'); }}>
              {isAdmin ? <><ArrowLeft size={14} /> Back to restaurant login</> : <><LockKeyhole size={13} /> Administrator sign in</>}
            </button>
            <div className={styles.privacyNote}><LockKeyhole size={13} /> Passwords are protected; account access can expire.</div>
          </div>
          <div className={styles.legal}>© {new Date().getFullYear()} DevDukaan · <a href="/terms">Terms</a> · <a href="/privacy-policy">Privacy</a></div>
        </section>
      </section>
    </main>
  );
}
