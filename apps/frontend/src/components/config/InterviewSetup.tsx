import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { AlertCircle, ArrowLeft, ArrowRight, Cpu, Loader2, Pencil, Play, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  ApiRequestError,
  fetchConfigOptions,
  fetchInterviewSetup,
  saveInterviewConfiguration,
  type InterviewSetupData,
} from "@/lib/interviewConfig";
import {
  buildPreview,
  emptyForm,
  formFromConfiguration,
  getFormProblems,
  summarizeProfile,
  type ConfigFormState,
  type ConfigOptions,
  type SavedConfiguration,
} from "@/lib/interviewConfigForm";
import { DifficultySelector } from "./DifficultySelector";
import { DurationSelector } from "./DurationSelector";
import { FieldSection } from "./FieldSection";
import { InterviewSummary } from "./InterviewSummary";
import { PlanPreview } from "./PlanPreview";
import { RoleSelector } from "./RoleSelector";
import { SegmentedControl } from "./SegmentedControl";
import { SelectField } from "./SelectField";
import { TechnologyPicker } from "./TechnologyPicker";

type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; options: ConfigOptions; setup: InterviewSetupData };

const primaryButton =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#121212] bg-[#b83804] px-5 text-sm font-bold text-white transition-colors hover:bg-[#962d03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#121212] focus-visible:ring-offset-2 focus-visible:ring-offset-[#dfdcce] disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#121212] bg-[#e6e4d5] px-5 text-sm font-bold text-[#121212] transition-colors hover:bg-[#d8d4c1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b83804] disabled:cursor-not-allowed disabled:opacity-50";

function Shell({ children, backTo }: { children: ReactNode; backTo?: () => void }) {
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#7a7dcd] font-sans text-[#121212] selection:bg-[#b83804] selection:text-white">
      <div className="pointer-events-none absolute inset-0 z-0 bg-grid-pattern" />
      <header className="relative z-10 border-b border-[#121212] bg-[#7a7dcd]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#121212] bg-[#b83804]">
              <Cpu className="h-4 w-4 text-white" aria-hidden="true" />
            </div>
            <span className="text-lg font-extrabold tracking-tight">
              SkillWise<span className="font-semibold text-[#b83804]">.ai</span>
            </span>
          </div>
          {backTo && (
            <button
              type="button"
              onClick={backTo}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-bold hover:text-[#b83804] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b83804]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Profile
            </button>
          )}
        </div>
      </header>
      <main className="relative z-10 mx-auto max-w-6xl px-4 py-8 sm:px-6 md:py-12">{children}</main>
    </div>
  );
}

export function InterviewSetup() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [load, setLoad] = useState<LoadState>({ kind: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [form, setForm] = useState<ConfigFormState>(emptyForm);
  const [saved, setSaved] = useState<SavedConfiguration | null>(null);
  const [phase, setPhase] = useState<"configure" | "review">("configure");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<ApiRequestError | null>(null);

  // Load option lists and the interview in parallel.
  useEffect(() => {
    if (!id) {
      setLoad({ kind: "error", message: "This interview link is missing its ID." });
      return;
    }
    let cancelled = false;
    setLoad({ kind: "loading" });

    Promise.all([fetchConfigOptions(), fetchInterviewSetup(id)])
      .then(([options, setup]) => {
        if (cancelled) return;

        if (["IN_PROGRESS", "PAUSED", "COMPLETED", "CANCELLED"].includes(setup.status) || setup.savedQuestionCount > 0) {
          toast.info("This interview has already started.");
          navigate(`/interview/${id}`, { replace: true });
          return;
        }

        if (setup.configuration) {
          setForm(formFromConfiguration(setup.configuration));
          if (setup.configuration.plan) {
            setSaved(setup.configuration);
            setPhase("review");
          }
        }
        setLoad({ kind: "ready", options, setup });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof ApiRequestError ? err.message : "Something went wrong while loading this page.";
        setLoad({ kind: "error", message });
      });

    return () => {
      cancelled = true;
    };
  }, [id, navigate, reloadKey]);

  const update = useCallback(<K extends keyof ConfigFormState>(key: K, value: ConfigFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSubmitError(null);
  }, []);

  const options = load.kind === "ready" ? load.options : null;
  const setup = load.kind === "ready" ? load.setup : null;

  const problems = useMemo(() => (options ? getFormProblems(form, options) : []), [form, options]);
  const preview = useMemo(() => (options ? buildPreview(form, options) : null), [form, options]);
  const profile = useMemo(
    () => summarizeProfile(setup?.githubMetaData ?? null, setup?.resumeMetaData ?? null),
    [setup],
  );

  async function handleGenerate() {
    if (!id || problems.length > 0 || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const configuration = await saveInterviewConfiguration(id, form);
      setSaved(configuration);
      setPhase("review");
      window.scrollTo({ top: 0, behavior: "smooth" });
      toast.success("Interview plan ready.");
    } catch (err) {
      const apiError =
        err instanceof ApiRequestError ? err : new ApiRequestError("Something went wrong. Please try again.", null, null, []);
      if (apiError.status === 409) {
        toast.info(apiError.message);
        navigate(`/interview/${id}`, { replace: true });
        return;
      }
      setSubmitError(apiError);
    } finally {
      setSubmitting(false);
    }
  }

  if (load.kind === "loading") {
    return (
      <Shell>
        <div role="status" className="flex flex-col items-center justify-center gap-3 py-32 text-sm font-bold">
          <Loader2 className="h-6 w-6 animate-spin text-[#b83804]" aria-hidden="true" />
          Loading interview setup…
        </div>
      </Shell>
    );
  }

  if (load.kind === "error" || !options || !preview) {
    return (
      <Shell backTo={() => navigate("/")}>
        <div role="alert" className="mx-auto max-w-md rounded-2xl border border-[#121212] bg-[#dfdcce] p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[#b83804]" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-extrabold">Could not load the setup page</h1>
          <p className="mt-1 text-sm font-semibold text-[#121212]/75">
            {load.kind === "error" ? load.message : "Unexpected state."}
          </p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <button type="button" className={secondaryButton} onClick={() => setReloadKey((k) => k + 1)}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
            <button type="button" className={secondaryButton} onClick={() => navigate("/")}>
              Back to start
            </button>
          </div>
        </div>
      </Shell>
    );
  }

  // ---- Review phase: show the generated plan and start button ----
  if (phase === "review" && saved?.plan) {
    const savedPreview = buildPreview(formFromConfiguration(saved), options);
    return (
      <Shell backTo={() => navigate("/")}>
        <PageTitle title="Your interview plan" subtitle="Review the plan, then start when you are ready." />
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
          <PlanPreview plan={saved.plan} />
          <InterviewSummary
            preview={savedPreview}
            profile={profile}
            actions={
              <>
                <button type="button" className={primaryButton} onClick={() => navigate(`/interview/${id}`)}>
                  <Play className="h-4 w-4" aria-hidden="true" />
                  Start interview
                </button>
                <button type="button" className={secondaryButton} onClick={() => setPhase("configure")}>
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Edit configuration
                </button>
              </>
            }
          />
        </div>
      </Shell>
    );
  }

  // ---- Configure phase ----
  const showFieldError = (field: keyof ConfigFormState) =>
    submitError?.fieldErrors.find((e) => e.path === field || e.path.startsWith(`${field}.`))?.message;

  return (
    <Shell backTo={() => navigate("/")}>
      <PageTitle
        title="Configure your interview"
        subtitle="Tell us what you are preparing for. We build a plan around your goals, stack and profile."
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleGenerate();
          }}
          className="rounded-2xl border border-[#121212] bg-[#dfdcce] p-5 sm:p-8"
          aria-busy={submitting}
        >
          <fieldset disabled={submitting} className="min-w-0 border-0 p-0">
            <legend className="sr-only">Interview configuration</legend>

            <FieldSection title="Target role" htmlFor="target-role" error={showFieldError("targetRole")}>
              <RoleSelector
                id="target-role"
                roles={options.targetRoles}
                value={form.targetRole}
                onChange={(v) => update("targetRole", v)}
                disabled={submitting}
              />
            </FieldSection>

            <FieldSection title="Experience level" error={showFieldError("experienceLevel")}>
              <SegmentedControl
                name="experience-level"
                legend="Experience level"
                options={options.experienceLevels}
                value={form.experienceLevel || null}
                onChange={(v) => update("experienceLevel", v)}
                columns="grid-cols-1 sm:grid-cols-3"
                disabled={submitting}
              />
            </FieldSection>

            <FieldSection title="Interview type" htmlFor="interview-type" error={showFieldError("interviewType")}>
              <SelectField
                id="interview-type"
                options={options.interviewTypes}
                value={form.interviewType}
                onChange={(v) => update("interviewType", v)}
                placeholder="Select the kind of interview"
                disabled={submitting}
              />
            </FieldSection>

            <FieldSection title="Difficulty" error={showFieldError("difficulty")}>
              <DifficultySelector
                difficulties={options.difficulties}
                value={form.difficulty}
                onChange={(v) => update("difficulty", v)}
                disabled={submitting}
              />
            </FieldSection>

            <FieldSection title="Duration" error={showFieldError("durationMinutes")}>
              <DurationSelector
                durations={options.durations}
                value={form.durationMinutes}
                onChange={(v) => update("durationMinutes", v)}
                disabled={submitting}
              />
            </FieldSection>

            <FieldSection
              title="Technology stack"
              description={
                form.interviewType === "HR_BEHAVIORAL"
                  ? "Optional for behavioral interviews."
                  : "Choose the technologies you want to be asked about."
              }
              error={showFieldError("technologies")}
            >
              <TechnologyPicker
                options={options}
                selected={form.technologies}
                onChange={(next) => update("technologies", next)}
                disabled={submitting}
              />
            </FieldSection>
          </fieldset>
        </form>

        <InterviewSummary
          preview={preview}
          profile={profile}
          problems={problems}
          actions={
            <>
              {submitError && (
                <div role="alert" className="rounded-xl border border-[#8f2a02] bg-[#b83804]/10 p-3 text-xs font-bold text-[#8f2a02]">
                  {submitError.message}
                </div>
              )}
              <button
                type="button"
                className={primaryButton}
                disabled={problems.length > 0 || submitting}
                onClick={() => void handleGenerate()}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Building your plan…
                  </>
                ) : (
                  <>
                    {saved ? <RefreshCw className="h-4 w-4" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
                    {saved ? "Regenerate plan" : "Generate interview plan"}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
              {saved?.plan && !submitting && (
                <button type="button" className={secondaryButton} onClick={() => setPhase("review")}>
                  Back to current plan
                </button>
              )}
            </>
          }
        />
      </div>
    </Shell>
  );
}

function PageTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-8">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-2 max-w-2xl text-sm font-semibold text-[#121212]/80 sm:text-base">{subtitle}</p>
    </div>
  );
}
