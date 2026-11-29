import { describe, expect, test } from "bun:test";
import type { InterviewPlan } from "./interviewConfigForm";
import { buildPlannedPrompt, humanizeEnum } from "./interviewPrompt";

const plan: InterviewPlan = {
  summary: "A balanced full stack interview.",
  topics: [{ name: "React", rationale: "core" }],
  initialQuestions: [{ question: "Explain React rendering.", topic: "React", difficulty: "Easy" }],
  difficultyProgression: [
    { step: 1, topic: "React", difficulty: "Easy" },
    { step: 2, topic: "APIs", difficulty: "Medium" },
    { step: 3, topic: "Databases", difficulty: "Hard" },
  ],
  followUpStrategy: "Probe vague answers once.",
  questionCount: 3,
  estimatedMinutesPerQuestion: 5,
  generatedAt: "2026-11-29T12:00:00.000Z",
  model: "m",
};

const configuration = {
  targetRole: "SDE_INTERN",
  experienceLevel: "BEGINNER",
  interviewType: "DSA",
  difficulty: "ADAPTIVE",
  technologies: ["Java", "Spring Boot"],
};

const history = [
  { role: "assistant" as const, text: "Explain React rendering." },
  { role: "user" as const, text: "It re-renders on state change." },
];

describe("humanizeEnum", () => {
  test("formats enum values and keeps acronyms", () => {
    expect(humanizeEnum("FULL_STACK_DEVELOPER")).toBe("Full Stack Developer");
    expect(humanizeEnum("SDE_INTERN")).toBe("SDE Intern");
    expect(humanizeEnum("DSA")).toBe("DSA");
    expect(humanizeEnum("HR_BEHAVIORAL")).toBe("HR Behavioral");
  });
});

describe("buildPlannedPrompt", () => {
  test("uses the planned topic and difficulty for the question number", () => {
    const prompt = buildPlannedPrompt({ configuration, plan, questionNumber: 2, history });
    expect(prompt).toContain("Question 2 of 3");
    expect(prompt).toContain("Planned topic for this question: APIs");
    expect(prompt).toContain("Planned difficulty for this question: Medium");
    expect(prompt).toContain("Technologies: Java, Spring Boot");
    expect(prompt).toContain("Candidate: It re-renders on state change.");
  });

  test("mentions adaptive difficulty only for adaptive interviews", () => {
    expect(buildPlannedPrompt({ configuration, plan, questionNumber: 1, history })).toContain("Difficulty is adaptive");
    const fixed = buildPlannedPrompt({ configuration: { ...configuration, difficulty: "HARD" }, plan, questionNumber: 1, history });
    expect(fixed).not.toContain("Difficulty is adaptive");
  });

  test("falls back to the last step when the question number is past the plan", () => {
    expect(buildPlannedPrompt({ configuration, plan, questionNumber: 9, history })).toContain("Databases");
  });

  test("includes candidate context only when provided", () => {
    const without = buildPlannedPrompt({ configuration, plan, questionNumber: 1, history });
    expect(without).not.toContain("Candidate GitHub data");
    const withCtx = buildPlannedPrompt({ configuration, plan, questionNumber: 1, history, githubSummary: "[repo-a]", resumeSummary: "{skills}" });
    expect(withCtx).toContain("Candidate GitHub data: [repo-a]");
    expect(withCtx).toContain("Candidate resume data: {skills}");
  });

  test("keeps the 'Question X of N' phrase the backend fallback parses", () => {
    expect(buildPlannedPrompt({ configuration, plan, questionNumber: 3, history })).toMatch(/Question\s+3\s+of\s+3/);
  });
});
