// Forge SQL on SQLite (node:sqlite), translating the few MySQL-only bits the app uses.
import { DatabaseSync } from 'node:sqlite';

export const db = new DatabaseSync(':memory:');
export const statements = [];

export const fix = (q) => q
  .replace(/,\s*KEY\s+\w+\s*\([^)]*\)/g, '') // inline secondary keys in CREATE TABLE
  .replace(/DELETE FROM (\w+) LIMIT \d+/g, 'DELETE FROM $1')
  .replace(/ON DUPLICATE KEY UPDATE/g, 'ON CONFLICT DO UPDATE SET')
  .replace(/VALUES\((\w+)\)/g, 'excluded.$1')
  .replace(/INSERT IGNORE/g, 'INSERT OR IGNORE');

const bind = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);

export const sql = {
  prepare(q) {
    let params = [];
    const self = {
      bindParams(...p) {
        params = p.map(bind);
        return self;
      },
      async execute() {
        statements.push(q);
        const st = db.prepare(fix(q));
        if (/^\s*SELECT/i.test(q)) return { rows: st.all(...params) };
        st.run(...params);
        return { rows: [] };
      },
    };
    return self;
  },
};

const queue = [];
export const migrationRunner = {
  done: new Set(),
  enqueue(name, ddl) {
    queue.push([name, ddl]);
    return migrationRunner;
  },
  async run() {
    for (const [name, ddl] of queue) {
      if (!migrationRunner.done.has(name)) {
        db.exec(fix(ddl));
        migrationRunner.done.add(name);
      }
    }
    return [...migrationRunner.done];
  },
};
