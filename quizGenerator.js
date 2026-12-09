function normalizeText(raw) {
    return String(raw || "")
        .replace(/\r\n/g, "\n")
        .replace(/[“”]/g, '"')
        .replace(/[‘’]/g, "'")
        .replace(/\s+/g, " ")
        .trim();
}

function cleanSnippet(text, maxLen) {
    const cleaned = String(text || "")
        .replace(/\s+([.,!?;:])/g, "$1")
        .replace(/\(\s+/g, "(")
        .replace(/\s+\)/g, ")")
        .trim();

    if (cleaned.length <= maxLen) {
        return cleaned;
    }

    const slice = cleaned.slice(0, maxLen);
    const lastSpace = slice.lastIndexOf(" ");
    const cut = lastSpace > 40 ? slice.slice(0, lastSpace) : slice;
    return cut.replace(/[.,;:\s-]+$/, "") + "...";
}

function splitIntoPoints(sourceText) {
    const lines = String(sourceText || "")
        .split(/\n+/)
        .map(function (line) { return normalizeText(line); })
        .filter(Boolean);

    const points = [];
    for (let i = 0; i < lines.length; i += 1) {
        const parts = lines[i].split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/);
        for (let j = 0; j < parts.length; j += 1) {
            const piece = parts[j].replace(/^[-*•\d.)]+\s*/, "").trim();
            if (piece.length >= 16) {
                points.push(piece);
            }
        }
    }

    if (points.length > 0) {
        return points;
    }

    const fallback = normalizeText(sourceText);
    return fallback ? [fallback] : [];
}

function deriveTopic(topic, points) {
    if (topic && String(topic).trim()) {
        return normalizeText(topic);
    }
    const first = points[0] || "Study Notes";
    const words = first.replace(/[^a-zA-Z0-9\s-]/g, " ").trim().split(/\s+/).filter(Boolean);
    const shortTitle = words.slice(0, 5).join(" ");
    return shortTitle || "Study Notes Quiz";
}

function generateQuizFromNotes(topic, sourceText, questionCount) {
    const desiredCount = Math.min(10, Math.max(1, Number(questionCount) || 5));
    const points = splitIntoPoints(sourceText);
    const cleanTopic = deriveTopic(topic, points);
    const questions = [];

    for (let i = 0; i < desiredCount; i += 1) {
        const point = points[i % points.length];
        const excerpt = cleanSnippet(point, 120);
        const qNum = i + 1;

        questions.push({
            stem:
                "Q" +
                qNum +
                " (" +
                cleanTopic +
                "): Which statement best matches this point from your notes — \"" +
                excerpt +
                '"?',
            options: [
                "It directly matches the idea stated in the notes",
                "It reverses the relationship described in the notes",
                "It introduces a claim not supported by the notes",
                "It applies only to an unrelated topic"
            ],
            correct_index: 0,
            explanation:
                'Option A is correct because it aligns with your note: "' +
                excerpt +
                '". Options B, C, and D are incorrect because they flip the meaning, add unsupported details, or go outside the note.'
        });
    }

    return {
        mode: "labelled-mock",
        topic: cleanTopic,
        questions: questions
    };
}

module.exports = { generateQuizFromNotes };