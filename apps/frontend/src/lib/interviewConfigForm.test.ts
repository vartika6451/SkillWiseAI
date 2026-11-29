import { describe, expect, test } from "bun:test";
import {
  buildPreview,
  emptyForm,
  getFormProblems,
  getPlannedQuestionCount,
  summarizeProfile,
  toggleTechnology,
  toRequestBody,
  validateCustomTechnology,
  type ConfigOptions,
} from "./interviewConfigForm";

const options: ConfigOptions = {
  targetRoles: [{ value: "BACKEND_DEVELOPER", label: "Backend Developer" }],
  experienceLevels: [{ value: "INTERMEDIATE", label: "Intermediate" }],
  interviewTypes: [
    { value: "MIXED_TECHNICAL", label: "Mixed Technical Interview" },
    { value: "HR_BEHAVIORAL", label: "HR and Behavioral" },
  ],
  difficulties: [{ value: "ADAPTIVE", label: "Adaptive" }],
  durations: [15, 30, 45, 60],
  presetTechnologies: ["Java", "React", "Node.js", "C++"],
  technologyLimits: {
    maxTotal: 4,
    maxCustom: 2,
    customMaxLength: 12,
    customMaxWords: 2,
    customPattern: "^[A-Za-z0-9][A-Za-z0-9 .+#/_-]*$",
  },
  questionCounts: { MIXED_TECHNICAL: { "15": 3, "30": 6 }, HR_BEHAVIORAL: { "30": 6 } },
};

describe("validateCustomTechnology", () => {
  test("accepts a valid custom name and collapses whitespace", () => {
    expect(validateCustomTechnology("  Spring   Boot ", [], options)).toEqual({ ok: true, value: "Spring Boot" });
  });

  test("maps a preset typed in any case to its canonical name", () => {
    expect(validateCustomTechnology("node.js", [], options)).toEqual({ ok: true, value: "Node.js" });
  });

  test("rejects empty, duplicate, long, wordy and malformed input", () => {
    expect(validateCustomTechnology("   ", [], options).ok).toBe(false);
    expect(validateCustomTechnology("react", ["React"], options).ok).toBe(false);
    expect(validateCustomTechnology("a".repeat(13), [], options).ok).toBe(false);
    expect(validateCustomTechnology("one two three", [], options).ok).toBe(false);
    expect(validateCustomTechnology("<b>", [], options).ok).toBe(false);
    expect(validateCustomTechnology("123", [], options).ok).toBe(false);
  });

  test("enforces custom and total limits", () => {
    expect(validateCustomTechnology("Kafka", ["Go", "Rust"], options).ok).toBe(false); // 2 custom already
    expect(validateCustomTechnology("Kafka", ["Java", "React", "Node.js", "C++"], options).ok).toBe(false); // total
  });
});

describe("toggleTechnology", () => {
  test("adds and removes", () => {
    expect(toggleTechnology([], "React", options)).toEqual(["React"]);
    expect(toggleTechnology(["React", "Java"], "React", options)).toEqual(["Java"]);
  });

  test("ignores additions past the limit", () => {
    const full = ["Java", "React", "Node.js", "C++"];
    expect(toggleTechnology(full, "Go", options)).toEqual(full);
  });
});

describe("getFormProblems", () => {
  test("a fresh form is missing role, type and technologies", () => {
    const fields = getFormProblems(emptyForm(), options).map((p) => p.field);
    expect(fields).toEqual(["targetRole", "interviewType", "technologies"]);
  });

  test("a complete form has no problems", () => {
    const form = { ...emptyForm(), targetRole: "BACKEND_DEVELOPER", interviewType: "MIXED_TECHNICAL", technologies: ["Java"] };
    expect(getFormProblems(form, options)).toEqual([]);
  });

  test("HR interviews do not require technologies", () => {
    const form = { ...emptyForm(), targetRole: "BACKEND_DEVELOPER", interviewType: "HR_BEHAVIORAL" };
    expect(getFormProblems(form, options)).toEqual([]);
  });

  test("an unsupported duration is a problem", () => {
    const form = { ...emptyForm(), targetRole: "BACKEND_DEVELOPER", interviewType: "HR_BEHAVIORAL", durationMinutes: 20 };
    expect(getFormProblems(form, options).map((p) => p.field)).toEqual(["durationMinutes"]);
  });
});

describe("preview", () => {
  test("looks up the planned question count from server data", () => {
    expect(getPlannedQuestionCount(options, "MIXED_TECHNICAL", 30)).toBe(6);
    expect(getPlannedQuestionCount(options, "", 30)).toBeNull();
    expect(getPlannedQuestionCount(options, "MIXED_TECHNICAL", 45)).toBeNull();
  });

  test("builds labels and time per question", () => {
    const form = { ...emptyForm(), targetRole: "BACKEND_DEVELOPER", interviewType: "MIXED_TECHNICAL", technologies: ["Java"] };
    expect(buildPreview(form, options)).toEqual({
      role: "Backend Developer",
      level: "Intermediate",
      type: "Mixed Technical Interview",
      difficulty: "Adaptive",
      durationMinutes: 30,
      technologies: ["Java"],
      questionCount: 6,
      minutesPerQuestion: 5,
    });
  });

  test("leaves unselected values empty", () => {
    const preview = buildPreview(emptyForm(), options);
    expect(preview.role).toBeNull();
    expect(preview.questionCount).toBeNull();
    expect(preview.minutesPerQuestion).toBeNull();
  });
});

describe("request body and profile summary", () => {
  test("toRequestBody contains exactly the API fields", () => {
    expect(Object.keys(toRequestBody(emptyForm())).sort()).toEqual([
      "difficulty",
      "durationMinutes",
      "experienceLevel",
      "interviewType",
      "targetRole",
      "technologies",
    ]);
  });

  test("summarizeProfile tolerates bad data", () => {
    expect(summarizeProfile(null, null)).toEqual({ repositoryCount: 0, hasResume: false });
    expect(summarizeProfile("nope", "[1]")).toEqual({ repositoryCount: 0, hasResume: false });
    expect(summarizeProfile('[{"name":"a"},{"name":"b"}]', '{"skills":[]}')).toEqual({ repositoryCount: 2, hasResume: true });
  });
});
