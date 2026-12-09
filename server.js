const express = require("express");
const path = require("path");
const crypto = require("crypto");
const { openDb } = require("./db");
const { generateQuizFromNotes } = require("./quizGenerator");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(password, salt, 64).toString("hex");
    return salt + ":" + derived;
}

function verifyPassword(password, storedHash) {
    const parts = String(storedHash || "").split(":");
    if (parts.length !== 2) return false;
    const [salt, keyHex] = parts;
    const keyBuf = Buffer.from(keyHex, "hex");
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function getCurrentUser(req) {
    const headerUser = (req.header("x-user-id") || "").trim();
    return headerUser || "guest_student";
}

function extractCoreQuestionTopic(rawText) {
    let q = String(rawText || "").trim();
    q = q
        .replace(/\bexpalain\b|\bexlpain\b|\bexplian\b/gi, "explain")
        .replace(/\bdvms\b/gi, "dbms")
        .replace(/\bnormlization\b|\bnormilization\b/gi, "normalization")
        .replace(/\baddar\b|\badders\b/gi, "adder");

    const cleaned = q
        .replace(
            /^(please\s+)?(can you\s+|could you\s+)?(explain|define|what is|what are|tell me about|how does|how do|describe)\s+/i,
            ""
        )
        .replace(/[?.!]+$/g, "")
        .trim();

    return cleaned || q;
}

function buildLocalFallbackReply(promptText, contextNotes) {
    const cleanPrompt = String(promptText || "").trim();
    const topic = extractCoreQuestionTopic(cleanPrompt);
    const lowerTopic = topic.toLowerCase();
    const cleanNotes = String(contextNotes || "").trim();

    if (cleanNotes) {
        const normalizedNotes = cleanNotes
            .replace(/\[[\d,\s]+\]/g, " ")
            .replace(/^\s*[-*•]+\s*/gm, "")
            .replace(/\s+/g, " ")
            .trim();

        const sentences = normalizedNotes
            .split(/(?<=[.!?])\s+/)
            .map((s) => s.trim())
            .filter((s) => s.length > 10);

        const keywords = lowerTopic
            .split(/[^a-z0-9]+/)
            .filter(
                (w) =>
                    w.length >= 3 &&
                    !["the", "and", "for", "with", "what", "how", "why", "explain"].includes(w)
            );

        const relevant = sentences.filter((s) => {
            const ls = s.toLowerCase();
            return keywords.some((kw) => ls.includes(kw));
        });

        const selected = (relevant.length ? relevant : sentences).slice(0, 3);
        return (
            `Answer on "${topic}" (from your notes):\n` +
            selected.map((pt, idx) => `${idx + 1}. ${pt}`).join("\n")
        );
    }

    const singleTopicAnswers = [
        {
            exactCheck: (t) =>
                /\b(dbms|database management)\b/.test(t) &&
                !/\b(normal|1nf|2nf|3nf|key|sql)\b/.test(t),
            title: "Database Management System (DBMS)",
            lines: [
                "A DBMS is software that defines, stores, retrieves, and manages structured data efficiently while keeping it consistent and secure.",
                "Key responsibilities include query processing, transaction management (ACID), concurrency control, and backup/recovery."
            ]
        },
        {
            exactCheck: (t) => /\b(normal|1nf|2nf|3nf|bcnf)\b/.test(t),
            title: "Database Normalization",
            lines: [
                "Normalization organizes relational tables to reduce data redundancy and prevent insertion, update, and deletion anomalies.",
                "1NF keeps atomic values, 2NF removes partial dependencies on composite primary keys, and 3NF removes transitive dependencies on non-key columns."
            ]
        },
        {
            exactCheck: (t) => /\bhalf\s*adder\b/.test(t) && !/\bfull\s*adder\b/.test(t),
            title: "Half Adder",
            lines: [
                "A half adder is a combinational logic circuit that adds two single binary bits (A and B) and produces two outputs: Sum (A XOR B) and Carry (A AND B).",
                "It has no carry-in input, so it cannot add an incoming carry bit from a previous stage."
            ]
        },
        {
            exactCheck: (t) => /\bfull\s*adder\b/.test(t),
            title: "Full Adder",
            lines: [
                "A full adder is a combinational circuit that adds three bits—two input bits (A, B) and a Carry-in (Cin)—producing Sum = A XOR B XOR Cin and Carry-out = (A AND B) + (Cin AND (A XOR B)).",
                "Multiple full adders can be chained together to form multi-bit adders such as ripple-carry adders."
            ]
        }
    ];

    const match = singleTopicAnswers.find((entry) => entry.exactCheck(lowerTopic));
    if (match) {
        return (
            `${match.title}:\n` +
            match.lines.map((line, idx) => `${idx + 1}. ${line}`).join("\n")
        );
    }

    const capitalizedTopic = topic.charAt(0).toUpperCase() + topic.slice(1);
    return (
        `${capitalizedTopic}:\n` +
        `1. Core Idea: ${capitalizedTopic} refers to the concept, structure, or mechanism centered on "${topic}" in this subject.\n` +
        `2. How to Apply It: Focus on its definition, how its main parts interact, and how it differs from closely related terms.\n` +
        `Tip: Paste your exact lecture notes into the quiz notes box and ask again if you want an answer tailored to a specific formula or definition.`
    );
}

async function generateChatbotReply(message, notes) {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const cleanMsg = String(message || "").trim();
    const topic = extractCoreQuestionTopic(cleanMsg);
    const cleanNotes = String(notes || "").trim();

    if (!apiKey) {
        return {
            reply: buildLocalFallbackReply(cleanMsg, cleanNotes),
            mode: "labelled-mock"
        };
    }

    const promptParts = [
        "You are a focused university study tutor.",
        `Answer ONLY the user's specific question about "${topic}". Do not bring in unrelated topics or extra sections.`,
        "Keep the explanation clear, direct, and concise.",
        `User Question: ${cleanMsg}`
    ];
    if (cleanNotes) {
        promptParts.push(`Relevant Course Notes:\n${cleanNotes.slice(0, 3500)}`);
    }

    try {
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: promptParts.join("\n\n") }] }]
                })
            }
        );

        const data = await response.json();
        const text =
            data &&
            data.candidates &&
            data.candidates[0] &&
            data.candidates[0].content &&
            data.candidates[0].content.parts &&
            data.candidates[0].content.parts[0] &&
            data.candidates[0].content.parts[0].text;

        if (response.ok && text && text.trim()) {
            return { reply: text.trim(), mode: "gemini-api" };
        }
    } catch (err) {
        // Fall back to focused local response
    }

    return {
        reply: buildLocalFallbackReply(cleanMsg, cleanNotes),
        mode: "labelled-mock-fallback"
    };
}

async function startServer() {
    const db = await openDb();

    app.post("/api/auth/register", (req, res) => {
        const { name, email, password, role } = req.body || {};
        if (
            !name ||
            !String(name).trim() ||
            !email ||
            !String(email).trim() ||
            !password ||
            String(password).length < 4
        ) {
            return res.status(400).json({
                error: "Name, valid email, and a password (min 4 chars) are required."
            });
        }

        const cleanEmail = String(email).trim().toLowerCase();
        const existing = db.get("SELECT id FROM users WHERE email = ?", [cleanEmail]);
        if (existing) {
            return res
                .status(409)
                .json({ error: "An account with this email already exists." });
        }

        const cleanRole = role === "tutor" ? "tutor" : "student";
        const passwordHash = hashPassword(String(password));
        const info = db.run(
            "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
            [String(name).trim(), cleanEmail, passwordHash, cleanRole]
        );

        return res.status(201).json({
            user_id: "user_" + info.lastInsertRowid,
            name: String(name).trim(),
            email: cleanEmail,
            role: cleanRole
        });
    });

    app.post("/api/auth/login", (req, res) => {
        const { email, password } = req.body || {};
        if (!email || !password) {
            return res
                .status(400)
                .json({ error: "Email and password are required." });
        }

        const cleanEmail = String(email).trim().toLowerCase();
        const user = db.get("SELECT * FROM users WHERE email = ?", [cleanEmail]);
        if (!user || !verifyPassword(String(password), user.password_hash)) {
            return res.status(401).json({ error: "Invalid email or password." });
        }

        return res.json({
            user_id: "user_" + user.id,
            name: user.name,
            email: user.email,
            role: user.role
        });
    });

    app.post("/api/chat", async (req, res) => {
        const { message, notes } = req.body || {};
        if (!message || !String(message).trim()) {
            return res
                .status(400)
                .json({ error: "Please enter a question or topic for the AI chatbot." });
        }
        const result = await generateChatbotReply(message, notes);
        return res.json(result);
    });

    app.post("/api/quizzes", (req, res) => {
        const { topic, source_text, question_count } = req.body || {};
        const ownerId = getCurrentUser(req);

        if (typeof source_text !== "string" || source_text.trim().length === 0) {
            return res.status(400).json({
                error: "Course notes cannot be empty. Paste notes before generating a quiz."
            });
        }

        const generated = generateQuizFromNotes(
            topic,
            source_text.trim(),
            question_count
        );
        const quizInfo = db.run(
            "INSERT INTO quizzes (owner_id, topic, source_text) VALUES (?, ?, ?)",
            [ownerId, generated.topic, source_text.trim()]
        );
        const quizId = quizInfo.lastInsertRowid;

        for (const q of generated.questions) {
            db.run(
                `INSERT INTO questions (quiz_id, stem, options, correct_index, explanation)
         VALUES (?, ?, ?, ?, ?)`,
                [quizId, q.stem, JSON.stringify(q.options), q.correct_index, q.explanation]
            );
        }

        return res.status(201).json({
            id: quizId,
            owner_id: ownerId,
            topic: generated.topic,
            generator_mode: generated.mode
        });
    });

    app.get("/api/quizzes/:id", (req, res) => {
        const quizId = Number(req.params.id);
        const isTakeMode = req.query.view === "take";

        if (!Number.isInteger(quizId) || quizId <= 0) {
            return res.status(400).json({ error: "Invalid quiz ID." });
        }

        const quiz = db.get(
            "SELECT id, owner_id, topic, source_text FROM quizzes WHERE id = ?",
            [quizId]
        );
        if (!quiz) {
            return res.status(404).json({ error: "Quiz not found." });
        }

        const questions = db
            .all(
                "SELECT id, quiz_id, stem, options, correct_index, explanation FROM questions WHERE quiz_id = ? ORDER BY id ASC",
                [quizId]
            )
            .map((q) => {
                const base = {
                    id: q.id,
                    quiz_id: q.quiz_id,
                    stem: q.stem,
                    options: JSON.parse(q.options)
                };
                if (!isTakeMode) {
                    base.correct_index = Number(q.correct_index);
                    base.explanation = q.explanation;
                }
                return base;
            });

        return res.json({
            ...quiz,
            generator_mode: "labelled-mock",
            questions
        });
    });

    app.post("/api/quizzes/:id/attempts", (req, res) => {
        const quizId = Number(req.params.id);
        const { answers } = req.body || {};

        if (!Number.isInteger(quizId) || quizId <= 0) {
            return res.status(400).json({ error: "Invalid quiz ID." });
        }

        const quiz = db.get(
            "SELECT id, owner_id, topic, source_text FROM quizzes WHERE id = ?",
            [quizId]
        );
        if (!quiz) {
            return res.status(404).json({ error: "Quiz not found." });
        }

        const questions = db.all(
            "SELECT id, quiz_id, stem, options, correct_index, explanation FROM questions WHERE quiz_id = ? ORDER BY id ASC",
            [quizId]
        );

        if (!Array.isArray(answers) || answers.length !== questions.length) {
            return res.status(400).json({
                error: "Please answer every question before submitting."
            });
        }

        const qMap = new Map(questions.map((q) => [Number(q.id), q]));
        let score = 0;

        for (const ans of answers) {
            const q = qMap.get(Number(ans.question_id));
            if (!q || !Number.isInteger(ans.selected_index)) {
                return res.status(400).json({ error: "Invalid answer payload." });
            }
            if (ans.selected_index === Number(q.correct_index)) {
                score += 1;
            }
        }

        const submittedAt = new Date().toISOString();
        const attInfo = db.run(
            "INSERT INTO attempts (quiz_id, score, submitted_at) VALUES (?, ?, ?)",
            [quizId, score, submittedAt]
        );
        const attemptId = attInfo.lastInsertRowid;

        for (const ans of answers) {
            db.run(
                "INSERT INTO answers (attempt_id, question_id, selected_index) VALUES (?, ?, ?)",
                [attemptId, Number(ans.question_id), ans.selected_index]
            );
        }

        return res.status(201).json({
            attempt_id: attemptId,
            quiz_id: quizId,
            score,
            total_questions: questions.length,
            submitted_at: submittedAt
        });
    });

    app.get("/api/attempts/:attemptId/results", (req, res) => {
        const attemptId = Number(req.params.attemptId);
        if (!Number.isInteger(attemptId) || attemptId <= 0) {
            return res.status(400).json({ error: "Invalid attempt ID." });
        }

        const attempt = db.get(
            "SELECT id, quiz_id, score, submitted_at FROM attempts WHERE id = ?",
            [attemptId]
        );
        if (!attempt) {
            return res.status(404).json({ error: "Attempt not found." });
        }

        const quiz = db.get(
            "SELECT id, owner_id, topic, source_text FROM quizzes WHERE id = ?",
            [attempt.quiz_id]
        );
        if (!quiz) {
            return res.status(404).json({ error: "Associated quiz not found." });
        }

        const rows = db.all(
            `SELECT q.id AS question_id, q.stem, q.options, q.correct_index, q.explanation,
              a.selected_index
       FROM questions q
       LEFT JOIN answers a ON a.question_id = q.id AND a.attempt_id = ?
       WHERE q.quiz_id = ?
       ORDER BY q.id ASC`,
            [attemptId, attempt.quiz_id]
        );

        const review = rows.map((r) => {
            const options = JSON.parse(r.options);
            const selectedIndex =
                r.selected_index === null || r.selected_index === undefined
                    ? null
                    : Number(r.selected_index);
            const correctIndex = Number(r.correct_index);

            return {
                question_id: r.question_id,
                stem: r.stem,
                options,
                selected_index: selectedIndex,
                selected_option:
                    selectedIndex !== null ? options[selectedIndex] : "Not answered",
                correct_index: correctIndex,
                correct_option: options[correctIndex],
                is_correct: selectedIndex === correctIndex,
                explanation: r.explanation
            };
        });

        return res.json({
            attempt: {
                ...attempt,
                total_questions: review.length
            },
            quiz,
            review
        });
    });

    app.listen(PORT, () => {
        console.log("Smart Quiz Generator running at http://localhost:" + PORT);
    });
}

startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
});
