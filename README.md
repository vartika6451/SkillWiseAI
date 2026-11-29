# SkillWise.ai - AI Technical Interviewer

SkillWise.ai is a premium, real-time, sandbox-driven AI Technical Interviewer that simulates a live engineering panel interview. By combining GitHub metadata extraction, voice recognition, and real-time facial expression tracking, it evaluates software engineering candidates on coding correctness, communication clarity, pacing, stress handling, and system design.

## 🖥️ Screen Previews

| Landing Page | Live Interview Room |
| :---: | :---: |
| ![SkillWise.ai Landing Screen](./assets/landing_page.png) | ![SkillWise.ai Live Interview Room](./assets/interview_page.png) |

---

## 🚀 Key Features

* **GitHub Portfolio Customization**: Input your GitHub profile URL to scrape active bios, pinned repositories, and languages, tailoring the interview prompts to your real-world coding style.
* **Speech & Voice Synthesis**:
  * **Speech-to-Text**: Voice capture powered by browser Web Speech API.
  * **Text-to-Speech**: Speech synthesis utilizing natural-sounding assistant voice profiles.
  * *Text Fallback overrides are supported for quiet environments.*
* **Speech & Tempo Analytics**: Tracks speech duration, words per minute (WPM), and counts filler word hesitations (*um, uh, like, actually*).
* **AI Facial Expression HUD & Vibe Coaching**:
  * Uses the client camera stream (with local mirrored 4:3 grid scaling) to monitor candidate visibility.
  * Animates a cybernetic real-time HUD showing eye-contact consistency, stress levels, and attentiveness.
  * Captures frame snapshots during answers and runs multimodal Gemini evaluation to detect expressions (*Confident, Nervous, Puzzled*).
  * Adapts the interviewer's guiding tone dynamically based on candidate body language.
  
* **Hiring Panel Deliberation**: Concludes interviews (5-question limit) by simulating a panel evaluation from three distinct AI personas:
  1. **Tech Lead**: Evaluates React/frontend coding depth and TypeScript correct patterns.
  2. **System Architect**: Analyzes scaling, API layouts, performance, and caching.
  3. **Engineering Manager**: Assesses communication pacing, collaboration, and readiness.

---

## 🔍 Detailed Feature Analysis & Implementation

### 1. GitHub Portfolio Scraper & Prompt Customization
* **Scraper Module (`apps/backend/scrapers/github.ts`)**: Connects to the GitHub API/HTML Scraper to fetch user details (Bio, public repo count, follower count, and language distribution).
* **Contextual Interview Prompts**: The parsed profile data is injected as state context directly into the AI prompts. The interviewer references actual repository names, languages, and technical frameworks found in the candidate's GitHub profile to initiate realistic technical follow-ups.

### 2. Conversational Voice Engine (STT & TTS)
* **Speech-to-Text (`SpeechRecognition`)**: Implemented client-side in the React client. Captures continuous speech, streams interim translation results live to the HUD, and pauses input automatically during candidate pauses.
* **Text-to-Speech (`SpeechSynthesis`)**: Speaks the AI technical interviewer's follow-up questions aloud. Custom voice selections are configured using high-fidelity natural assistant options (e.g. Google Premium or Natural voices) with complete mute controls.

### 3. Speech Speed & Pacing Metrics
* **WPM (Words Per Minute)**: Calculates the length of the string response split by space, divided by the active capture duration, mapping standard verbal pacing rates.
* **Filler Word Tracking**: Uses string matching regular expressions (`/\b(um|uh|like|so|actually|you know)\b/gi`) to count filler words and flag nervous speech pacing.

### 4. Multimodal Face Tracking & Visual Vibe Coaching
* **Video Feed & Mirror Styling**: Requests camera media feed at 400x300 canvas capture resolution. Rendered with custom CSS retro CRT styling and scanlines, mirrored horizontally to match natural physical movements.
* **Mirrored Snapshot Canvas**: Extracts a canvas snapshot as a base64 string on answer submissions:
  ```typescript
  ctx.translate(320, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoRef.current, 0, 0, 320, 240);
  const base64Data = canvas.toDataURL("image/jpeg", 0.7);
  ```
* **Gemini Multimodal Vibe Detection**: Transmits the base64 snapshot to the backend where the Gemini model detects candidate expressions (e.g. *Confident, Nervous, Puzzled*), eye contact focus state, and applies real-time coaching corrections.
* **Vibe Feedback UI HUD**: Updates eye contact indexes, visual stance metrics, and presents visual coaching guidance advice natively in the Left Panel card.

### 5. Multi-Persona Hiring Panel Deliberation
At the end of the 5-question limit, the interview status is updated to `COMPLETED` and the frontend triggers the deliberation assessment:
* **Tech Lead (Code Depth)**: Assesses react lifecycles, ts syntax depth, hooks performance.
* **System Architect (Scalability)**: Assesses scalability, API routing, query caching, DB transaction bounds.
* **Engineering Manager (Soft Skills)**: Assesses composure, verbal tempo, visual cues, collaborative tone.
* All deliberations output clean JSON mapping panel opinions, strengths list, and scores.

---

## 🔄 System Flow & User Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor Candidate as Candidate (Browser)
    participant Client as Frontend SPA (React)
    participant Server as Backend API (Express)
    participant Database as Database (Prisma / PostgreSQL)
    participant Gemini as Multimodal AI (Gemini 2.5-Flash)

    Candidate->>Client: Input GitHub URL & Grant Camera/Mic Perms
    Client->>Server: POST /api/v1/pre-interview { github }
    Server->>Server: Scrape GitHub Username Profile
    Server->>Database: Create Interview Record (Status: Pre)
    Server-->>Client: Return Profile Data & Interview ID
    
    Candidate->>Client: Click "Start Voice Interview"
    Client->>Client: Play welcome speech & Start voice capture

    loop For Questions 1 to 5
        Candidate->>Client: Answer Question (Voice / Type)
        Client->>Client: Capture webcam canvas frame (base64)
        Client->>Server: POST /chat { message, image }
        Server->>Gemini: Multimodal analysis (Image + Conversation Prompt)
        Gemini-->>Server: Return structured JSON { text, emotion, eyeContact, guidance }
        Server-->>Client: Return JSON payload
        Client->>Database: POST /api/v1/interview/:id/question (transcripts + metrics)
        Client->>Client: Update Vibe HUD & Speak next question
    end

    Candidate->>Client: Finish Interview
    Client->>Server: POST /api/v1/interview/:id/assess
    Server->>Database: Query all interview questions + visual metrics
    Server->>Gemini: Deliberate hiring scorecard
    Gemini-->>Server: Return detailed scorecard JSON
    Server->>Database: Save panel evaluation & status = COMPLETED
    Server-->>Client: Return final assessment data
    Client->>Candidate: Render detailed hiring panel dashboard
```

---

## 🎯 Interview Configuration

After the GitHub and resume step, candidates land on `/interview/:id/setup` and configure the interview before it starts:

* **Target role**, **experience level**, **interview type**, **difficulty** (including Adaptive), **duration** (15, 30, 45 or 60 minutes) and a **technology stack** (14 presets plus custom entries).
* The backend validates the configuration, then asks Gemini for an interview plan: topics to cover, opening questions, a per-question difficulty progression, a follow-up strategy and time per question. GitHub repositories and resume data are included when available.
* The number of questions is derived from the interview type and duration, so a 60-minute mixed interview has more questions than a 15-minute one.
* The plan is shown for review. **Start interview** then runs the live interview using the plan's topics, difficulty and question count.
* If the AI cannot produce a valid plan, nothing is saved and the user can retry. No placeholder plan is generated.

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/interview-config/options` | Selectable values, technology limits and question counts. |
| `PUT` | `/api/v1/interview/:id/configuration` | Validate, generate the plan and save it. Returns `400` (validation), `404`, `409` (already started) or `502` (plan generation failed). |

Data is stored in the `InterviewConfiguration` table and linked from `Interview.configurationId`.

---

## 🧠 Adaptive Interview Engine

Interviews that have a plan are run by the backend (`apps/backend/interview-engine/`). The browser shows state and sends answers; the server decides what is asked next and when the interview ends. Interviews created before the setup step keep the old fixed 7-question flow.

**For every answer the server:**
1. Stores the answer once (a repeated or simultaneous submission never creates a second question).
2. Asks Gemini to evaluate it and stores an `AnswerEvaluation`: relevance, correctness, completeness and explanation quality (0-100), plus correct, incorrect and missing concepts and a recommended follow-up.
3. Applies a deterministic difficulty policy to the evaluation:

| Answer | Next question |
| :--- | :--- |
| Strong (correct, complete, well explained) | Follow-up on the same topic, one difficulty level higher |
| Partially correct | Clarification at the same difficulty |
| Incorrect | Simpler, more conceptual follow-up, one level lower |
| Off topic | Rephrased question at the same difficulty |
| Struggling on 3 answers in a row | New topic at a lower difficulty |
| Topic asked 3 times, mastered at the top level, or clarified twice | New topic (the same concept is not tested repeatedly) |

   Difficulty always stays inside the range allowed by the configured difficulty. Timing, pauses and speaking speed never change a score or the difficulty.
4. Asks Gemini for the next question with the full context (role, level, type, difficulty, previous questions and answers, covered topics, performance so far, remaining time) and validates the JSON. A repeated question, or staying on a topic when a switch is required, is rejected and regenerated.

**State and time.** States are `CREATED`, `IN_PROGRESS`, `PAUSED`, `COMPLETED` and `CANCELLED`. The clock runs on the server and stops while paused. The interview has no fixed question count: it ends when too little time is left for another question, or at a hard cap of twice the planned number of questions (maximum 20). Answers to paused, completed or cancelled interviews are rejected. Closing the tab sends a best-effort pause request so the clock does not keep running, and reopening the interview restores the transcript and continues from the current question.

**Reliability.** Gemini calls are retried at most 3 times per step with backoff, under a 50 second budget. Rate limits, timeouts and invalid JSON return a retryable `503` or `502` and the answer stays saved. Sending the same answer again continues from the first step that is not yet stored, so nothing is evaluated or generated twice.

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/interview/:id/session` | State, timer, current question and history. Used to resume. |
| `POST` | `/api/v1/interview/:id/start` | Start; returns the opening question from the plan. |
| `POST` | `/api/v1/interview/:id/answer` | Body `{ questionId, answer, speechMetrics?, image? }`. Returns the next question or completion. |
| `POST` | `/api/v1/interview/:id/pause` `resume` `end` `cancel` | State transitions. Repeating one is safe. |

---

## 📁 Repository Structure

This monorepo is managed by [Turborepo](https://turbo.build/) and [Bun](https://bun.sh/):

```
├── apps/
│   ├── backend/          # Express + Prisma + Gemini API SDK
│   └── frontend/         # React + TailwindCSS + Web Speech + Camera canvas
├── packages/             # Shared configs (ESlint, TypeScript)
├── turbo.json            # Monorepo build and pipeline cache
└── package.json          # Root configuration
```

---

## 🛠️ Tech Stack

* **Frontend**: React (v19), React Router (v7), TailwindCSS, Radix UI primitives, Lucide Icons.
* **Backend**: Express, TypeScript, Bun, Prisma ORM, PostgreSQL.
* **Artificial Intelligence**: Google Gemini API via the official `@google/genai` SDK (`gemini-2.5-flash`, `gemini-2.0-flash`).

---

## ⚙️ Local Setup

### 1. Prerequisites
Ensure you have [Bun](https://bun.sh/) installed on your machine.

### 2. Environment Variables
Copy `apps/backend/.env.example` to `apps/backend/.env` and fill in the values:

| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `DATABASE_URL` | Yes | PostgreSQL connection string used by Prisma. |
| `GEMINI_API_KEY` | Yes | Google Gemini API key for plans, questions, assessments and resume parsing. |
| `GEMINI_MODELS` | No | Comma-separated models tried in order for interview plans. Default `gemini-2.5-flash,gemini-2.0-flash`. |
| `GITHUB_TOKEN` | No | Raises the GitHub API limit from 60 to 5,000 requests per hour. |
| `AI_TIMEOUT_MS` | No | Time limit for one Gemini call during an interview. Default `20000`. |
| `PORT` | No | API server port. Default `3001`. |

The frontend reads `VITE_BACKEND_URL` (default `http://localhost:3001`).

### 3. Install Dependencies
Run the following command in the root folder of the repository:

```bash
bun install
```

### 4. Database Initialization
Apply the migrations (recommended, creates the interview configuration tables):

```bash
cd apps/backend
bunx prisma migrate deploy
bunx prisma generate
```

`bunx prisma db push` also works for a throwaway local database. If your database was originally created with `db push`, baseline it first with `bunx prisma migrate resolve --applied 20260614082459_init`.

### 5. Running the Application
From the repository root, start both the backend and frontend dev servers concurrently:

```bash
bun run dev
```

* **Frontend** runs on: `http://localhost:5173`
* **Backend API** runs on: `http://localhost:3001`

---

## 🔍 Verification & Testing

Verify that everything builds successfully before pushing:

```bash
# Build both monorepo applications
bun run build
```
