import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { transaction } from './db.js';
import { meals, mealWindow } from './meals.js';
import { digest, emailFrom, hashPassword, matchesPassword, token, validEmail, validPassword } from './security.js';

const hour = 60 * 60 * 1000;
const sessionDuration = 8 * hour;
const inviteDuration = 72 * hour;
const frontend = fileURLToPath(new URL('../dist/', import.meta.url));
const indexPage = fileURLToPath(new URL('../dist/index.html', import.meta.url));
const memberFields = `m.id, m.name, m.email, m.role,
  o.id AS organizationId, o.name AS organization, o.time_zone AS timeZone`;

export function createApp(db, { secure = process.env.NODE_ENV === 'production', trustProxy = false, now = () => new Date() } = {}) {
  const app = express();
  const api = express.Router();
  const cookieName = secure ? '__Host-foodopt' : 'foodopt';
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure, path: '/' };
  const authLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Please try again in 15 minutes.' }
  });

  app.set('trust proxy', trustProxy);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: { upgradeInsecureRequests: secure ? [] : null }
    },
    strictTransportSecurity: secure
  }));
  app.use(cookieParser());
  app.use('/api', api);

  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
        (!req.is('application/json') || req.get('X-FoodOPT-Request') !== '1')) {
      return res.status(403).json({ error: 'This request could not be verified.' });
    }
    next();
  });
  api.use(express.json({ limit: '8kb' }));

  function startSession(res, memberId) {
    const value = token();
    const expires = now().getTime() + sessionDuration;
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now().getTime());
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(value), memberId, expires);
    res.cookie(cookieName, value, { ...cookieOptions, maxAge: sessionDuration });
  }

  function findMember(req, res, next) {
    const value = req.cookies[cookieName];
    if (typeof value === 'string') {
      req.sessionHash = digest(value);
      req.member = db.prepare(`
        SELECT ${memberFields}, s.expires AS sessionExpires FROM sessions s
        JOIN members m ON s.member_id = m.id
        JOIN organizations o ON m.organization_id = o.id
        WHERE s.token_hash = ? AND s.expires > ? AND m.enabled = 1
      `).get(req.sessionHash, now().getTime());
    }
    if (!req.member) return res.status(401).json({ error: 'Sign in to continue.' });
    next();
  }

  function allow(...roles) {
    return (req, res, next) => {
      if (!roles.includes(req.member.role)) {
        return res.status(403).json({ error: 'Your role does not have access to this page.' });
      }
      next();
    };
  }

  api.post('/login', authLimit, async (req, res) => {
    const email = emailFrom(req.body?.email);
    const password = req.body?.password;
    const message = 'The email or password is incorrect.';
    if (!validEmail(email) || !validPassword(password)) return res.status(401).json({ error: message });

    const member = db.prepare('SELECT id, password_hash FROM members WHERE email = ? AND enabled = 1').get(email);
    if (!(await matchesPassword(password, member?.password_hash))) {
      return res.status(401).json({ error: message });
    }

    const current = db.prepare('SELECT password_hash FROM members WHERE id = ? AND enabled = 1').get(member.id);
    if (current?.password_hash !== member.password_hash) return res.status(401).json({ error: message });

    const oldSession = req.cookies[cookieName];
    if (typeof oldSession === 'string') db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(oldSession));
    startSession(res, member.id);
    res.json({ ok: true });
  });

  api.post('/activate', authLimit, async (req, res) => {
    const email = emailFrom(req.body?.email);
    const code = req.body?.code;
    const password = req.body?.password;
    if (!validEmail(email) || typeof code !== 'string' || !validPassword(password)) {
      return res.status(400).json({ error: 'Enter your email, invite code and a password of 15 to 128 characters.' });
    }

    const codeHash = digest(code.trim());
    const message = 'This invite is invalid or expired. Ask your administrator for a new code.';
    const member = db.prepare(`
      SELECT id FROM members WHERE email = ? AND enabled = 1 AND password_hash IS NULL
      AND invite_hash = ? AND invite_expires > ?
    `).get(email, codeHash, now().getTime());
    if (!member) return res.status(400).json({ error: message });

    const passwordHash = await hashPassword(password);
    const result = db.prepare(`
      UPDATE members SET password_hash = ?, invite_hash = NULL, invite_expires = NULL
      WHERE id = ? AND enabled = 1 AND password_hash IS NULL AND invite_hash = ? AND invite_expires > ?
    `).run(passwordHash, member.id, codeHash, now().getTime());
    if (!result.changes) return res.status(400).json({ error: message });
    res.json({ ok: true });
  });

  api.use(findMember);
  api.get('/me', (req, res) => res.json(req.member));

  api.post('/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionHash);
    res.clearCookie(cookieName, cookieOptions).json({ ok: true });
  });

  api.post('/password', authLimit, async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!validPassword(newPassword) || !validPassword(currentPassword) || newPassword === currentPassword) {
      return res.status(400).json({ error: 'Use a different new password of 15 to 128 characters.' });
    }
    const { id } = req.member;
    const member = db.prepare('SELECT password_hash FROM members WHERE id = ?').get(id);
    if (!(await matchesPassword(currentPassword, member.password_hash))) {
      return res.status(401).json({ error: 'The current password is incorrect.' });
    }

    const passwordHash = await hashPassword(newPassword);
    const saved = transaction(db, () => {
      const result = db.prepare('UPDATE members SET password_hash = ? WHERE id = ? AND password_hash = ? AND enabled = 1')
        .run(passwordHash, id, member.password_hash);
      if (result.changes) db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id);
      return result.changes;
    });
    if (!saved) return res.status(409).json({ error: 'Your account changed. Sign in and try again.' });
    startSession(res, id);
    res.json({ ok: true, sessionExpires: now().getTime() + sessionDuration });
  });

  api.get('/meals', (req, res) => {
    const { id, organizationId, role, timeZone } = req.member;
    const { today, time, dates } = mealWindow(timeZone, now());
    const date = req.query.date ?? today;
    if (!dates.includes(date)) return res.status(400).json({ error: 'Choose a date within the next seven days.' });

    const selectedMeals = meals.map(meal => ({ ...meal, closed: date === today && time >= meal.deadline }));
    if (role === 'student') {
      const optOuts = db.prepare('SELECT meal FROM opt_outs WHERE member_id = ? AND meal_date = ?').all(id, date);
      return res.json({
        date, today, dates,
        meals: selectedMeals.map(meal => ({ ...meal, skipped: optOuts.some(row => row.meal === meal.id) }))
      });
    }

    const students = db.prepare(`
      SELECT COUNT(*) AS count FROM members
      WHERE organization_id = ? AND role = 'student' AND enabled = 1 AND password_hash IS NOT NULL
    `).get(organizationId).count;
    const optOuts = db.prepare(`
      SELECT o.meal, COUNT(*) AS count FROM opt_outs o JOIN members m ON o.member_id = m.id
      WHERE m.organization_id = ? AND m.role = 'student' AND m.enabled = 1 AND m.password_hash IS NOT NULL
      AND o.meal_date = ? GROUP BY o.meal
    `).all(organizationId, date);
    res.json({
      date, today, dates, students,
      meals: selectedMeals.map(meal => {
        const skipped = optOuts.find(row => row.meal === meal.id)?.count ?? 0;
        return { ...meal, skipped, expected: students - skipped };
      })
    });
  });

  api.put('/meals/:date/:meal', allow('student'), (req, res) => {
    const { date, meal: mealId } = req.params;
    const { skipped } = req.body || {};
    const meal = meals.find(item => item.id === mealId);
    const { today, time, dates } = mealWindow(req.member.timeZone, now());
    if (!meal || !dates.includes(date) || typeof skipped !== 'boolean') {
      return res.status(400).json({ error: 'Choose a valid meal within the next seven days.' });
    }
    if (date === today && time >= meal.deadline) {
      return res.status(409).json({ error: 'The cutoff for this meal has passed.' });
    }
    const sql = skipped
      ? 'INSERT OR IGNORE INTO opt_outs (member_id, meal_date, meal) VALUES (?, ?, ?)'
      : 'DELETE FROM opt_outs WHERE member_id = ? AND meal_date = ? AND meal = ?';
    db.prepare(sql).run(req.member.id, date, mealId);
    res.json({ ok: true });
  });

  api.get('/members', allow('admin'), (req, res) => {
    const members = db.prepare(`
      SELECT id, name, email, role, enabled,
      CASE WHEN password_hash IS NOT NULL THEN 'active'
        WHEN invite_expires > ? THEN 'invited' ELSE 'expired' END AS status
      FROM members WHERE organization_id = ? ORDER BY name COLLATE NOCASE
    `).all(now().getTime(), req.member.organizationId);
    res.json(members);
  });

  api.post('/members', allow('admin'), (req, res) => {
    const { role } = req.body || {};
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = emailFrom(req.body?.email);
    if (!name || name.length > 80 || !validEmail(email) || !['student', 'chef'].includes(role)) {
      return res.status(400).json({ error: 'Enter a name, valid email and member role.' });
    }
    const code = token();
    const result = db.prepare(`
      INSERT OR IGNORE INTO members (organization_id, name, email, role, invite_hash, invite_expires)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(req.member.organizationId, name, email, role, digest(code), now().getTime() + inviteDuration);
    if (!result.changes) return res.status(409).json({ error: 'This email cannot be invited. Check the member list and email address.' });
    res.status(201).json({ email, code });
  });

  api.post('/members/:id/invite', allow('admin'), (req, res) => {
    const code = token();
    const member = db.prepare(`
      UPDATE members SET invite_hash = ?, invite_expires = ?
      WHERE id = ? AND organization_id = ? AND enabled = 1 AND password_hash IS NULL AND role != 'admin'
      RETURNING email
    `).get(digest(code), now().getTime() + inviteDuration, req.params.id, req.member.organizationId);
    if (!member) return res.status(404).json({ error: 'No pending invitation was found for this member.' });
    res.json({ email: member.email, code });
  });

  api.patch('/members/:id', allow('admin'), (req, res) => {
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'Choose a valid access status.' });
    const { enabled } = req.body;
    const member = transaction(db, () => {
      const updated = db.prepare(`
        UPDATE members SET enabled = ? WHERE id = ? AND organization_id = ? AND role != 'admin' RETURNING id
      `).get(Number(enabled), req.params.id, req.member.organizationId);
      if (updated && !enabled) {
        db.prepare('DELETE FROM sessions WHERE member_id = ?').run(updated.id);
        db.prepare('UPDATE members SET invite_hash = NULL, invite_expires = NULL WHERE id = ?').run(updated.id);
      }
      return updated;
    });
    if (!member) return res.status(404).json({ error: 'This member could not be updated.' });
    res.json({ ok: true });
  });

  api.use((_req, res) => res.status(404).json({ error: 'This page could not be found.' }));
  app.use(express.static(frontend));
  app.get('/{*path}', (_req, res) => res.sendFile(indexPage));
  app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status === 400 ? 'The request could not be read.' : 'The request could not be completed.' });
  });
  return app;
}
