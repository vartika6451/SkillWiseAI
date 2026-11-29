import z from "zod";
import {
    DIFFICULTY_VALUES,
    DURATION_MINUTES,
    EXPERIENCE_LEVEL_VALUES,
    INTERVIEW_TYPE_VALUES,
    PRESET_TECHNOLOGIES,
    TARGET_ROLE_VALUES,
    TECHNOLOGY_LIMITS,
    type DurationMinutes,
    type ExperienceLevel,
    type InterviewDifficulty,
    type InterviewType,
    type TargetRole,
} from "./constants";

export interface ValidationIssue {
    path: string;
    message: string;
}

export interface InterviewConfigurationData {
    targetRole: TargetRole;
    experienceLevel: ExperienceLevel;
    interviewType: InterviewType;
    difficulty: InterviewDifficulty;
    durationMinutes: DurationMinutes;
    /** Canonical preset names plus validated custom names, de-duplicated. */
    technologies: string[];
    /** Subset of `technologies` that are not presets. */
    customTechnologies: string[];
}

/** Shape check only. Technology contents are validated by normalizeTechnologies. */
const RawInput = z
    .object({
        targetRole: z.enum(TARGET_ROLE_VALUES),
        experienceLevel: z.enum(EXPERIENCE_LEVEL_VALUES),
        interviewType: z.enum(INTERVIEW_TYPE_VALUES),
        difficulty: z.enum(DIFFICULTY_VALUES),
        durationMinutes: z
            .number()
            .int()
            .refine((v) => (DURATION_MINUTES as readonly number[]).includes(v), {
                message: `Duration must be one of: ${DURATION_MINUTES.join(", ")} minutes`,
            }),
        technologies: z.array(z.string().max(100)).max(TECHNOLOGY_LIMITS.maxTotal * 2),
    })
    .strict();

const PRESET_BY_LOWERCASE = new Map<string, string>(PRESET_TECHNOLOGIES.map((t) => [t.toLowerCase(), t]));
const CUSTOM_PATTERN = new RegExp(TECHNOLOGY_LIMITS.customPattern);

export interface NormalizedTechnologies {
    technologies: string[];
    customTechnologies: string[];
    issues: ValidationIssue[];
}

/**
 * Trims, collapses whitespace, maps preset names to their canonical spelling,
 * validates custom names and removes case-insensitive duplicates.
 */
export function normalizeTechnologies(input: readonly string[]): NormalizedTechnologies {
    const issues: ValidationIssue[] = [];
    const seen = new Set<string>();
    const technologies: string[] = [];
    const customTechnologies: string[] = [];

    input.forEach((raw, index) => {
        const path = `technologies.${index}`;
        const cleaned = raw.trim().replace(/\s+/g, " ");
        if (cleaned.length === 0) {
            issues.push({ path, message: "Technology name cannot be empty" });
            return;
        }

        const key = cleaned.toLowerCase();
        if (seen.has(key)) return;

        const preset = PRESET_BY_LOWERCASE.get(key);
        if (preset) {
            seen.add(key);
            technologies.push(preset);
            return;
        }

        const words = cleaned.split(" ").length;
        if (cleaned.length > TECHNOLOGY_LIMITS.customMaxLength) {
            issues.push({
                path,
                message: `"${cleaned.slice(0, 30)}…" is longer than ${TECHNOLOGY_LIMITS.customMaxLength} characters`,
            });
        } else if (words > TECHNOLOGY_LIMITS.customMaxWords) {
            issues.push({ path, message: `"${cleaned}" has more than ${TECHNOLOGY_LIMITS.customMaxWords} words` });
        } else if (!CUSTOM_PATTERN.test(cleaned) || !/[A-Za-z]/.test(cleaned)) {
            issues.push({
                path,
                message: `"${cleaned}" is not a valid technology name (letters, digits, spaces and . + # / _ - only)`,
            });
        } else {
            seen.add(key);
            technologies.push(cleaned);
            customTechnologies.push(cleaned);
        }
    });

    if (customTechnologies.length > TECHNOLOGY_LIMITS.maxCustom) {
        issues.push({
            path: "technologies",
            message: `At most ${TECHNOLOGY_LIMITS.maxCustom} custom technologies are allowed`,
        });
    }
    if (technologies.length > TECHNOLOGY_LIMITS.maxTotal) {
        issues.push({
            path: "technologies",
            message: `At most ${TECHNOLOGY_LIMITS.maxTotal} technologies can be selected`,
        });
    }

    return { technologies, customTechnologies, issues };
}

export type ParseResult =
    | { success: true; data: InterviewConfigurationData }
    | { success: false; issues: ValidationIssue[] };

/** Validates an untrusted request body. This is the authoritative validation. */
export function parseInterviewConfiguration(body: unknown): ParseResult {
    const parsed = RawInput.safeParse(body);
    if (!parsed.success) {
        return {
            success: false,
            issues: parsed.error.issues.map((issue) => ({
                path: issue.path.map(String).join(".") || "body",
                message: issue.message,
            })),
        };
    }

    const { technologies, customTechnologies, issues } = normalizeTechnologies(parsed.data.technologies);
    // Behavioral interviews are not tied to a stack; every other type needs at least one technology.
    if (issues.length === 0 && technologies.length === 0 && parsed.data.interviewType !== "HR_BEHAVIORAL") {
        issues.push({ path: "technologies", message: "Select at least one technology" });
    }
    if (issues.length > 0) return { success: false, issues };

    return {
        success: true,
        data: {
            targetRole: parsed.data.targetRole,
            experienceLevel: parsed.data.experienceLevel,
            interviewType: parsed.data.interviewType,
            difficulty: parsed.data.difficulty,
            durationMinutes: parsed.data.durationMinutes as DurationMinutes,
            technologies,
            customTechnologies,
        },
    };
}
