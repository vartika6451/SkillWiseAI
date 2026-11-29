import type { ReactNode } from "react";

interface FieldSectionProps {
  title: string;
  /** Id of the control the title labels. Omit for fieldsets, which carry their own legend. */
  htmlFor?: string;
  description?: string;
  error?: string;
  children: ReactNode;
}

/** A titled form section. Sections are separated by hairlines instead of nested cards. */
export function FieldSection({ title, htmlFor, description, error, children }: FieldSectionProps) {
  const heading = (
    <span className="text-sm font-extrabold tracking-tight text-[#121212]">{title}</span>
  );
  return (
    <section className="border-t border-[#121212]/15 py-6 first:border-t-0 first:pt-0 last:pb-0">
      <div className="mb-3">
        {htmlFor ? <label htmlFor={htmlFor}>{heading}</label> : heading}
        {description && <p className="mt-0.5 text-xs font-semibold text-[#121212]/65">{description}</p>}
      </div>
      {children}
      {error && (
        <p role="alert" className="mt-2 text-xs font-bold text-[#8f2a02]">
          {error}
        </p>
      )}
    </section>
  );
}
