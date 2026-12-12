import { useEffect, useState } from 'react';
import { request } from './api.js';
import { Message, PageTitle, roles } from './ui.jsx';

export function Members() {
  const [members, setMembers] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [invite, setInvite] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let mounted = true;
    request('/members').then(data => {
      if (mounted) setMembers(data);
    }).catch(problem => {
      if (mounted) setError(problem.message);
    });
    return () => { mounted = false; };
  }, []);

  async function save(path, method, values, confirmation) {
    setBusy(true);
    setError('');
    setNotice('');
    setInvite(null);
    setCopied(false);
    try {
      const result = await request(path, method, values);
      if (result.code) {
        setInvite(result);
        setShowForm(false);
      } else {
        setNotice(confirmation);
      }
      setMembers(await request('/members'));
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  function inviteMember(event) {
    event.preventDefault();
    save('/members', 'POST', Object.fromEntries(new FormData(event.currentTarget)));
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(invite.code);
      setCopied(true);
    } catch {
      setError('Select the invite code and copy it manually.');
    }
  }

  return <>
    <div className="title-actions">
      <PageTitle title="Members">Manage student and canteen staff access.</PageTitle>
      <button type="button" className="button primary" onClick={() => setShowForm(value => !value)} aria-expanded={showForm}>
        {showForm ? 'Close form' : 'Invite member'}
      </button>
    </div>
    <Message error={error} notice={notice} />
    {showForm && <section className="panel">
      <h2>New invitation</h2>
      <p className="muted">Confirm the person belongs to your organization before sharing their invite code.</p>
      <form className="invite-form" onSubmit={inviteMember}>
        <label>Full name<input name="name" autoComplete="off" required maxLength={80} /></label>
        <label>Email address<input name="email" type="email" autoComplete="off" required maxLength={254} /></label>
        <label>Role<select name="role"><option value="student">Student</option><option value="chef">Canteen staff</option></select></label>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Create invite'}</button>
      </form>
    </section>}
    {invite && <section className="panel invite-result" aria-label="Invitation created">
      <h2>Invite for {invite.email}</h2>
      <p className="muted">Share this code privately with the member. They’ll use it on the account activation page within 72 hours.</p>
      <div className="code-row"><input aria-label="Invite code" value={invite.code} readOnly onFocus={event => event.target.select()} />
        <button type="button" className="button" onClick={copyInvite}>{copied ? 'Copied' : 'Copy code'}</button>
      </div>
    </section>}
    <section className="panel table-panel">
      <div className="panel-heading"><h2>Organization roster</h2>{members && <span className="muted">{members.length} {members.length === 1 ? 'member' : 'members'}</span>}</div>
      {members ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Organization roster">
        <table>
          <thead><tr><th scope="col">Member</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Access</th></tr></thead>
          <tbody>{members.map(member => <tr key={member.id}>
            <td><strong>{member.name}</strong><span className="muted member-email">{member.email}</span></td>
            <td>{roles[member.role]}</td>
            <td>{member.enabled ? { active: 'Active', invited: 'Invited', expired: 'Invite expired' }[member.status] : 'Disabled'}</td>
            <td>{member.role === 'admin' ? <span className="muted">Owner</span> : <div className="row-actions">
              {Boolean(member.enabled) && member.status !== 'active' && <button type="button" className="button small" disabled={busy} aria-label={`New code for ${member.name}`} onClick={() => save(`/members/${member.id}/invite`, 'POST')}>New code</button>}
              <button type="button" className="button small" disabled={busy} aria-label={`${member.enabled ? 'Disable' : 'Enable'} ${member.name}`} onClick={() => save(`/members/${member.id}`, 'PATCH', { enabled: !member.enabled }, member.enabled ? `${member.name}’s access was disabled.` : `${member.name}’s access was restored.`)}>
                {member.enabled ? 'Disable' : 'Enable'}
              </button>
            </div>}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="loading-row muted" role="status">{error ? 'The roster could not be loaded.' : 'Loading members…'}</p>}
    </section>
  </>;
}

export function Security({ member, onMemberChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const expires = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: member.timeZone
  }).format(new Date(member.sessionExpires));

  async function changePassword(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request('/password', 'POST', Object.fromEntries(new FormData(form)));
      onMemberChange({ ...member, sessionExpires: result.sessionExpires });
      form.reset();
      setNotice('Password updated. Your other sessions have been signed out.');
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <PageTitle title="Security">Account access and password.</PageTitle>
    <div className="settings-grid">
      <section className="panel">
        <h2>Organization access</h2>
        <dl>
          <div><dt>Organization</dt><dd>{member.organization}</dd></div>
          <div><dt>Signed in as</dt><dd>{member.email}</dd></div>
          <div><dt>Role</dt><dd>{roles[member.role]}</dd></div>
          <div><dt>Session expires</dt><dd>{expires}</dd></div>
        </dl>
      </section>
      <section className="panel">
        <h2>Change password</h2>
        <p className="muted">Changing your password signs out your other sessions.</p>
        <form className="stack password-form" onSubmit={changePassword}>
          <label>Current password<input required type="password" name="currentPassword" autoComplete="current-password" maxLength={128} /></label>
          <label>New password<input required type="password" name="newPassword" autoComplete="new-password" minLength={15} maxLength={128} /><span className="field-hint">At least 15 characters.</span></label>
          <Message error={error} notice={notice} />
          <button className="button primary" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
        </form>
      </section>
    </div>
  </>;
}
