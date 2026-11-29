/**
 * Pure helpers and types for the interview setup form.
 * Option lists and limits come from the backend (GET /api/v1/interview-config/options);
 * the backend remains the authority on validation.
 */

export interface Option {
  value: string;
  label: string;
}

export interface TechnologyLimits {
  maxTotal: number;
  maxCustom: number;
  customMaxLength: number;
  customMaxWords: number;
  customPattern: string;
}

export interface ConfigOptions {
  targetRoles: Option[];
  experienceLevels: Option[];
  interviewTypes: Option[];
  difficulties: Option[];
  durations: number[];
  presetTechnologies: string[];
  technologyLimits: TechnologyLimits;
  /** questionCounts[interviewType][durationMinutes] */
  questionCounts: Record<string, Record<string, number>>;
}

export interface ConfigFormState {
  targetRole: string;
  experienceLevel: string;
  interviewType: string;
  difficulty: string;
  durationMinutes: number | null;
  technologies: string[];
}

export interface PlanTopic {
  name: string;
  rationale: string;
}

export interface PlanQuestion {
  question: string;
  topic: string;
  difficulty: "Easy" | "Medium" | "Hard";
}

export interface PlanStep {
  step: number;
  topic: string;
  difficulty: "Easy" | "Medium" | "Hard";
}

export interface InterviewPlan {
  summary: string;
  topics: PlanTopic[];
  initialQuestions: PlanQuestion[];
  difficultyProgression: PlanStep[];
  followUpStrategy: string;
  questionCount: number;
  estimatedMinutesPerQuestion: number;
  generatedAt: string;
  model: string;
}

export interface SavedConfiguration {
  id: string;
  targetRole: string;
  experienceLevel: string;
  interviewType: string;
  difficulty: string;
  durationMinutes: number;
  technologies: string[];
  questionCount: number;
  plan: InterviewPlan | null;
}

export const HR_INTERVIEW_TYPE = "HR_BEHAVIORAL";

export function emptyForm(): ConfigFormState {
  return {
    targetRole: "",
    experienceLevel: "INTERMEDIATE",
    interviewType: "",
    difficulty: "ADAPTIVE",
    durationMinutes: 30,
    technologies: [],
  };
}

export function formFromConfiguration(config: SavedConfiguration): ConfigFormState {
  return {
    targetRole: config.targetRole,
    experienceLevel: config.experienceLevel,
    interviewType: config.interviewType,
    difficulty: config.difficulty,
    durationMinutes: config.durationMinutes,
    technologies: [...config.technologies],
  };
}

export function isPresetTechnology(name: string, options: Pick<ConfigOptions, "presetTechnologies">): boolean {
  return options.presetTechnologies.includes(name);
}

export type CustomTechnologyResult = { ok: true; value: string } | { ok: false; error: string };

/** Client-side check for the "add custom technology" input. Mirrors the server rules. */
export function validateCustomTechnology(
  raw: string,
  selected: readonly string[],
  options: Pick<ConfigOptions, "presetTechnologies" | "technologyLimits">,
): CustomTechnologyResult {
  const limits = options.technologyLimits;
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return { ok: false, error: "Enter a technology name" };

  const key = cleaned.toLowerCase();
  const preset = options.presetTechnologies.find((p) => p.toLowerCase() === key);
  const value = preset ?? cleaned;

  if (selected.some((s) => s.toLowerCase() === value.toLowerCase())) {
    return { ok: false, error: `${value} is already selected` };
  }
  if (selected.length >= limits.maxTotal) {
    return { ok: false, error: `You can select up to ${limits.maxTotal} technologies` };
  }
  if (preset) return { ok: true, value };

  const customCount = selected.filter((s) => !isPresetTechnology(s, options)).length;
  if (customCount >= limits.maxCustom) {
    return { ok: false, error: `You can add up to ${limits.maxCustom} custom technologies` };
  }
  if (cleaned.length > limits.customMaxLength) {
    return { ok: false, error: `Use ${limits.customMaxLength} characters or fewer` };
  }
  if (cleaned.split(" ").length > limits.customMaxWords) {
    return { ok: false, error: `Use ${limits.customMaxWords} words or fewer` };
  }
  if (!new RegExp(limits.customPattern).test(cleaned) || !/[A-Za-z]/.test(cleaned)) {
    return { ok: false, error: "Use letters, digits, spaces and . + # / _ - only" };
  }
  return { ok: true, value: cleaned };
}

/** Adds or removes a technology. Selecting past the total limit is ignored. */
export function toggleTechnology(
  selected: readonly string[],
  name: string,
  options: Pick<ConfigOptions, "technologyLimits">,
): string[] {
  if (selected.includes(name)) return selected.filter((t) => t !== name);
  if (selected.length >= options.technologyLimits.maxTotal) return [...selected];
  return [...selected, name];
}

export interface FormProblem {
  field: keyof ConfigFormState;
  message: string;
}

/** Everything that still blocks submitting the form. */
export function getFormProblems(form: ConfigFormState, options: ConfigOptions): FormProblem[] {
  const problems: FormProblem[] = [];
  if (!form.targetRole) problems.push({ field: "targetRole", message: "Choose a target role" });
  if (!form.interviewType) problems.push({ field: "interviewType", message: "Choose an interview type" });
  if (form.durationMinutes === null || !options.durations.includes(form.durationMinutes)) {
    problems.push({ field: "durationMinutes", message: "Choose a duration" });
  }
  if (form.technologies.length === 0 && form.interviewType !== HR_INTERVIEW_TYPE) {
    problems.push({ field: "technologies", message: "Select at least one technology" });
  }
  return problems;
}

export function getPlannedQuestionCount(
  options: Pick<ConfigOptions, "questionCounts">,
  interviewType: string,
  durationMinutes: number | null,
): number | null {
  if (!interviewType || durationMinutes === null) return null;
  return options.questionCounts[interviewType]?.[String(durationMinutes)] ?? null;
}

export interface InterviewPreview {
  role: string | null;
  level: string | null;
  type: string | null;
  difficulty: string | null;
  durationMinutes: number | null;
  technologies: string[];
  questionCount: number | null;
  minutesPerQuestion: number | null;
}

function labelFor(list: Option[], value: string): string | null {
  return list.find((o) => o.value === value)?.label ?? null;
}

/** Human-readable view of the current selections, shown before the interview starts. */
export function buildPreview(form: ConfigFormState, options: ConfigOptions): InterviewPreview {
  const questionCount = getPlannedQuestionCount(options, form.interviewType, form.durationMinutes);
  return {
    role: labelFor(options.targetRoles, form.targetRole),
    level: labelFor(options.experienceLevels, form.experienceLevel),
    type: labelFor(options.interviewTypes, form.interviewType),
    difficulty: labelFor(options.difficulties, form.difficulty),
    durationMinutes: form.durationMinutes,
    technologies: form.technologies,
    questionCount,
    minutesPerQuestion:
      questionCount !== null && form.durationMinutes !== null
        ? Math.round((form.durationMinutes / questionCount) * 10) / 10
        : null,
  };
}

export function toRequestBody(form: ConfigFormState) {
  return {
    targetRole: form.targetRole,
    experienceLevel: form.experienceLevel,
    interviewType: form.interviewType,
    difficulty: form.difficulty,
    durationMinutes: form.durationMinutes,
    technologies: form.technologies,
  };
}

export interface ProfileSummary {
  repositoryCount: number;
  hasResume: boolean;
}

/** Counts what the stored GitHub and resume JSON strings contain, without trusting their shape. */
export function summarizeProfile(githubMetaData: unknown, resumeMetaData: unknown): ProfileSummary {
  const parse = (v: unknown): unknown => {
    if (typeof v !== "string") return v ?? null;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  };
  const github = parse(githubMetaData);
  const resume = parse(resumeMetaData);
  return {
    repositoryCount: Array.isArray(github) ? github.length : 0,
    hasResume: typeof resume === "object" && resume !== null && !Array.isArray(resume),
  };
}
