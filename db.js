const fs = require("fs");
const path = require("path");
const initSqlJs = require("sql.js");

const DB_FILE = path.join(__dirname, "quiz_app.db");

function createWrapper(SQL, rawDb) {
  function save() {
    const data = rawDb.export();
    fs.writeFileSync(DB_FILE, Buffer.from(data));
  }

  function run(sql, params = []) {
    const stmt = rawDb.prepare(sql);
    stmt.bind(params);
    while (stmt.step()) {
      // Advance statements that return rows
    }
    stmt.free();

    const idStmt = rawDb.prepare("SELECT last_insert_rowid() AS id");
    let lastInsertRowid = 0;
    if (idStmt.step()) {
      lastInsertRowid = Number(idStmt.getAsObject().id || 0);
    }
    idStmt.free();

    const changes = rawDb.getRowsModified();
    save();
    return { lastInsertRowid, changes };
  }

  function get(sql, params = []) {
    const stmt = rawDb.prepare(sql);
    stmt.bind(params);
    let row = null;
    if (stmt.step()) {
      row = stmt.getAsObject();
    }
    stmt.free();
    return row;
  }

  function all(sql, params = []) {
    const stmt = rawDb.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  return { rawDb, run, get, all, save };
}

function initSchema(wrapper) {
  wrapper.rawDb.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id TEXT NOT NULL,
      topic TEXT NOT NULL,
      source_text TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL,
      stem TEXT NOT NULL,
      options TEXT NOT NULL,
      correct_index INTEGER NOT NULL,
      explanation TEXT NOT NULL,
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL,
      score INTEGER NOT NULL,
      submitted_at TEXT NOT NULL,
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      selected_index INTEGER NOT NULL,
      FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );
  `);
  wrapper.save();
}

async function openDb() {
  const SQL = await initSqlJs();
  let rawDb;
  if (fs.existsSync(DB_FILE)) {
    const fileBuffer = fs.readFileSync(DB_FILE);
    rawDb = new SQL.Database(fileBuffer);
  } else {
    rawDb = new SQL.Database();
  }
  const wrapper = createWrapper(SQL, rawDb);
  initSchema(wrapper);
  return wrapper;
}

module.exports = { openDb, DB_FILE };