import { DatabaseSync } from 'node:sqlite';

const roundIds = ['count', 'predict', 'level', 'tempo', 'split'];
const firstPuzzle = Date.UTC(2026, 6, 18);
const dayMs = 86_400_000;
const puzzleForDay = day => (day - firstPuzzle) / dayMs + 1;
const madridDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: 'numeric', day: 'numeric',
});

export function madridPuzzle(now = Date.now()) {
  const [day, month, year] = madridDate.format(now).split('/').map(Number);
  return puzzleForDay(Date.UTC(year, month - 1, day));
}

export function parseResult(result, now = Date.now()) {
  if (!result || typeof result.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(result.date)) return null;
  const day = Date.parse(result.date);
  const utcToday = Math.floor(now / dayMs) * dayMs;
  // The original game uses the player's local calendar day.
  if (!Number.isFinite(day) || day < firstPuzzle || Math.abs(day - utcToday) > dayMs
    || new Date(day).toISOString().slice(0, 10) !== result.date) return null;

  const input = result.scores;
  if (!input || typeof input !== 'object' || Object.keys(input).length !== roundIds.length) return null;
  const rounds = roundIds.map(id => input[id]);
  if (rounds.some(score => !Number.isInteger(score) || score < 0 || score > 100)) return null;

  return {
    puzzle: puzzleForDay(day),
    total: Math.round(rounds.reduce((sum, score) => sum + score, 0) / rounds.length),
  };
}

export function openScores(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS activity_scores (
      guild TEXT NOT NULL,
      puzzle INTEGER NOT NULL,
      player TEXT NOT NULL,
      score INTEGER NOT NULL,
      PRIMARY KEY (guild, puzzle, player)
    );
    CREATE TABLE IF NOT EXISTS daily_winners (
      guild TEXT NOT NULL,
      puzzle INTEGER NOT NULL,
      PRIMARY KEY (guild, puzzle)
    );
    CREATE TABLE IF NOT EXISTS reminders (
      channel TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      last_recap_message TEXT
    );
  `);
  // Queue today's existing scores when enabling announcements for the first time.
  const columns = new Set(db.prepare('PRAGMA table_info(activity_scores)').all().map(({ name }) => name));
  if (!columns.has('shared')) {
    db.exec('BEGIN');
    db.exec(`
      ALTER TABLE activity_scores ADD COLUMN shared INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE activity_scores ADD COLUMN eligible INTEGER NOT NULL DEFAULT 0;
    `);
    db.prepare('UPDATE activity_scores SET shared = 0, eligible = 1 WHERE puzzle = ?').run(madridPuzzle());
    db.exec('COMMIT');
  }
  const reminderColumns = new Set(db.prepare('PRAGMA table_info(reminders)').all().map(({ name }) => name));
  if (!reminderColumns.has('last_recap_message')) {
    db.exec('ALTER TABLE reminders ADD COLUMN last_recap_message TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS activity_scores_pending ON activity_scores(guild) WHERE shared = 0');
  const insert = db.prepare(`
    INSERT INTO activity_scores (guild, puzzle, player, score, shared, eligible)
    VALUES (?, ?, ?, ?, 0, ?) ON CONFLICT DO NOTHING
  `);
  const pending = db.prepare(`
    SELECT puzzle, player, score FROM activity_scores
    WHERE guild = ? AND shared = 0 ORDER BY rowid LIMIT 20
  `);
  const shared = db.prepare('UPDATE activity_scores SET shared = 1 WHERE guild = ? AND puzzle = ? AND player = ?');
  const nextClosedPuzzle = db.prepare(`
    SELECT MIN(puzzle) AS puzzle FROM activity_scores AS scores
    WHERE guild = ? AND puzzle <= ? AND eligible = 1
      AND NOT EXISTS (SELECT 1 FROM daily_winners WHERE guild = scores.guild AND puzzle = scores.puzzle)
  `);
  const markWinnerPosted = db.prepare('INSERT INTO daily_winners VALUES (?, ?)');
  const puzzleResults = db.prepare(`
    SELECT player, score FROM activity_scores
    WHERE guild = ? AND puzzle = ? AND eligible = 1
    ORDER BY score DESC, player ASC
  `);
  const activePuzzles = db.prepare(`
    SELECT DISTINCT puzzle FROM activity_scores
    WHERE guild = ? AND puzzle <= ? AND eligible = 1
    ORDER BY puzzle DESC
  `);
  const latest = db.prepare('SELECT MAX(puzzle) AS puzzle FROM activity_scores WHERE guild = ?');
  const leaders = db.prepare(`
    SELECT player, score, RANK() OVER (ORDER BY score DESC) AS rank
    FROM activity_scores WHERE guild = ? AND puzzle = ?
    ORDER BY score DESC, player ASC LIMIT 10
  `);
  const lastReminder = db.prepare('SELECT date FROM reminders WHERE channel = ?');
  const recordReminder = db.prepare(`
    INSERT INTO reminders (channel, date) VALUES (?, ?)
    ON CONFLICT(channel) DO UPDATE SET date = excluded.date
  `);
  const lastRecapMessage = db.prepare('SELECT last_recap_message FROM reminders WHERE channel = ?');
  const recordRecapMessage = db.prepare(`
    INSERT INTO reminders (channel, date, last_recap_message) VALUES (?, '', ?)
    ON CONFLICT(channel) DO UPDATE SET last_recap_message = excluded.last_recap_message
  `);
  return {
    lastReminder: channel => lastReminder.get(channel)?.date,
    recordReminder: (channel, date) => recordReminder.run(channel, date),
    lastRecapMessage: channel => lastRecapMessage.get(channel)?.last_recap_message || null,
    recordRecapMessage: (channel, messageId) => recordRecapMessage.run(channel, messageId),
    record(guild, player, puzzle, total, now = Date.now()) {
      const eligible = puzzle >= madridPuzzle(now);
      return Boolean(insert.run(guild, puzzle, player, total, Number(eligible)).changes);
    },
    pendingShares: guild => pending.all(guild),
    markShared: (guild, puzzle, player) => shared.run(guild, puzzle, player),
    nextRecap(guild, closedPuzzle) {
      const { puzzle } = nextClosedPuzzle.get(guild, closedPuzzle);
      if (puzzle === null) return null;
      const results = puzzleResults.all(guild, puzzle);
      let streak = 0;
      let expected = puzzle;
      for (const row of activePuzzles.all(guild, puzzle)) {
        if (row.puzzle !== expected) break;
        streak += 1;
        expected -= 1;
      }
      return { puzzle, streak, results };
    },
    markWinnerPosted: (guild, puzzle) => markWinnerPosted.run(guild, puzzle),
    leaderboard(guild, requestedPuzzle) {
      const puzzle = requestedPuzzle ?? latest.get(guild).puzzle;
      const entries = leaders.all(guild, puzzle);
      if (!entries.length) {
        return puzzle ? `No scores for Perceptle #${puzzle}.` : 'No Perceptle scores yet.';
      }
      const rows = entries.map(({ player, score, rank }) => `${rank}. <@${player}> · **${score}/100**`);
      return [`**Perceptle #${puzzle} leaderboard**`, ...rows].join('\n');
    },
    close: () => db.close(),
  };
}
