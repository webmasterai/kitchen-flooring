import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/page/Breadcrumbs";
import { PageHero } from "@/components/page/PageHero";
import { termsPage } from "@/lib/content";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata(
  termsPage.title,
  "Terms of Service and project estimate conditions for Kitchen & Flooring Depot.",
);

export default function TermsPage() {
  return (
    <>
      <PageHero
        eyebrow={`Effective ${termsPage.effectiveDate}`}
        title={termsPage.title}
        description="Review our website terms, consultation policies, and estimate guidelines."
      />
      <Breadcrumbs items={[{ href: "/", label: "Home" }, { label: "Terms of Service" }]} />
      <section className="bg-white py-14 lg:py-20">
        <div className="container-site max-w-3xl space-y-8">
          {/* Draft Notice Banner */}
          <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-4.5 text-xs text-amber-900 leading-relaxed">
            <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-amber-800 mb-1">
              <svg className="h-4 w-4 shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>Notice for Client Review</span>
            </div>
            <p>{termsPage.draftNotice}</p>
          </div>

          {termsPage.sections.map((section) => (
            <div key={section.heading} className="border-b border-neutral-100 pb-6 last:border-b-0">
              <h2 className="heading-display text-xl font-bold text-gray-900 font-serif">{section.heading}</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-gray-600">{section.body}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

