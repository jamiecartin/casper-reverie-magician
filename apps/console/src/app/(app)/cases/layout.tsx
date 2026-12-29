/**
 * Case pages render a `panel` slot beside the page. Following a contact link from any case page
 * opens that contact's profile in a side panel instead of leaving the case (see @panel).
 */
export default function CasesLayout({ children, panel }: { children: React.ReactNode; panel: React.ReactNode }) {
  return (
    <>
      {children}
      {panel}
    </>
  );
}
