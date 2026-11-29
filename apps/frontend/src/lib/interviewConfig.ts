import axios from "axios";
import { API_BASE_URL } from "./config";
import {
  toRequestBody,
  type ConfigFormState,
  type ConfigOptions,
  type SavedConfiguration,
} from "./interviewConfigForm";

export interface InterviewSetupData {
  status: string;
  configuration: SavedConfiguration | null;
  githubMetaData: string | null;
  resumeMetaData: string | null;
  savedQuestionCount: number;
}

export interface ApiFieldError {
  path: string;
  message: string;
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly code: string | null,
    public readonly fieldErrors: ApiFieldError[],
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

function toApiError(err: unknown, fallback: string): ApiRequestError {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string; code?: string; errors?: ApiFieldError[] } | undefined;
    if (err.response) {
      return new ApiRequestError(
        data?.message || fallback,
        err.response.status,
        data?.code ?? null,
        Array.isArray(data?.errors) ? data.errors : [],
      );
    }
    return new ApiRequestError("Cannot reach the server. Check your connection and try again.", null, "NETWORK_ERROR", []);
  }
  return new ApiRequestError(fallback, null, null, []);
}

export async function fetchConfigOptions(): Promise<ConfigOptions> {
  try {
    const res = await axios.get<ConfigOptions>(`${API_BASE_URL}/api/v1/interview-config/options`);
    return res.data;
  } catch (err) {
    throw toApiError(err, "Could not load interview options.");
  }
}

export async function fetchInterviewSetup(interviewId: string): Promise<InterviewSetupData> {
  try {
    const res = await axios.get(`${API_BASE_URL}/api/v1/interview/${encodeURIComponent(interviewId)}`);
    const d = res.data;
    return {
      status: d.status,
      configuration: d.configuration ?? null,
      githubMetaData: d.githubMetaData ?? null,
      resumeMetaData: d.resumeMetaData ?? null,
      savedQuestionCount: Array.isArray(d.questions) ? d.questions.length : 0,
    };
  } catch (err) {
    throw toApiError(err, "Could not load this interview.");
  }
}

/** Validates, plans (AI) and saves the configuration. Can take several seconds. */
export async function saveInterviewConfiguration(
  interviewId: string,
  form: ConfigFormState,
): Promise<SavedConfiguration> {
  try {
    const res = await axios.put<{ configuration: SavedConfiguration }>(
      `${API_BASE_URL}/api/v1/interview/${encodeURIComponent(interviewId)}/configuration`,
      toRequestBody(form),
      { timeout: 90_000 },
    );
    return res.data.configuration;
  } catch (err) {
    throw toApiError(err, "Could not save the interview configuration.");
  }
}
