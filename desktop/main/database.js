const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { answer, answerAtOnce, hear } = require('./bridge');
const { folder } = require('./paths');

/** The same tables as on a phone, and beside them the small notes a phone keeps in MMKV. */
let base;
let notes;

const prepared = new Map();
function prepare(query) {
  let statement = prepared.get(query);
  if (!statement) {
    statement = base.prepare(query);
    statement.setReturnArrays(true);
    if (prepared.size > 200) prepared.clear();
    prepared.set(query, statement);
  }
  return statement;
}

function open(name) {
  const opened = new DatabaseSync(path.join(folder('data'), name));
  opened.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
  return opened;
}

/** Brings the tables up to date; `steps` are the migrations of the app, in their order. */
function migrate(steps) {
  base.exec('CREATE TABLE IF NOT EXISTS holy_steps (tag TEXT PRIMARY KEY)');
  const done = new Set(
    base
      .prepare('SELECT tag FROM holy_steps')
      .all()
      .map(({ tag }) => tag),
  );
  for (const { tag, sql } of steps) {
    if (done.has(tag)) continue;
    base.exec('BEGIN');
    try {
      for (const statement of sql.split('--> statement-breakpoint')) base.exec(statement);
      base.prepare('INSERT INTO holy_steps VALUES (?)').run(tag);
      base.exec('COMMIT');
    } catch (error) {
      base.exec('ROLLBACK');
      throw error;
    }
  }
}

function install() {
  base = open('holy.db');
  notes = open('notes.db');
  notes.exec('CREATE TABLE IF NOT EXISTS notes (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

  answer('db:migrate', migrate);
  answer('db:query', (query, params, method) => {
    const statement = prepare(query);
    if (method === 'run') {
      statement.run(...params);
      return [];
    }
    const rows = statement.all(...params);
    return method === 'get' ? (rows[0] ?? []) : rows;
  });

  const write = notes.prepare(
    'INSERT INTO notes VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  );
  const remove = notes.prepare('DELETE FROM notes WHERE key = ?');
  answerAtOnce('notes:all', () =>
    notes
      .prepare('SELECT key, value FROM notes')
      .all()
      .map(({ key, value }) => [key, value]),
  );
  hear('notes:set', (key, value) => {
    if (value === null) remove.run(key);
    else write.run(key, value);
  });
}

/** For what the main process itself wants to remember. */
function note(key, value) {
  if (value !== undefined) {
    notes
      .prepare('INSERT INTO notes VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
      .run(`pc.${key}`, JSON.stringify(value));
    return value;
  }
  const row = notes.prepare('SELECT value FROM notes WHERE key = ?').get(`pc.${key}`);
  return row ? JSON.parse(row.value) : undefined;
}

module.exports = { install, note };
