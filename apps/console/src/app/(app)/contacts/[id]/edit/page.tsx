import { Card, PageHeader } from "@/components/ui";
import { load, type Contact360 } from "@/lib/api";
import { fullName } from "@/lib/format";
import { updateContact } from "../../../actions";
import { ContactForm } from "../../contact-form";

export const metadata = { title: "Edit contact · Casper Reverie Magician" };

export default async function EditContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const contact = await load<Contact360>(`/contacts/${id}`);
  return (
    <div className="max-w-3xl">
      <PageHeader title={`Edit ${fullName(contact)}`} />
      <Card>
        <ContactForm action={updateContact} contact={contact} cancelHref={`/contacts/${id}`} />
      </Card>
    </div>
  );
}
