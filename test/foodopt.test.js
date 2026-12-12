import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { hashPassword } from '../server/security.js';

test('invites, meal counts and security follow organization and role boundaries', async t => {
  const db = openDatabase(':memory:');
  const password = 'sample-password-for-tests';
  const hash = await hashPassword(password);
  let now = new Date('2026-12-12T07:00:00Z');
  db.exec(`
    INSERT INTO organizations VALUES (1, 'Maple Hall', 'UTC'), (2, 'Oak Hall', 'UTC');
  `);
  const insert = db.prepare('INSERT INTO members (organization_id, name, email, role, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run(1, 'Owner', 'admin@maple.example', 'admin', hash);
  insert.run(1, 'Chef', 'chef@maple.example', 'chef', hash);
  insert.run(2, 'Other owner', 'admin@oak.example', 'admin', hash);
  const otherStudent = insert.run(2, 'Other student', 'student@oak.example', 'student', hash).lastInsertRowid;

  const server = createApp(db, { now: () => now }).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(() => { db.close(); resolve(); })));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function api(path, { cookie, body, method = 'GET', verified = true } = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(cookie && { Cookie: cookie }),
        ...(method !== 'GET' && { 'Content-Type': 'application/json' }),
        ...(verified && { 'X-FoodOPT-Request': '1' })
      },
      body: method === 'GET' ? undefined : JSON.stringify(body || {})
    });
    const setCookie = response.headers.get('set-cookie');
    return { status: response.status, data: await response.json(), cookie: setCookie?.split(';')[0], setCookie };
  }

  const post = (path, body, cookie) => api(path, { method: 'POST', body, cookie });
  const login = (email, value = password) => post('/login', { email, password: value });
  const day = '2026-12-12';
  const lunchPath = `/meals/${day}/lunch`;
  const studentEmail = 'student@maple.example';

  assert.equal((await api('/meals')).status, 401);
  assert.equal((await login(studentEmail)).status, 401);
  assert.equal((await post('/activate', { email: studentEmail, code: 'unissued', password })).status, 400);

  const adminLogin = await login('admin@maple.example');
  assert.equal(adminLogin.status, 200);
  assert.match(adminLogin.setCookie, /HttpOnly/);
  assert.match(adminLogin.setCookie, /SameSite=Strict/);
  const admin = adminLogin.cookie;
  const chef = (await login('chef@maple.example')).cookie;
  const otherAdmin = (await login('admin@oak.example')).cookie;

  assert.equal((await api('/members', { cookie: chef })).status, 403);
  const invite = await post('/members', { name: 'Student', email: studentEmail, role: 'student' }, admin);
  assert.equal(invite.status, 201);
  const activate = code => post('/activate', { email: studentEmail, code, password });
  assert.equal((await activate(invite.data.code)).status, 200);
  assert.equal((await activate(invite.data.code)).status, 400);

  const student = (await login(studentEmail)).cookie;
  assert.ok(student);
  assert.equal((await api('/members', { cookie: student })).status, 403);
  assert.equal((await api(`/members/${otherStudent}`, { cookie: admin, method: 'PATCH', body: { enabled: false } })).status, 404);
  const member = (await api('/members', { cookie: admin })).data.find(row => row.email === studentEmail);
  assert.equal(member.status, 'active');

  const optOut = (cookie, skipped, path = lunchPath, verified = true) => api(path, { cookie, verified, method: 'PUT', body: { skipped } });
  assert.equal((await optOut(chef, true)).status, 403);
  assert.equal((await optOut(student, true, lunchPath, false)).status, 403);
  assert.equal((await optOut(student, true, `/meals/${day}/breakfast`)).status, 409);
  assert.equal((await optOut(student, true)).status, 200);
  assert.equal((await optOut(student, true)).status, 200);
  const lunch = async cookie => (await api('/meals', { cookie })).data.meals.find(meal => meal.id === 'lunch');
  assert.equal((await lunch(student)).skipped, true);
  assert.equal((await lunch(chef)).skipped, 1);
  assert.equal((await lunch(chef)).expected, 0);
  assert.equal((await lunch(otherAdmin)).expected, 1);
  assert.equal((await optOut(student, false)).status, 200);
  assert.equal((await lunch(chef)).expected, 1);

  const newPassword = 'different-password-for-tests';
  const change = await post('/password', { currentPassword: password, newPassword }, student);
  assert.equal(change.status, 200);
  assert.equal((await api('/me', { cookie: student })).status, 401);
  assert.equal((await login(studentEmail, newPassword)).status, 200);
  assert.equal((await api(`/members/${member.id}`, { cookie: admin, method: 'PATCH', body: { enabled: false } })).status, 200);
  assert.equal((await api('/me', { cookie: change.cookie })).status, 401);
  assert.equal((await login(studentEmail, newPassword)).status, 401);
  assert.equal((await lunch(chef)).expected, 0);

  now = new Date('2026-12-12T15:00:00Z');
  assert.equal((await api('/me', { cookie: chef })).status, 401);
});
