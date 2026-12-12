import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { request } from './api.js';
import { Brand, Message, roles } from './ui.jsx';
import { MealBoard } from './meals.jsx';
import { Members, Security } from './settings.jsx';
import './styles.css';

function SignIn({ activate = false, onLogin }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const { state } = useLocation();

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await request(activate ? '/activate' : '/login', 'POST', values);
      if (activate) {
        navigate('/login', { replace: true, state: { activated: true } });
      } else {
        onLogin(await request('/me'));
        navigate('/', { replace: true });
      }
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-layout">
    <header className="shell-header">
      <div className="shell-inner"><Link to="/login" className="home-link"><Brand /></Link></div>
    </header>
    <main className="auth-content">
      <section className="auth-form" aria-labelledby="auth-title">
        <h1 id="auth-title">{activate ? 'Activate account' : 'Sign in'}</h1>
        <p className="muted">{activate ? 'Enter the email and invite code from your hostel administrator.' : 'Use your hostel account to access the meal register.'}</p>
        {!activate && state?.activated && <Message notice="Your account is ready. Sign in with your new password." />}
        <form onSubmit={submit} className="stack">
          <label>Email address<input required type="email" name="email" autoComplete="email" maxLength={254} /></label>
          {activate && <label>Invite code<input required name="code" autoComplete="off" spellCheck={false} maxLength={128} /></label>}
          <label>{activate ? 'Create a password' : 'Password'}
            <input required type="password" name="password" autoComplete={activate ? 'new-password' : 'current-password'} minLength={activate ? 15 : undefined} maxLength={128} />
            {activate && <span className="field-hint">At least 15 characters.</span>}
          </label>
          <Message error={error} />
          <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : activate ? 'Activate account' : 'Sign in'}</button>
        </form>
        <p className="auth-link">{activate ? 'Already activated?' : 'Have an invite code?'} <Link to={activate ? '/login' : '/activate'}>{activate ? 'Sign in' : 'Activate your account'}</Link></p>
      </section>
    </main>
  </div>;
}

function Workspace({ member, onLogout, onMemberChange }) {
  const student = member.role === 'student';
  const admin = member.role === 'admin';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const home = student ? '/meals' : '/kitchen';

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await request('/logout', 'POST');
      onLogout();
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="workspace">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="shell-header">
      <div className="shell-inner">
        <Link to={home} className="home-link" aria-label="FoodOPT home"><Brand /></Link>
        <span className="organization">{member.organization}</span>
        <button type="button" onClick={logout} disabled={busy} className="sign-out">{busy ? 'Signing out…' : 'Sign out'}</button>
      </div>
      <nav className="shell-inner workspace-nav" aria-label="Main navigation">
        <NavLink to={home}>{student ? 'My meals' : 'Kitchen register'}</NavLink>
        {admin && <NavLink to="/admin">Members</NavLink>}
        <NavLink to="/security">Security</NavLink>
        <span className="workspace-role">{roles[member.role]}</span>
      </nav>
    </header>
    <main className="content" id="main-content" tabIndex={-1}>
      <Message error={error} />
      <Routes>
        <Route path={home} element={<MealBoard key={member.id} member={member} />} />
        {admin && <Route path="/admin" element={<Members />} />}
        <Route path="/security" element={<Security member={member} onMemberChange={onMemberChange} />} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Routes>
    </main>
  </div>;
}

function App() {
  const [member, setMember] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let mounted = true;
    request('/me').then(account => {
      if (mounted) setMember(account);
    }).catch(problem => {
      if (mounted && problem.status !== 401) setError(problem.message);
    }).finally(() => {
      if (mounted) setLoading(false);
    });

    function sessionEnded() {
      setMember(null);
    }
    window.addEventListener('foodopt-session-ended', sessionEnded);
    return () => {
      mounted = false;
      window.removeEventListener('foodopt-session-ended', sessionEnded);
    };
  }, [attempt]);

  if (loading || error) return <main className="startup">
    <Brand />
    {loading ? <p role="status">Loading FoodOPT…</p> : <>
      <Message error={error} />
      <button className="button" onClick={() => { setError(''); setLoading(true); setAttempt(value => value + 1); }}>Try again</button>
    </>}
  </main>;
  if (member) return <Workspace member={member} onLogout={() => setMember(null)} onMemberChange={setMember} />;
  return <Routes>
    <Route path="/login" element={<SignIn key="login" onLogin={setMember} />} />
    <Route path="/activate" element={<SignIn key="activate" activate />} />
    <Route path="*" element={<Navigate to="/login" replace />} />
  </Routes>;
}

createRoot(document.getElementById('root')).render(<BrowserRouter><App /></BrowserRouter>);
