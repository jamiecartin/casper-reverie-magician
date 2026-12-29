import Link from "next/link";
import { ActionForm, SubmitButton, type FormState } from "@/components/action-form";
import { inputClass, labelClass, secondaryButtonClass } from "@/components/ui";
import type { Contact360 } from "@/lib/api";

/** Shared by "new contact" and "edit contact". */
export function ContactForm({
  action,
  contact,
  then,
  cancelHref,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  contact?: Contact360;
  then?: string;
  cancelHref: string;
}) {
  const v = contact;
  return (
    <ActionForm action={action} className="space-y-6">
      {v && <input type="hidden" name="id" value={v.id} />}
      {then && <input type="hidden" name="then" value={then} />}

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Name and contact</legend>
        <label className={labelClass}>
          First name
          <input name="firstName" required maxLength={100} defaultValue={v?.firstName} className={inputClass} autoComplete="off" />
        </label>
        <label className={labelClass}>
          Last name
          <input name="lastName" required maxLength={100} defaultValue={v?.lastName} className={inputClass} autoComplete="off" />
        </label>
        <label className={labelClass}>
          Email <span className="font-normal text-slate-500">(required; their sign-in later)</span>
          <input name="email" type="email" required defaultValue={v?.email} className={inputClass} autoComplete="off" />
        </label>
        <label className={labelClass}>
          Phone numbers <span className="font-normal text-slate-500">(comma separated)</span>
          <input name="phones" defaultValue={v?.phones.join(", ")} className={inputClass} autoComplete="off" />
        </label>
        <label className={labelClass}>
          Other emails <span className="font-normal text-slate-500">(comma separated)</span>
          <input name="emails" defaultValue={v?.emails.join(", ")} className={inputClass} autoComplete="off" />
        </label>
        <label className={labelClass}>
          Tags <span className="font-normal text-slate-500">(comma separated)</span>
          <input name="tags" defaultValue={v?.tags.join(", ")} className={inputClass} placeholder="vip, beta" />
        </label>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Address and preferences</legend>
        <label className={`${labelClass} sm:col-span-2`}>
          Address line 1
          <input name="addressLine1" defaultValue={v?.addressLine1 ?? ""} className={inputClass} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Address line 2
          <input name="addressLine2" defaultValue={v?.addressLine2 ?? ""} className={inputClass} />
        </label>
        <label className={labelClass}>
          City
          <input name="city" defaultValue={v?.city ?? ""} className={inputClass} />
        </label>
        <label className={labelClass}>
          State or region
          <input name="region" defaultValue={v?.region ?? ""} className={inputClass} />
        </label>
        <label className={labelClass}>
          Postal code
          <input name="postalCode" defaultValue={v?.postalCode ?? ""} className={inputClass} />
        </label>
        <label className={labelClass}>
          Country <span className="font-normal text-slate-500">(2-letter code)</span>
          <input name="country" maxLength={2} defaultValue={v?.country ?? ""} className={inputClass} placeholder="US" />
        </label>
        <label className={labelClass}>
          Time zone
          <input name="timezone" defaultValue={v?.timezone ?? ""} className={inputClass} placeholder="America/Chicago" />
        </label>
        <label className={labelClass}>
          Preferred channel
          <select name="preferredChannel" defaultValue={v?.preferredChannel ?? ""} className={inputClass}>
            <option value="">No preference</option>
            <option value="chat">Chat</option>
            <option value="email">Email</option>
            <option value="phone">Phone</option>
          </select>
        </label>
      </fieldset>

      <div className="flex gap-2">
        <SubmitButton>{v ? "Save changes" : then === "case" ? "Create contact and continue" : "Create contact"}</SubmitButton>
        <Link href={cancelHref} className={secondaryButtonClass}>
          Cancel
        </Link>
      </div>
    </ActionForm>
  );
}
