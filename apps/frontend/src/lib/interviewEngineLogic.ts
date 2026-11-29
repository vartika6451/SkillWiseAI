/**
 * Types and pure helpers for the adaptive interview engine.
 * The server owns interview state; the browser only displays it and sends answers.
 */

export type EngineStatus = "CREATED" | "IN_PROGRESS" | "PAUSED" | "COMPLETED" | "CANCELLED";
export type EngineDifficulty = "EASY" | "MEDIUM" | "HARD";

export interface TimerSnapshot {
  durationSeconds: number;
  elapsedSeconds: number;
  remainingSeconds: number;
  timeUp: boolean;
  running: boolean;
  serverTime: string;
}

export interface EngineQuestion {
  id: string;
  sequence: number;
  question: string;
  topic: string;
  difficulty: EngineDifficulty;
  questionType: string;
}

export interface EngineSession {
  interviewId: string;
  status: EngineStatus;
  configured: boolean;
  timer: TimerSnapshot | null;
  questionNumber: number;
  currentQuestion: EngineQuestion | null;
  /** An answer that was saved but whose next question is not created yet. */
  pendingAnswer: { questionId: string; answer: string } | null;
  history: Array<EngineQuestion & { answer: string }>;
  coveredTopics: Array<{ topic: string; asked: number }>;
  completed: boolean;
}

export interface ExpressionResult {
  emotion: string;
  eyeContact: string;
  guidance: string;
}

export interface AnswerOutcome {
  replayed: boolean;
  status: EngineStatus;
  completed: boolean;
  question: EngineQuestion | null;
  questionNumber: number;
  visual: ExpressionResult | null;
  timer: TimerSnapshot | null;
  completionReason?: "TIME" | "QUESTION_LIMIT";
}

// ---------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------

/** Counts down locally from the server's last reading, so browser clock errors do not matter. */
export function remainingFromSnapshot(timer: TimerSnapshot, receivedAtMs: number, nowMs: number): number {
  if (!timer.running) return timer.remainingSeconds;
  const sinceReceived = Math.max(0, Math.floor((nowMs - receivedAtMs) / 1000));
  return Math.max(0, timer.remainingSeconds - sinceReceived);
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

export const DIFFICULTY_LABEL: Record<EngineDifficulty, string> = {
  EASY: "Easy",
  MEDIUM: "Medium",
  HARD: "Hard",
};

export const QUESTION_TYPE_LABEL: Record<string, string> = {
  OPENING: "Opening",
  FOLLOW_UP: "Follow-up",
  CLARIFICATION: "Clarification",
  SIMPLIFICATION: "Simpler follow-up",
  NEW_TOPIC: "New topic",
};

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  timestamp: Date;
}

/** Rebuilds the chat transcript from a server session, for resuming an interrupted interview. */
export function sessionToChat(session: EngineSession, now: Date = new Date()): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const item of session.history) {
    turns.push({ role: "assistant", text: item.question, timestamp: now });
    turns.push({ role: "user", text: item.answer, timestamp: now });
  }
  if (session.currentQuestion) {
    turns.push({ role: "assistant", text: session.currentQuestion.question, timestamp: now });
  }
  return turns;
}

// ---------------------------------------------------------------------------
// Request retries
// ---------------------------------------------------------------------------

export interface RequestFailure {
  /** HTTP status, or null when no response arrived (network failure). */
  status: number | null;
  code?: string | null;
  retryable?: boolean;
  retryAfterSeconds?: number | null;
}

export interface RetryDecision {
  retry: boolean;
  delayMs: number;
}

const MAX_DELAY_MS = 15_000;

/**
 * Whether to resend an answer after a failure. Resending is always safe: the server treats the
 * same answer to the same question as a duplicate and returns the stored result.
 * The server already retries the AI several times, so server-reported failures get one more try.
 */
export function decideRetry(failure: RequestFailure, attempt: number): RetryDecision {
  const backoff = Math.min(MAX_DELAY_MS, 1000 * 2 ** (attempt - 1));
  const hint = (failure.retryAfterSeconds ?? 0) * 1000;
  const delayMs = Math.min(MAX_DELAY_MS, Math.max(backoff, hint));

  if (failure.status === null) return { retry: attempt < 3, delayMs };

  const retryableStatus = failure.status === 502 || failure.status === 503 || failure.status === 429;
  const inProgress = failure.status === 409 && failure.code === "REQUEST_IN_PROGRESS";
  if ((retryableStatus || inProgress) && failure.retryable !== false) return { retry: attempt < 2, delayMs };

  return { retry: false, delayMs: 0 };
}

/** Message shown to the candidate for a failed engine request. */
export function describeFailure(failure: RequestFailure & { message?: string }): string {
  if (failure.status === null) return "Connection problem. Your answer was kept, press send to try again.";
  if (failure.code === "INTERVIEW_COMPLETED") return "This interview has already finished.";
  if (failure.code === "INTERVIEW_CANCELLED") return "This interview was cancelled.";
  if (failure.code === "INTERVIEW_PAUSED") return "The interview is paused. Resume it to continue.";
  return failure.message || "Something went wrong. Your answer was kept, press send to try again.";
}
