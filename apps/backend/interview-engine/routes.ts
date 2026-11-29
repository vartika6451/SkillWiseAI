import { Router, type Response } from "express";
import type { HttpResult } from "../interview-config/service";
import type { InterviewOrchestrator } from "./orchestrator";

function send(res: Response, result: HttpResult) {
    const body = result.body as { retryAfterSeconds?: number } | null;
    if (result.status === 503 && typeof body?.retryAfterSeconds === "number") {
        res.setHeader("Retry-After", String(body.retryAfterSeconds));
    }
    res.status(result.status).json(result.body);
}

/**
 * Routes, mounted at /api/v1:
 *   GET  /interview/:id/session   current state, timer, current question and history (used to resume)
 *   POST /interview/:id/start     CREATED -> IN_PROGRESS, returns the opening question
 *   POST /interview/:id/answer    submit an answer, get the next question or completion
 *   POST /interview/:id/pause     IN_PROGRESS -> PAUSED (stops the clock)
 *   POST /interview/:id/resume    PAUSED -> IN_PROGRESS
 *   POST /interview/:id/end       IN_PROGRESS | PAUSED -> COMPLETED
 *   POST /interview/:id/cancel    CREATED | IN_PROGRESS | PAUSED -> CANCELLED
 */
export function createInterviewEngineRouter(orchestrator: InterviewOrchestrator): Router {
    const router = Router();
    const idOf = (req: { params: Record<string, unknown> }) => String(req.params.interviewId);

    router.get("/interview/:interviewId/session", async (req, res) => send(res, await orchestrator.getSession(idOf(req))));
    router.post("/interview/:interviewId/start", async (req, res) => send(res, await orchestrator.start(idOf(req))));
    router.post("/interview/:interviewId/answer", async (req, res) =>
        send(res, await orchestrator.submitAnswer(idOf(req), req.body)),
    );
    router.post("/interview/:interviewId/pause", async (req, res) => send(res, await orchestrator.pause(idOf(req))));
    router.post("/interview/:interviewId/resume", async (req, res) => send(res, await orchestrator.resume(idOf(req))));
    router.post("/interview/:interviewId/end", async (req, res) => send(res, await orchestrator.end(idOf(req))));
    router.post("/interview/:interviewId/cancel", async (req, res) => send(res, await orchestrator.cancel(idOf(req))));

    return router;
}
