import { Card, PageHeader } from "@/components/ui";
import { createContact } from "../../actions";
import { ContactForm } from "../contact-form";

export const metadata = { title: "New contact · Casper Reverie Magician" };

export default async function NewContactPage({ searchParams }: { searchParams: Promise<{ then?: string }> }) {
  const { then } = await searchParams;
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="New contact"
        subtitle={then === "case" ? "After saving, you'll open a case for this customer." : undefined}
      />
      <Card>
        <ContactForm action={createContact} then={then === "case" ? "case" : undefined} cancelHref={then === "case" ? "/cases/new" : "/contacts"} />
      </Card>
    </div>
  );
}
