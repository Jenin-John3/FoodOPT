import { openDatabase, transaction } from './db.js';
import { emailFrom, hashPassword, token, validEmail } from './security.js';

const args = process.argv.slice(2);
const demo = args.length === 1 && args[0] === '--demo';
const [organization, adminEmail, timeZone = 'Asia/Kolkata'] = demo
  ? ['Maple Hall Hostel', 'admin@maple.example']
  : args;
const email = emailFrom(adminEmail);

if (!organization?.trim() || organization.trim().length > 100 || !validEmail(email) || args.length > 3) {
  console.error('Usage: npm run setup -- "Hostel Name" admin@example.edu "Asia/Kolkata"');
  process.exit(1);
}

try {
  new Intl.DateTimeFormat('en', { timeZone });
} catch {
  console.error('Enter a valid IANA time zone, such as Asia/Kolkata.');
  process.exit(1);
}

const people = [{ name: 'Canteen Admin', email, role: 'admin' }];
if (demo) {
  people.push(
    { name: 'Sam Student', email: 'student@maple.example', role: 'student' },
    { name: 'Rina Patel', email: 'rina@maple.example', role: 'student', sample: true },
    { name: 'Alex Martin', email: 'alex@maple.example', role: 'student', sample: true },
    { name: 'Canteen Chef', email: 'chef@maple.example', role: 'chef' }
  );
}

for (const person of people) {
  person.password = token();
  person.passwordHash = await hashPassword(person.password);
}

const db = openDatabase();
try {
  transaction(db, () => {
    const organizationId = db.prepare('INSERT INTO organizations (name, time_zone) VALUES (?, ?)')
      .run(organization.trim(), timeZone).lastInsertRowid;
    const insert = db.prepare('INSERT INTO members (organization_id, name, email, role, password_hash) VALUES (?, ?, ?, ?, ?)');
    for (const person of people) insert.run(organizationId, person.name, person.email, person.role, person.passwordHash);
  });
} catch (error) {
  if (error.errcode !== 2067) throw error;
  console.error('That organization name or email address is already registered.');
  process.exit(1);
} finally {
  db.close();
}

console.log(`Created ${organization.trim()}. Save these initial passwords.`);
for (const person of people.filter(person => !person.sample)) {
  console.log(`${person.role}  ${person.email}  ${person.password}`);
}
