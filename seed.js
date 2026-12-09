const { openDb } = require("./db");

async function seed() {
    const db = await openDb();

    db.run("DELETE FROM answers");
    db.run("DELETE FROM attempts");
    db.run("DELETE FROM questions");
    db.run("DELETE FROM quizzes");

    const sampleNotes =
        "Normalization in relational databases reduces data redundancy and prevents anomalies. " +
        "First Normal Form (1NF) requires atomic column values and no repeating groups. " +
        "Second Normal Form (2NF) requires 1NF and removes partial dependencies on composite keys. " +
        "Third Normal Form (3NF) requires 2NF and eliminates transitive dependencies.";

    const quizResult = db.run(
        "INSERT INTO quizzes (owner_id, topic, source_text) VALUES (?, ?, ?)",
        ["tutor_alice", "Database Normalization (1NF, 2NF, 3NF)", sampleNotes]
    );
    const quizId = quizResult.lastInsertRowid;

    const q1 = db.run(
        "INSERT INTO questions (quiz_id, stem, options, correct_index, explanation) VALUES (?, ?, ?, ?, ?)",
        [
            quizId,
            "Which normal form eliminates transitive dependencies among non-key attributes?",
            JSON.stringify([
                "Third Normal Form (3NF)",
                "First Normal Form (1NF)",
                "Second Normal Form (2NF)",
                "Unnormalized Form"
            ]),
            0,
            "Option A (3NF) is correct because it removes transitive dependencies after 2NF is satisfied."
        ]
    );

    const q2 = db.run(
        "INSERT INTO questions (quiz_id, stem, options, correct_index, explanation) VALUES (?, ?, ?, ?, ?)",
        [
            quizId,
            "What does First Normal Form (1NF) require in a table?",
            JSON.stringify([
                "Atomic column values and no repeating groups",
                "No foreign keys in any table",
                "Only numeric primary keys",
                "Denormalized duplicate rows"
            ]),
            0,
            "Option A is correct because 1NF requires atomic cell values and eliminates repeating groups."
        ]
    );

    const attemptResult = db.run(
        "INSERT INTO attempts (quiz_id, score, submitted_at) VALUES (?, ?, ?)",
        [quizId, 1, new Date().toISOString()]
    );
    const attemptId = attemptResult.lastInsertRowid;

    db.run(
        "INSERT INTO answers (attempt_id, question_id, selected_index) VALUES (?, ?, ?)",
        [attemptId, q1.lastInsertRowid, 0]
    );
    db.run(
        "INSERT INTO answers (attempt_id, question_id, selected_index) VALUES (?, ?, ?)",
        [attemptId, q2.lastInsertRowid, 1]
    );

    console.log("Seeded Quiz ID: " + quizId + ", Sample Attempt ID: " + attemptId);
}

seed().catch((err) => {
    console.error(err);
    process.exit(1);
});