"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass } from "./ui";

export interface FormState {
  error?: string;
  /** e.g. a link to the existing contact when an email is already taken */
  link?: { href: string; label: string };
  ok?: string;
}

/**
 * A form wired to a server action that returns `FormState`. Shows the error or success message
 * under the fields. Successful actions usually redirect, so most never render `ok`.
 */
export function ActionForm({
  action,
  children,
  className = "space-y-4",
  resetOnSuccess = false,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form
      action={formAction}
      className={className}
      // Bump the key after a success to clear inputs (e.g. the note box).
      key={resetOnSuccess && state.ok ? state.ok : undefined}
    >
      {children}
      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
          {state.link && (
            <>
              {" "}
              <Link href={state.link.href} className="underline">
                {state.link.label}
              </Link>
            </>
          )}
        </p>
      )}
    </form>
  );
}

export function SubmitButton({ children, pendingText, className = buttonClass }: { children: React.ReactNode; pendingText?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? (pendingText ?? "Saving…") : children}
    </button>
  );
}
