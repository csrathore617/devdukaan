import { useEffect, useState } from 'react';

import { ArrowDownToLine, ArrowLeft, ArrowRight, ChefHat, CircleCheck, LockKeyhole, ShieldCheck, } from 'lucide-react';

import { ArrowDownToLine, ArrowLeft, Eye, EyeOff, LockKeyhole, Mail, User } from 'lucide-react';

import { clearRestaurantSession, readRestaurantSession, restaurantApiRequest, writeRestaurantSession } from '../services/restaurantApi';
import { RestaurantWorkspace } from './RestaurantApp';
import RestaurantAdminPanel from './RestaurantAdminPanel';
import styles from './RestaurantAuth.module.css';

const apkDownloadUrl = import.meta.env.VITE_RESTAURANT_APK_URL || '/downloads/ApnaRestaurant.apk';

// The installed app shows only sign-in: no website links and no app download.
const isNativeApp = () => Boolean(window.Capacitor?.isNativePlatform?.());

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
  const [showPassword, setShowPassword] = useState(false);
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
  const switchMode = next => {
    setSessionError('');
    setShowPassword(false);
    setMode(next);
  };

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

      <section className={`${styles.authCard} ${isNativeApp() ? styles.appCard : ''}`}>
        {!isNativeApp() && <aside className={styles.showcase} aria-hidden="true">
          <h2>Bill fast.<br />Serve happy.</h2>
          <p>Billing, kitchen tickets and stock in one place.</p>
          <div className={styles.receipt}>
            <strong>BillBites</strong>
            <small>Sample bill · Table 4</small>
            <dl>
              <div><dt>1 × Paneer Tikka</dt><dd>₹240</dd></div>
              <div><dt>2 × Butter Naan</dt><dd>₹110</dd></div>
              <div><dt>1 × Cold Coffee</dt><dd>₹130</dd></div>
              <div><dt>GST 5%</dt><dd>₹24</dd></div>
              <div className={styles.receiptTotal}><dt>Total</dt><dd>₹504</dd></div>
            </dl>

          </div>
        </aside>}

        <section className={styles.formPanel}>
          {!isNativeApp() && <a className={styles.backLink} href="/website"><ArrowLeft size={15} /> DevDukaan website</a>}
          <div className={styles.formContent}>
            <img className={styles.logo} src="/billbites-logo.svg" alt="" width="60" height="60" />
            <h1>{isAdmin ? 'Admin sign in' : isSignup ? 'Create your account' : 'Welcome to BillBites'}</h1>
            <p className={styles.formIntro}>
              {isAdmin ? 'Manage restaurant accounts.' : isSignup ? 'New accounts include a limited trial.' : 'Sign in to your restaurant.'}
            </p>

            {!isAdmin && <div className={styles.tabs}>
              <button type="button" aria-pressed={!isSignup} onClick={() => switchMode('login')}>Sign in</button>
              <button type="button" aria-pressed={isSignup} onClick={() => switchMode('signup')}>Create account</button>
            </div>}

            {sessionError && <div className={styles.errorMessage} role="alert">{sessionError}</div>}

            <form className={styles.authForm} onSubmit={handleLogin} key={mode}>
              {isAdmin ? (
                <label>Administrator username
                  <span className={styles.field}><User size={18} /><input name="userName" autoComplete="username" required maxLength="64" autoFocus /></span>
                </label>
              ) : (
                <>
                  {isSignup && <label>Your name
                    <span className={styles.field}><User size={18} /><input name="fullName" autoComplete="name" required maxLength="120" autoFocus /></span>
                  </label>}
                  <label>Email address
                    <span className={styles.field}><Mail size={18} /><input name="email" type="email" autoComplete="email" required maxLength="256" autoFocus={!isSignup} /></span>
                  </label>
                </>
              )}
              <label>Password
                <span className={styles.field}>
                  <LockKeyhole size={18} />
                  <input name="password" type={showPassword ? 'text' : 'password'} autoComplete={isSignup ? 'new-password' : 'current-password'} required minLength={isSignup ? 12 : 1} maxLength="128" />
                  <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
                {isSignup && <small>Use at least 12 characters.</small>}
              </label>
              <button className={styles.submitButton} type="submit" disabled={loading}>
                {loading ? 'Please wait…' : isSignup ? 'Create account' : 'Sign in'}
              </button>
            </form>

            <div className={styles.links}>
              {!isNativeApp() && apkDownloadUrl && <a href={apkDownloadUrl} download><ArrowDownToLine size={15} /> Android app</a>}
              <button type="button" onClick={() => switchMode(isAdmin ? 'login' : 'admin')}>
                {isAdmin ? <><ArrowLeft size={15} /> Restaurant sign in</> : <><LockKeyhole size={15} /> Admin</>}
              </button>
            </div>
          </div>
          {!isNativeApp() && <div className={styles.legal}>© {new Date().getFullYear()} DevDukaan · <a href="/terms">Terms</a> · <a href="/privacy-policy">Privacy</a></div>}
        </section>
      </section>
    </main>
  );
}
