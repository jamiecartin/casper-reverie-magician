import Link from "next/link";
import { Card } from "@/components/ui";

export default function NotFound() {
  return (
    <Card className="mx-auto max-w-md text-center">
      <h1 className="text-lg font-semibold">Not found</h1>
      <p className="mt-1 text-sm text-slate-500">This record doesn&apos;t exist, or it belongs to another organization.</p>
      <Link href="/cases" className="mt-4 inline-block text-sm text-blue-700 underline dark:text-blue-400">Back to cases</Link>
    </Card>
  );
}
