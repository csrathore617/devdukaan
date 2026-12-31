import { runScheduledTasks } from '../../server/restaurant-api.js';

// Runs hourly (see netlify.toml).
export async function handler() {
  const done = await runScheduledTasks();
  return { statusCode: 200, body: JSON.stringify(done) };
}
