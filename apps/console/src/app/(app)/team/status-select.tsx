"use client";

/** Submits its form as soon as a lead picks a new status for an agent. */
export function StatusSelect({ name, value }: { name: string; value: string }) {
  return (
    <select
      name="status"
      defaultValue={value}
      key={value}
      aria-label={`Status for ${name}`}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
      className="rounded-md border border-slate-200 bg-white py-1 pr-7 pl-2 text-sm dark:border-slate-700 dark:bg-slate-950"
    >
      <option value="ONLINE">Online</option>
      <option value="AWAY">Away</option>
      <option value="OFFLINE">Offline</option>
    </select>
  );
}
