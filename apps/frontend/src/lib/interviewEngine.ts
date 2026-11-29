import axios from "axios";
import { API_BASE_URL } from "./config";
import {
  decideRetry,
  type AnswerOutcome,
  type EngineSession,
  type RequestFailure,
} from "./interviewEngineLogic";

export class EngineRequestError extends Error implements RequestFailure {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly code: string | null,
    public readonly retryable: boolean | undefined,
    public readonly retryAfterSeconds: number | null,
  ) {
    super(message);
    this.name = "EngineRequestError";
  }
}

function toEngineError(err: unknown): EngineRequestError {
  if (axios.isAxiosError(err)) {
    if (err.response) {
      const data = err.response.data as
        | { message?: string; code?: string; retryable?: boolean; retryAfterSeconds?: number }
        | undefined;
      return new EngineRequestError(
        data?.message || "Request failed.",
        err.response.status,
        data?.code ?? null,
        data?.retryable,
        typeof data?.retryAfterSeconds === "number" ? data.retryAfterSeconds : null,
      );
    }
    return new EngineRequestError("Cannot reach the server.", null, "NETWORK_ERROR", true, null);
  }
  return new EngineRequestError("Unexpected error.", null, null, undefined, null);
}

const base = (id: string) => `${API_BASE_URL}/api/v1/interview/${encodeURIComponent(id)}`;

async function call<T>(request: () => Promise<{ data: T }>): Promise<T> {
  try {
    return (await request()).data;
  } catch (err) {
    throw toEngineError(err);
  }
}

export const engineApi = {
  getSession: (id: string) => call<EngineSession>(() => axios.get(`${base(id)}/session`)),
  start: (id: string) => call<EngineSession>(() => axios.post(`${base(id)}/start`)),
  pause: (id: string) => call<EngineSession>(() => axios.post(`${base(id)}/pause`)),
  resume: (id: string) => call<EngineSession>(() => axios.post(`${base(id)}/resume`)),
  end: (id: string) => call<EngineSession>(() => axios.post(`${base(id)}/end`)),

  /** Fire-and-forget pause for when the page is being closed. */
  pauseOnExit: (id: string) => {
    try {
      navigator.sendBeacon(`${base(id)}/pause`);
    } catch {
      // Best effort only.
    }
  },
};

export interface SubmitAnswerPayload {
  questionId: string;
  answer: string;
  speechMetrics?: { durationSeconds: number; wordCount: number; wpm: number; hesitations: number };
  image?: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sends an answer, retrying a bounded number of times on network failures and temporary AI errors.
 * Every attempt carries the same question and answer, so the server never creates two questions.
 */
export async function submitAnswerWithRetry(
  interviewId: string,
  payload: SubmitAnswerPayload,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<AnswerOutcome> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call<AnswerOutcome>(() =>
        axios.post(`${base(interviewId)}/answer`, payload, { timeout: 120_000 }),
      );
    } catch (err) {
      const failure = err as EngineRequestError;
      const decision = decideRetry(failure, attempt);
      if (!decision.retry) throw failure;
      await wait(decision.delayMs);
    }
  }
}
