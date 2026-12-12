import { createApp } from './app.js';
import { openDatabase } from './db.js';

const port = Number(process.env.PORT || 3000);
const host = process.env.IP || process.env.HOST || '127.0.0.1';
const trustProxy = process.env.FOODOPT_TRUST_PROXY === '1' ? 1 : false;

createApp(openDatabase(), { trustProxy }).listen(port, host, () => {
  console.log(`FoodOPT listening on ${host}:${port}`);
});
