import { describe, expect, test } from "bun:test";
import {
  decideRetry,
  describeFailure,
  formatClock,
  remainingFromSnapshot,
  sessionToChat,
  type EngineSession,
  type TimerSnapshot,
} from "./interviewEngineLogic";

const timer = (over: Partial<TimerSnapshot> = {}): TimerSnapshot => ({
  durationSeconds: 1800,
  elapsedSeconds: 600,
  remainingSeconds: 1200,
  timeUp: false,
  running: true,
  serverTime: "2026-11-29T10:00:00.000Z",
  ...over,
});

describe("remainingFromSnapshot", () => {
  test("counts down from the server reading while running", () => {
    expect(remainingFromSnapshot(timer(), 1_000_000, 1_000_000)).toBe(1200);
    expect(remainingFromSnapshot(timer(), 1_000_000, 1_090_500)).toBe(1110);
  });

  test("stays still while paused", () => {
    expect(remainingFromSnapshot(timer({ running: false }), 1_000_000, 9_000_000)).toBe(1200);
  });

  test("never goes below zero or backwards", () => {
    expect(remainingFromSnapshot(timer({ remainingSeconds: 5 }), 0, 60_000)).toBe(0);
    expect(remainingFromSnapshot(timer(), 5_000, 1_000)).toBe(1200);
  });
});

describe("formatClock", () => {
  test("formats minutes, seconds and hours", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(65)).toBe("01:05");
    expect(formatClock(1800)).toBe("30:00");
    expect(formatClock(3725)).toBe("1:02:05");
    expect(formatClock(-4)).toBe("00:00");
  });
});

describe("decideRetry", () => {
  test("network failures are retried twice with growing delays", () => {
    expect(decideRetry({ status: null }, 1)).toEqual({ retry: true, delayMs: 1000 });
    expect(decideRetry({ status: null }, 2)).toEqual({ retry: true, delayMs: 2000 });
    expect(decideRetry({ status: null }, 3).retry).toBe(false);
  });

  test("temporary AI failures get one more try, honouring Retry-After", () => {
    expect(decideRetry({ status: 503, retryable: true, retryAfterSeconds: 7 }, 1)).toEqual({ retry: true, delayMs: 7000 });
    expect(decideRetry({ status: 503, retryable: true }, 2).retry).toBe(false);
    expect(decideRetry({ status: 502, retryable: true }, 1).retry).toBe(true);
    expect(decideRetry({ status: 429 }, 1).retry).toBe(true);
  });

  test("caps very long Retry-After hints", () => {
    expect(decideRetry({ status: 503, retryable: true, retryAfterSeconds: 600 }, 1).delayMs).toBe(15000);
  });

  test("never retries errors that retrying cannot fix", () => {
    expect(decideRetry({ status: 503, retryable: false }, 1).retry).toBe(false);
    for (const status of [400, 404, 409]) expect(decideRetry({ status, code: "INTERVIEW_COMPLETED" }, 1).retry).toBe(false);
  });

  test("retries when the server says the same answer is still being processed", () => {
    expect(decideRetry({ status: 409, code: "REQUEST_IN_PROGRESS", retryable: true }, 1)).toEqual({ retry: true, delayMs: 1000 });
  });
});

describe("describeFailure", () => {
  test("gives specific messages for state errors and a safe default", () => {
    expect(describeFailure({ status: null })).toContain("Connection problem");
    expect(describeFailure({ status: 409, code: "INTERVIEW_COMPLETED" })).toContain("already finished");
    expect(describeFailure({ status: 409, code: "INTERVIEW_PAUSED" })).toContain("paused");
    expect(describeFailure({ status: 503, message: "The AI service is busy." })).toBe("The AI service is busy.");
    expect(describeFailure({ status: 500 })).toContain("answer was kept");
  });
});

describe("sessionToChat", () => {
  const q = (n: number) => ({
    id: `q${n}`,
    sequence: n,
    question: `Question ${n}`,
    topic: "T",
    difficulty: "MEDIUM" as const,
    questionType: "FOLLOW_UP",
  });
  const session: EngineSession = {
    interviewId: "iv1",
    status: "IN_PROGRESS",
    configured: true,
    timer: null,
    questionNumber: 3,
    currentQuestion: q(3),
    pendingAnswer: null,
    history: [
      { ...q(1), answer: "Answer 1" },
      { ...q(2), answer: "Answer 2" },
    ],
    coveredTopics: [],
    completed: false,
  };

  test("alternates question and answer, then the open question", () => {
    const chat = sessionToChat(session, new Date(0));
    expect(chat.map((t) => `${t.role}:${t.text}`)).toEqual([
      "assistant:Question 1",
      "user:Answer 1",
      "assistant:Question 2",
      "user:Answer 2",
      "assistant:Question 3",
    ]);
  });

  test("has no open question when none is waiting", () => {
    expect(sessionToChat({ ...session, currentQuestion: null }, new Date(0))).toHaveLength(4);
  });
});
