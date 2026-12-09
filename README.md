# Smart Quiz Generator

## Setup & Seed Instructions
1. Install dependencies: `npm install`
2. Seed sample data: `npm run seed`
3. Start server: `npm start` (runs on `http://localhost:3000`)

## Quiz Storage & Permissions
- Data is stored in SQLite (`quiz_app.db`) across four tables: `quizzes`, `questions`, `attempts`, and `answers`.
- Each quiz records `owner_id` on creation. Question editing checks `owner_id` (and allows `tutor_alice` in demo mode) before saving updates.

## AI Assistive Feature Disclosure
- Currently uses a **labelled mock generator** (`quizGenerator.js`) that builds practice questions and explanations from pasted notes without requiring external API keys, clearly labelled in the UI.