import { Router } from "express";
import { getConfigOptions } from "./constants";
import { configureInterview, type ConfigDeps } from "./service";

/**
 * Routes, mounted at /api/v1:
 *   GET /interview-config/options            selectable values and limits
 *   PUT /interview/:interviewId/configuration validates, plans with AI and saves
 */
export function createInterviewConfigRouter(deps: ConfigDeps): Router {
    const router = Router();

    router.get("/interview-config/options", (_req, res) => {
        res.json(getConfigOptions());
    });

    router.put("/interview/:interviewId/configuration", async (req, res) => {
        const result = await configureInterview(deps, String(req.params.interviewId), req.body);
        res.status(result.status).json(result.body);
    });

    return router;
}
