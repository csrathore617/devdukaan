import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRight, BriefcaseBusiness, Check, FileSearch, LockKeyhole, Mail, MapPin, Sparkles, Target, TrendingUp } from 'lucide-react';
import { careerPilotRequest } from '../services/careerPilotApi';
import styles from './CareerPilot.module.css';

const accessEmail = 'mailto:devdukaanadmin@gmail.com?subject=CareerPilot%20early%20access';

const features = [
  {
    icon: FileSearch,
    title: 'A profile built from your resume',
    description: 'Organize your experience and skills into an editable career profile. You stay in control of every detail.',
  },
  {
    icon: Target,
    title: 'Relevant opportunities',
    description: 'Explore job listings against your chosen roles, skills, experience, location and work preferences.',
  },
  {
    icon: BriefcaseBusiness,
    title: 'One place to track progress',
    description: 'Keep discovered roles, applications, interviews and follow-ups together in a clear job-search workflow.',
  },
  {
    icon: Mail,
    title: 'Outreach that stays in your hands',
    description: 'Prepare and review personalized messages. Any future sending workflow will require your explicit approval.',
  },
];

const steps = [
  ['01', 'Build your profile', 'Add a resume and review the experience and skills you want to use for your search.'],
  ['02', 'Find a better fit', 'Set your preferences and review opportunities with transparent match context.'],
  ['03', 'Manage each next step', 'Save roles, record applications and keep follow-ups organized from one workspace.'],
];

function ProductHeader() {
  return (
    <header className={styles.header}>
      <a className={styles.brand} href="/careerpilot" aria-label="CareerPilot by DevDukaan">
        <span className={styles.brandMark}><Sparkles size={18} aria-hidden="true" /></span>
        <span>CareerPilot<small>by DevDukaan</small></span>
      </a>
      <nav className={styles.nav} aria-label="CareerPilot navigation">
        <a href="/careerpilot#features">Features</a>
        <a href="/careerpilot#how-it-works">How it works</a>
        <a href="/careerpilot#plans">Plans</a>
      </nav>
      <div className={styles.headerActions}>
        <a className={styles.loginLink} href="/careerpilot/login">Login</a>
        <a className={styles.getStartedLink} href="/careerpilot/signup">Get started</a>
        <a className={styles.downloadLink} href="/careerpilot/android"><ArrowDownToLine size={15} aria-hidden="true" /> Android app</a>
      </div>
    </header>
  );
}

function ProductFooter() {
  return (
    <footer className={styles.footer}>
      <a className={styles.brand} href="/careerpilot">
        <span className={styles.brandMark}><Sparkles size={18} aria-hidden="true" /></span>
        <span>CareerPilot<small>by DevDukaan</small></span>
      </a>
      <span>Thoughtful tools for your next career move.</span>
      <a href="/">DevDukaan home <ArrowRight size={14} aria-hidden="true" /></a>
    </footer>
  );
}

function ProductLanding() {
  return (
    <>
      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.eyebrow}><span /> A new way to navigate your job search</div>
          <h1>Your next move,<br /><span>with more clarity.</span></h1>
          <p>CareerPilot brings job discovery, application tracking and career organization together—so you can focus on the opportunities that fit.</p>
          <div className={styles.heroActions}>
            <a className={styles.primaryButton} href="/careerpilot/signup">Get started <ArrowRight size={17} aria-hidden="true" /></a>
            <a className={styles.secondaryButton} href="#features">Explore the product</a>
          </div>
          <div className={styles.promise}><LockKeyhole size={15} aria-hidden="true" /> Your profile and application data should stay yours.</div>
        </div>
        <div className={styles.previewWrap} aria-label="Illustrative preview of the CareerPilot dashboard">
          <div className={styles.previewGlow} />
          <div className={styles.preview}>
            <div className={styles.previewTop}>
              <div><span className={styles.previewDot} /><span className={styles.previewDot} /><span className={styles.previewDot} /></div>
              <span>CAREERPILOT · WORKSPACE PREVIEW</span>
            </div>
            <div className={styles.previewBody}>
              <div className={styles.previewSidebar}>
                <div className={styles.previewLogo}><Sparkles size={14} /> CareerPilot</div>
                <span className={styles.sideActive}>Overview</span>
                <span>My profile</span>
                <span>Job matches</span>
                <span>Applications</span>
              </div>
              <div className={styles.previewMain}>
                <div className={styles.previewGreeting}>YOUR CAREER, IN FOCUS</div>
                <h2>Good morning, Alex</h2>
                <p className={styles.previewSubtitle}>A clear view of your next steps.</p>
                <div className={styles.metricGrid}>
                  <div><span>Saved roles</span><strong>12</strong><small><TrendingUp size={12} /> Keep exploring</small></div>
                  <div><span>In progress</span><strong>04</strong><small><BriefcaseBusiness size={12} /> Applications</small></div>
                </div>
                <div className={styles.matchCard}>
                  <div className={styles.matchIcon}><Target size={17} /></div>
                  <div><strong>Senior Backend Engineer</strong><span>Northstar Labs · Remote</span></div>
                  <b>92% <small>fit</small></b>
                </div>
                <div className={styles.matchCard}>
                  <div className={`${styles.matchIcon} ${styles.matchIconAlt}`}><MapPin size={17} /></div>
                  <div><strong>Platform Engineer</strong><span>Brightworks · Hybrid</span></div>
                  <b>86% <small>fit</small></b>
                </div>
                <div className={styles.previewNote}>Illustrative preview · sample content</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.trustStrip}>
        <span>Designed around your job-search workflow</span>
        <i /><span>Candidate-controlled outreach</span>
        <i /><span>Clear, reviewable next steps</span>
      </section>

      <section className={styles.section} id="features">
        <div className={styles.sectionHeading}>
          <span className={styles.sectionLabel}>THE CAREERPILOT WORKSPACE</span>
          <h2>Less juggling.<br /><span>More intentional progress.</span></h2>
          <p>Tools for the real work behind a job search—from understanding your experience to keeping every application moving.</p>
        </div>
        <div className={styles.featureGrid}>
          {features.map(({ icon: Icon, title, description }, index) => (
            <article className={styles.featureCard} key={title}>
              <span className={styles.featureIcon}><Icon size={20} aria-hidden="true" /></span>
              <span className={styles.featureNumber}>0{index + 1}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className={styles.workflow} id="how-it-works">
        <div className={styles.sectionHeading}>
          <span className={styles.sectionLabel}>A SIMPLE, HUMAN WORKFLOW</span>
          <h2>From experience<br />to your <span>next opportunity.</span></h2>
        </div>
        <div className={styles.stepGrid}>
          {steps.map(([number, title, description]) => (
            <article className={styles.step} key={number}>
              <span>{number}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className={styles.privacy}>
        <div className={styles.privacyIcon}><LockKeyhole size={21} aria-hidden="true" /></div>
        <div>
          <span className={styles.sectionLabel}>BUILT WITH CARE</span>
          <h2>Your job search. Your decisions.</h2>
          <p>CareerPilot is being designed around private user data, authorized integrations and human review. Job sources, account security and data handling will be clearly documented before the service launches.</p>
        </div>
        <a href={`${accessEmail}&body=I%27d%20like%20to%20learn%20about%20CareerPilot.`}>Talk to our team <ArrowRight size={15} aria-hidden="true" /></a>
      </section>

      <section className={styles.plans} id="plans">
        <span className={styles.sectionLabel}>SIMPLE PLANS, WHEN WE LAUNCH</span>
        <h2>Career support that can grow with you.</h2>
        <p>We’re shaping a pricing-ready product, but subscriptions and paid features are not available yet.</p>
        <div className={styles.planCard}>
          <div><Check size={17} /><span>Core career workspace</span></div>
          <div><Check size={17} /><span>Transparent plan details before signup</span></div>
          <a className={styles.primaryButton} href="/careerpilot/signup">Get started <ArrowRight size={16} aria-hidden="true" /></a>
        </div>
      </section>
    </>
  );
}

function AndroidStatusPage() {
  return (
    <main className={styles.statusPage}>
      <div className={styles.statusCard}>
        <span className={styles.statusIcon}><ArrowDownToLine size={24} /></span>
        <span className={styles.sectionLabel}>ANDROID APP</span>
        <h1>The Android app is not published yet.</h1>
        <p>There is no APK download available today. We will publish an HTTPS download and installation guidance here after the Android app has been built, tested and signed.</p>
        <p className={styles.safetyNote}>For your safety, only install an APK from this official DevDukaan page once a verified release is available.</p>
        <div className={styles.statusActions}>
          <a className={styles.primaryButton} href={accessEmail}>Ask about early access <ArrowRight size={16} aria-hidden="true" /></a>
          <a className={styles.secondaryButton} href="/careerpilot">Back to CareerPilot</a>
        </div>
      </div>
    </main>
  );
}

function AccountPage({ initialMode }) {
  const [mode, setMode] = useState(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const registering = mode === 'register';

  async function handleSubmit(event) {
    event.preventDefault();
    setPending(true);
    setError('');

    try {
      await careerPilotRequest(`/auth/${mode}`, {
        method: 'POST',
        body: JSON.stringify({ displayName, email, password }),
      });
      window.location.assign('/careerpilot/app');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className={styles.statusPage}>
      <section className={styles.accountCard}>
        <span className={styles.statusIcon}><LockKeyhole size={23} /></span>
        <span className={styles.sectionLabel}>CAREERPILOT ACCOUNT</span>
        <h1>{registering ? 'Create your account' : 'Welcome back'}</h1>
        <p>{registering ? 'Start with a private account. Your resume and job-search data are not collected on this page.' : 'Sign in to your CareerPilot workspace.'}</p>
        <form className={styles.accountForm} onSubmit={handleSubmit}>
          {registering && (
            <label>
              Name
              <input autoComplete="name" required maxLength={120} value={displayName} onChange={event => setDisplayName(event.target.value)} />
            </label>
          )}
          <label>
            Email
            <input type="email" autoComplete="email" required maxLength={256} value={email} onChange={event => setEmail(event.target.value)} />
          </label>
          <label>
            Password
            <input type="password" autoComplete={registering ? 'new-password' : 'current-password'} required minLength={registering ? 12 : 1} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} />
            {registering && <small>Use at least 12 characters. Passwords are stored as password hashes.</small>}
          </label>
          {error && <p className={styles.formError} role="alert">{error}</p>}
          <button className={styles.submitButton} type="submit" disabled={pending}>
            {pending ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}
            {!pending && <ArrowRight size={15} aria-hidden="true" />}
          </button>
        </form>
        <p className={styles.modeSwitch}>
          {registering ? 'Already have an account?' : 'New to CareerPilot?'}{' '}
          <button type="button" onClick={() => { setMode(registering ? 'login' : 'register'); setError(''); }}>
            {registering ? 'Sign in' : 'Create an account'}
          </button>
        </p>
        <p className={styles.accountNote}>Google sign-in, Gmail authorization and password recovery are separate integrations and are not enabled yet.</p>
      </section>
    </main>
  );
}

function WorkspacePage() {
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    careerPilotRequest('/auth/me', { signal: controller.signal })
      .then(setUser)
      .catch(requestError => {
        if (controller.signal.aborted) return;
        if (requestError.status === 401) {
          window.location.replace('/careerpilot/login');
          return;
        }
        setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function handleLogout() {
    setError('');
    try {
      await careerPilotRequest('/auth/logout', { method: 'POST' });
      window.location.assign('/careerpilot');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <main className={styles.workspace}>
      <div className={styles.workspaceTop}>
        <div>
          <span className={styles.sectionLabel}>YOUR CAREERPILOT WORKSPACE</span>
          <h1>{loading ? 'Loading your workspace…' : `Welcome, ${user?.displayName || 'there'}`}</h1>
          {user && <p className={styles.workspaceEmail}>{user.email}</p>}
        </div>
        <button type="button" className={styles.logoutButton} onClick={handleLogout}>Log out</button>
      </div>
      {error && <p className={styles.formError} role="alert">{error}</p>}
      {user && <ResumeProfileManager key={user.id} />}
      <div className={styles.workspaceGrid}>
        {[
          ['Job discovery', 'Authorized job sources and matching are not connected yet.'],
          ['Excel manager', 'Job records, import and export are not available yet.'],
          ['Application tracker', 'Application records and history are not enabled yet.'],
          ['Email campaigns', 'Gmail authorization and user-approved sending are not available yet.'],
        ].map(([title, description]) => (
          <article className={styles.workspaceCard} key={title}>
            <span className={styles.featureIcon}><BriefcaseBusiness size={19} /></span>
            <span className={styles.comingSoon}>NOT AVAILABLE YET</span>
            <h2>{title}</h2>
            <p>{description}</p>
          </article>
        ))}
      </div>
    </main>
  );
}

function getProfileDraft(profile) {
  return {
    candidateName: profile.candidateName || '',
    email: profile.email || '',
    mobile: profile.mobile || '',
    currentCompany: profile.currentCompany || '',
    previousCompanies: (profile.previousCompanies || []).join(', '),
    totalYearsExperience: profile.totalYearsExperience ?? '',
    technicalSkills: (profile.technicalSkills || []).join(', '),
    programmingLanguages: (profile.programmingLanguages || []).join(', '),
    frameworks: (profile.frameworks || []).join(', '),
    databases: (profile.databases || []).join(', '),
    education: (profile.education || []).join('\n'),
    certifications: (profile.certifications || []).join('\n'),
    currentDesignation: profile.currentDesignation || '',
    previousDesignations: (profile.previousDesignations || []).join(', '),
    searchKeywords: (profile.searchKeywords || []).join(', '),
    resumeOriginalFileName: profile.resumeOriginalFileName || '',
    resumeUploadedAtUtc: profile.resumeUploadedAtUtc || null,
  };
}

function splitProfileList(value) {
  return value.split(/[,\n]/).map(item => item.trim()).filter(Boolean);
}

function ResumeProfileManager() {
  const [profile, setProfile] = useState(null);
  const [draft, setDraft] = useState(null);
  const [resume, setResume] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const uploadInputRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    careerPilotRequest('/profile', { signal: controller.signal })
      .then(result => {
        setProfile(result);
        setDraft(getProfileDraft(result));
      })
      .catch(requestError => {
        if (!controller.signal.aborted) setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  function updateField(event) {
    const { name, value } = event.target;
    setDraft(current => ({ ...current, [name]: value }));
  }

  function applyProfile(result) {
    setProfile(result);
    setDraft(getProfileDraft(result));
  }

  async function handleUpload(event) {
    event.preventDefault();
    if (!resume) {
      setError('Pehle PDF, DOC ya DOCX resume choose karein.');
      return;
    }

    setPending(true);
    setError('');
    setNotice('');
    try {
      const body = new FormData();
      body.append('resume', resume);
      applyProfile(await careerPilotRequest('/resume', { method: 'POST', body }));
      setResume(null);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
      setNotice('Resume parse ho gaya. Neeche extracted profile check/edit karke Save profile karein.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  async function handleSave(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    setNotice('');
    const payload = {
      candidateName: draft.candidateName,
      email: draft.email,
      mobile: draft.mobile,
      currentCompany: draft.currentCompany,
      previousCompanies: splitProfileList(draft.previousCompanies),
      totalYearsExperience: draft.totalYearsExperience === '' ? null : Number(draft.totalYearsExperience),
      technicalSkills: splitProfileList(draft.technicalSkills),
      programmingLanguages: splitProfileList(draft.programmingLanguages),
      frameworks: splitProfileList(draft.frameworks),
      databases: splitProfileList(draft.databases),
      education: splitProfileList(draft.education),
      certifications: splitProfileList(draft.certifications),
      currentDesignation: draft.currentDesignation,
      previousDesignations: splitProfileList(draft.previousDesignations),
      searchKeywords: splitProfileList(draft.searchKeywords),
    };

    try {
      const result = await careerPilotRequest('/profile', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      applyProfile(result);
      setNotice('Profile save ho gayi.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  async function handleDeleteResume() {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await careerPilotRequest('/resume', { method: 'DELETE' });
      const result = await careerPilotRequest('/profile');
      applyProfile(result);
      setNotice('Resume delete kar diya.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  if (loading) {
    return <section className={styles.profilePanel} aria-live="polite">Profile load ho rahi hai…</section>;
  }

  if (!draft) {
    return <section className={styles.profilePanel}><p className={styles.formError} role="alert">{error || 'Profile load nahi ho payi.'}</p></section>;
  }

  return (
    <section className={styles.profilePanel}>
      <div className={styles.profilePanelHeading}>
        <div>
          <span className={styles.sectionLabel}>RESUME &amp; CANDIDATE PROFILE</span>
          <h2>Apni experience ko apne control mein rakhein.</h2>
          <p>Resume text se sirf pehchane gaye details prefill honge. Har field aap manually edit kar sakte hain.</p>
        </div>
      </div>
      <form className={styles.resumeUpload} onSubmit={handleUpload}>
        <div className={styles.uploadSymbol}><FileSearch size={20} /></div>
        <div className={styles.uploadCopy}>
          <strong>{profile?.resumeOriginalFileName || 'Resume upload karein'}</strong>
          <span>PDF, DOC, DOCX · maximum 10 MB · scanned PDFs ke liye OCR abhi enabled nahi hai</span>
          {profile?.resumeUploadedAtUtc && <small>Uploaded {new Date(profile.resumeUploadedAtUtc).toLocaleString()}</small>}
        </div>
        <input
          ref={uploadInputRef}
          aria-label="Resume file"
          type="file"
          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={event => setResume(event.target.files?.[0] || null)}
        />
        <button className={styles.submitButton} type="submit" disabled={pending}>{pending ? 'Processing…' : 'Upload & extract'}</button>
        {profile?.resumeOriginalFileName && (
          <div className={styles.resumeActions}>
            <a href="/api/careerpilot/resume">Download resume</a>
            <button type="button" onClick={handleDeleteResume} disabled={pending}>Delete resume</button>
          </div>
        )}
      </form>

      {notice && <p className={styles.formSuccess} role="status">{notice}</p>}
      {error && <p className={styles.formError} role="alert">{error}</p>}

      <form className={styles.profileForm} onSubmit={handleSave}>
        <label>Candidate name<input name="candidateName" value={draft.candidateName} onChange={updateField} maxLength={120} /></label>
        <label>Email<input type="email" name="email" value={draft.email} onChange={updateField} maxLength={256} /></label>
        <label>Mobile<input type="tel" name="mobile" value={draft.mobile} onChange={updateField} maxLength={40} /></label>
        <label>Current company<input name="currentCompany" value={draft.currentCompany} onChange={updateField} maxLength={160} /></label>
        <label>Current designation<input name="currentDesignation" value={draft.currentDesignation} onChange={updateField} maxLength={160} /></label>
        <label>Total experience (years)<input type="number" name="totalYearsExperience" value={draft.totalYearsExperience} onChange={updateField} min="0" max="80" step="0.5" /></label>
        <label>Previous companies <small>Comma-separated</small><textarea name="previousCompanies" value={draft.previousCompanies} onChange={updateField} rows="2" /></label>
        <label>Previous designations <small>Comma-separated</small><textarea name="previousDesignations" value={draft.previousDesignations} onChange={updateField} rows="2" /></label>
        <label>Technical skills <small>Comma-separated</small><textarea name="technicalSkills" value={draft.technicalSkills} onChange={updateField} rows="2" /></label>
        <label>Programming languages <small>Comma-separated</small><textarea name="programmingLanguages" value={draft.programmingLanguages} onChange={updateField} rows="2" /></label>
        <label>Frameworks <small>Comma-separated</small><textarea name="frameworks" value={draft.frameworks} onChange={updateField} rows="2" /></label>
        <label>Databases <small>Comma-separated</small><textarea name="databases" value={draft.databases} onChange={updateField} rows="2" /></label>
        <label>Education <small>One item per line</small><textarea name="education" value={draft.education} onChange={updateField} rows="3" /></label>
        <label>Certifications <small>One item per line</small><textarea name="certifications" value={draft.certifications} onChange={updateField} rows="3" /></label>
        <label className={styles.fullWidth}>Job-search keywords <small>Editable; suggested from detected skills</small><textarea name="searchKeywords" value={draft.searchKeywords} onChange={updateField} rows="3" /></label>
        <button className={styles.submitButton} type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save profile'}</button>
      </form>
    </section>
  );
}

export default function CareerPilot({ path }) {
  const isAndroid = path === '/careerpilot/android';
  const isLogin = path === '/careerpilot/login';
  const isSignup = path === '/careerpilot/signup';
  const isWorkspace = path === '/careerpilot/app';

  return (
    <div className={styles.page}>
      <ProductHeader />
      {isLogin || isSignup ? <AccountPage initialMode={isSignup ? 'register' : 'login'} /> : isAndroid ? <AndroidStatusPage /> : isWorkspace ? <WorkspacePage /> : <ProductLanding />}
      <ProductFooter />
    </div>
  );
}
