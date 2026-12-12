# FoodOPT

FoodOPT lets hostel students tell the canteen which meals they plan to skip. The kitchen sees how many portions to prepare for breakfast, lunch, and dinner.

[Open the hosted FoodOPT demo](https://foodopt.alwaysdata.net/)

## Working flow

1. **Register the hostel.** A server operator runs the setup command to create the organization, set its time zone, and create its first administrator. The command prints a randomly generated initial password.
2. **Invite members.** The administrator uses **Members** to add each verified member’s email and assign their role. The member opens **Activate your account** and uses their email and single-use invite code to set a password. Invites expire after 72 hours.
3. **Record a choice.** A student opens **My meals**, picks a date, and opts out before the meal’s cutoff. They can undo the choice up to the cutoff. The app plans for today and the following six days.
4. **Plan portions.** Canteen staff open the **Kitchen register** and choose the date. For each meal, portions equal active students minus opt-outs. Staff can see the daily total, download meal counts as CSV, or print the register. The kitchen sees counts, and the student’s choices stay in their own meal view.
5. **Manage access.** Members can change their password on **Security**. Administrators can disable or restore member access. Disabling a member revokes their sessions and any pending invite immediately.

## How the frontend and backend work

The React frontend sends requests to the Express API. At sign-in, the server checks the password and sets an HTTP-only session cookie. The server reads that session to identify the member and scope each request to the member’s role and organization.

`PUT /api/meals/:date/:meal` checks the student role, date, and cutoff before writing a change. SQLite stores one row per skipped meal. Undo removes that row. `GET /api/meals` returns the student’s own choices or, for a kitchen user, the organization’s aggregate counts. Only activated, enabled student accounts count toward portions.

## Run locally

Install Node.js 24 or newer. From this folder, run these commands for a demo organization.

```sh
npm install
npm run setup -- --demo
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The setup command prints separate, randomly generated passwords for the demo administrator, student, and chef. Run setup once for each organization and save the credentials it prints.

To register your own hostel, run the following in place of the demo setup command. Use the actual administrator email and hostel time zone.

```sh
npm run setup -- "Maple Hall Hostel" admin@college.edu "Asia/Kolkata"
```

## Meal schedule

| Meal | Service | Opt-out cutoff |
| --- | --- | --- |
| Breakfast | 08:00–09:00 | 07:00 |
| Lunch | 12:30–14:00 | 11:00 |
| Dinner | 19:00–20:30 | 17:00 |

The schedule uses the organization’s time zone. The times are defined in `server/meals.js`.

## Project structure

- `src/` contains the React pages and monochrome styling.
- `server/app.js` handles authentication, organization permissions, meals, and the roster.
- `server/db.js` creates the SQLite tables for organizations, members, sessions, and meal opt-outs.
- `server/setup.js` registers an organization and its first administrator.

SQLite is built into Node.js and creates `data/foodopt.sqlite` automatically. Set `FOODOPT_DB` to use a different file. The server checks role and organization on protected routes, hashes passwords with scrypt, and stores only hashes of invite and session tokens. Sign-in attempts are rate limited and sessions expire after eight hours. See the [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) guidance.

## Build and test

```sh
npm test
npm run build
npm start
```

`npm start` serves the built app at [http://127.0.0.1:3000](http://127.0.0.1:3000) by default. For a hosted instance, serve it over HTTPS and set `NODE_ENV=production` to enable secure session cookies.

## Deploy on alwaysdata Free

The personal Free plan supports Node.js 24 sites with persistent storage and HTTPS on an `alwaysdata.net` address. It is suitable for a noncommercial project demo. [Plan details](https://www.alwaysdata.com/en/offers/) · [Node.js site configuration](https://help.alwaysdata.com/en/docs/web-hosting/languages/nodejs/configuration/)

1. In alwaysdata, select Node.js 24 under **Environment → Node.js**. Connect to the account over [SSH](https://help.alwaysdata.com/en/docs/web-hosting/remote-access/ssh/).
2. Clone the project, install the pinned dependencies, and build the frontend.

   ```sh
   git clone https://github.com/Jenin-John3/FoodOPT.git
   cd FoodOPT
   npm ci
   ```

   Build the frontend locally with `npm ci` and `npm run build`, then upload it with `scp -r dist ACCOUNT@ssh-ACCOUNT.alwaysdata.net:FoodOPT/`. The Free plan can run the app even when its memory limit stops the Vite build.

3. Create the first organization and admin on the host. Save the generated password privately.

   ```sh
   mkdir -p "$HOME/foodopt-data"
   FOODOPT_DB="$HOME/foodopt-data/foodopt.sqlite" npm run setup -- "Maple Hall Hostel" admin@college.edu "Asia/Kolkata"
   ```

4. In **Web → Sites**, configure your `alwaysdata.net` address as a Node.js site. Select Node.js 24, enter `FoodOPT` as the working directory relative to the account’s home folder, and set the command to `node server/index.js`. Enable the setting that redirects HTTP to HTTPS. The host supplies the listening address and port.
5. Set the following site environment variables, replacing `ACCOUNT` with your alwaysdata account name. The trusted proxy setting is for alwaysdata’s single reverse proxy, which replaces forwarded headers. [Proxy documentation](https://help.alwaysdata.com/en/docs/web-hosting/sites/http-stack/)

   ```text
   NODE_ENV=production
   FOODOPT_TRUST_PROXY=1
   FOODOPT_DB=/home/ACCOUNT/foodopt-data/foodopt.sqlite
   ```

For later updates, pull the new commit, run `npm ci` on the host, rebuild and upload `dist`, then restart the site. Keep the same `FOODOPT_DB` path across deployments.
