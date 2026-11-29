/**
 * Single source of truth for interview configuration options.
 * The frontend loads these through GET /api/v1/interview-config/options
 * so option lists are never duplicated between apps.
 *
 * The enum values below must stay in sync with the enums in prisma/schema.prisma.
 */

export const TARGET_ROLE_VALUES = [
    "SDE_INTERN",
    "FRONTEND_DEVELOPER",
    "BACKEND_DEVELOPER",
    "FULL_STACK_DEVELOPER",
    "JAVA_DEVELOPER",
    "PYTHON_DEVELOPER",
    "DATA_ANALYST",
    "DEVOPS_ENGINEER",
    "SYSTEM_DESIGN_ENGINEER",
] as const;
export type TargetRole = (typeof TARGET_ROLE_VALUES)[number];

export const EXPERIENCE_LEVEL_VALUES = ["BEGINNER", "INTERMEDIATE", "ADVANCED"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVEL_VALUES)[number];

export const INTERVIEW_TYPE_VALUES = [
    "DSA",
    "TECHNICAL_FUNDAMENTALS",
    "FRONTEND_DEVELOPMENT",
    "BACKEND_DEVELOPMENT",
    "FULL_STACK_DEVELOPMENT",
    "SYSTEM_DESIGN",
    "HR_BEHAVIORAL",
    "PROJECT_DISCUSSION",
    "MIXED_TECHNICAL",
] as const;
export type InterviewType = (typeof INTERVIEW_TYPE_VALUES)[number];

export const DIFFICULTY_VALUES = ["EASY", "MEDIUM", "HARD", "ADAPTIVE"] as const;
export type InterviewDifficulty = (typeof DIFFICULTY_VALUES)[number];

export const DURATION_MINUTES = [15, 30, 45, 60] as const;
export type DurationMinutes = (typeof DURATION_MINUTES)[number];

export const PRESET_TECHNOLOGIES = [
    "Java",
    "Python",
    "C++",
    "JavaScript",
    "TypeScript",
    "React",
    "Next.js",
    "Node.js",
    "Express",
    "PostgreSQL",
    "MongoDB",
    "Redis",
    "Docker",
    "AWS",
] as const;

export const TARGET_ROLE_LABELS: Record<TargetRole, string> = {
    SDE_INTERN: "Software Development Engineer Intern",
    FRONTEND_DEVELOPER: "Frontend Developer",
    BACKEND_DEVELOPER: "Backend Developer",
    FULL_STACK_DEVELOPER: "Full Stack Developer",
    JAVA_DEVELOPER: "Java Developer",
    PYTHON_DEVELOPER: "Python Developer",
    DATA_ANALYST: "Data Analyst",
    DEVOPS_ENGINEER: "DevOps Engineer",
    SYSTEM_DESIGN_ENGINEER: "System Design Engineer",
};

export const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, string> = {
    BEGINNER: "Beginner",
    INTERMEDIATE: "Intermediate",
    ADVANCED: "Advanced",
};

export const INTERVIEW_TYPE_LABELS: Record<InterviewType, string> = {
    DSA: "DSA",
    TECHNICAL_FUNDAMENTALS: "Technical Fundamentals",
    FRONTEND_DEVELOPMENT: "Frontend Development",
    BACKEND_DEVELOPMENT: "Backend Development",
    FULL_STACK_DEVELOPMENT: "Full Stack Development",
    SYSTEM_DESIGN: "System Design",
    HR_BEHAVIORAL: "HR and Behavioral",
    PROJECT_DISCUSSION: "Project Discussion",
    MIXED_TECHNICAL: "Mixed Technical Interview",
};

export const DIFFICULTY_LABELS: Record<InterviewDifficulty, string> = {
    EASY: "Easy",
    MEDIUM: "Medium",
    HARD: "Hard",
    ADAPTIVE: "Adaptive",
};

/** Limits applied to the technology list. */
export const TECHNOLOGY_LIMITS = {
    maxTotal: 15,
    maxCustom: 8,
    customMaxLength: 24,
    customMaxWords: 3,
    /** Letters, digits, spaces and . + # / _ - ; must start with a letter or digit. */
    customPattern: "^[A-Za-z0-9][A-Za-z0-9 .+#/_-]*$",
} as const;

/**
 * Target minutes of interview time per question, per interview type.
 * Used to derive how many questions fit in the chosen duration.
 */
const MINUTES_PER_QUESTION: Record<InterviewType, number> = {
    DSA: 8,
    TECHNICAL_FUNDAMENTALS: 5,
    FRONTEND_DEVELOPMENT: 5,
    BACKEND_DEVELOPMENT: 5,
    FULL_STACK_DEVELOPMENT: 5,
    SYSTEM_DESIGN: 12,
    HR_BEHAVIORAL: 5,
    PROJECT_DISCUSSION: 6,
    MIXED_TECHNICAL: 5,
};

export const MIN_QUESTIONS = 2;
export const MAX_QUESTIONS = 12;

export function computeQuestionCount(type: InterviewType, durationMinutes: number): number {
    const raw = Math.round(durationMinutes / MINUTES_PER_QUESTION[type]);
    return Math.min(MAX_QUESTIONS, Math.max(MIN_QUESTIONS, raw));
}

export function estimateMinutesPerQuestion(durationMinutes: number, questionCount: number): number {
    return Math.round((durationMinutes / questionCount) * 10) / 10;
}

function labelled<T extends string>(values: readonly T[], labels: Record<T, string>) {
    return values.map((value) => ({ value, label: labels[value] }));
}

/** Payload for GET /api/v1/interview-config/options. */
export function getConfigOptions() {
    const questionCounts = Object.fromEntries(
        INTERVIEW_TYPE_VALUES.map((type) => [
            type,
            Object.fromEntries(DURATION_MINUTES.map((d) => [String(d), computeQuestionCount(type, d)])),
        ]),
    ) as Record<InterviewType, Record<string, number>>;

    return {
        targetRoles: labelled(TARGET_ROLE_VALUES, TARGET_ROLE_LABELS),
        experienceLevels: labelled(EXPERIENCE_LEVEL_VALUES, EXPERIENCE_LEVEL_LABELS),
        interviewTypes: labelled(INTERVIEW_TYPE_VALUES, INTERVIEW_TYPE_LABELS),
        difficulties: labelled(DIFFICULTY_VALUES, DIFFICULTY_LABELS),
        durations: [...DURATION_MINUTES],
        presetTechnologies: [...PRESET_TECHNOLOGIES],
        technologyLimits: { ...TECHNOLOGY_LIMITS },
        /** Number of questions planned for each interview type and duration. */
        questionCounts,
    };
}
