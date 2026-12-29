import { ActionForm, SubmitButton } from "@/components/action-form";
import { inputClass, labelClass, secondaryButtonClass } from "@/components/ui";
import { DEVICE_TYPES } from "@/lib/format";
import { addDevice } from "../../actions";

export function AddDeviceForm({ contactId }: { contactId: string }) {
  return (
    <ActionForm action={addDevice} resetOnSuccess className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="contactId" value={contactId} />
      <label className={labelClass}>
        Type
        <select name="type" defaultValue="OTHER" className={inputClass}>
          {Object.entries(DEVICE_TYPES).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Make
        <input name="make" className={inputClass} placeholder="e.g. Netlink" />
      </label>
      <label className={labelClass}>
        Model
        <input name="model" className={inputClass} placeholder="e.g. AX3000" />
      </label>
      <label className={labelClass}>
        OS
        <input name="osName" className={inputClass} placeholder="e.g. Android" />
      </label>
      <label className={labelClass}>
        OS version
        <input name="osVersion" className={inputClass} />
      </label>
      <label className={labelClass}>
        Serial number
        <input name="serialNumber" className={inputClass} />
      </label>
      <label className={labelClass}>
        IMEI
        <input name="imei" className={inputClass} />
      </label>
      <div className="flex items-end sm:col-span-2">
        <SubmitButton className={secondaryButtonClass} pendingText="Adding…">Add device</SubmitButton>
      </div>
    </ActionForm>
  );
}
