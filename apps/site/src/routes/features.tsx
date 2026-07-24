import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, ListChecks } from "lucide-react";

import { PageIntro, ProductPage } from "../components/site-shell";
import { featureGroups, features } from "../features";

export const Route = createFileRoute("/features")({
  head: () => ({
    meta: [
      { title: "Features — KvickChart" },
      {
        name: "description",
        content:
          "The complete KvickChart feature catalog: data, performance, marks, scales, layout, interaction, accessibility, and runtime APIs.",
      },
    ],
  }),
  component: FeaturesPage,
});

function FeaturesPage() {
  return (
    <ProductPage>
      <PageIntro
        description="This catalog follows the implemented product baseline one capability at a time. Every entry links to a runnable example and the documentation that explains its contract."
        eyebrow="Complete feature catalog"
        title="Everything KvickChart implements today."
      />

      <section className="site-container pb-12">
        <div className="grid overflow-hidden rounded-3xl border border-slate-200 bg-white sm:grid-cols-[0.65fr_1.35fr]">
          <div className="border-b border-slate-200 bg-slate-950 p-7 text-white sm:border-b-0 sm:border-r sm:p-9">
            <p className="text-5xl font-semibold tracking-[-0.06em] text-teal-300">
              {features.length}
            </p>
            <p className="mt-2 text-sm font-semibold uppercase tracking-[0.14em] text-slate-300">
              implemented capabilities
            </p>
            <a
              className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-white"
              href="/docs/reference/capability-matrix"
            >
              Open the capability matrix
              <ArrowRight className="size-4" />
            </a>
          </div>
          <nav aria-label="Feature groups" className="grid gap-px bg-slate-200 sm:grid-cols-2">
            {featureGroups.map((group) => (
              <a
                className="bg-white px-6 py-5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-teal-800"
                href={`#${group.id}`}
                key={group.id}
              >
                {group.title}
              </a>
            ))}
          </nav>
        </div>
      </section>

      <div className="site-container space-y-20 pb-24">
        {featureGroups.map((group) => {
          const groupedFeatures = features.filter((feature) => feature.group === group.id);
          return (
            <section aria-labelledby={`${group.id}-title`} id={group.id} key={group.id}>
              <div className="mb-7 grid gap-3 border-b border-slate-200 pb-7 lg:grid-cols-[0.8fr_1.2fr] lg:items-end">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">
                    {groupedFeatures.length} capabilities
                  </p>
                  <h2
                    className="mt-2 text-3xl font-semibold tracking-[-0.045em] text-slate-950"
                    id={`${group.id}-title`}
                  >
                    {group.title}
                  </h2>
                </div>
                <p className="max-w-2xl leading-7 text-slate-600">{group.description}</p>
              </div>

              <div className="grid gap-px overflow-hidden rounded-3xl border border-slate-200 bg-slate-200 md:grid-cols-2">
                {groupedFeatures.map((feature) => {
                  const Icon = feature.icon;
                  return (
                    <article className="bg-white p-7 sm:p-9" id={feature.id} key={feature.id}>
                      <div className="flex items-center justify-between gap-5">
                        <span className="grid size-11 place-items-center rounded-xl bg-slate-950 text-teal-300">
                          <Icon className="size-5" />
                        </span>
                        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
                          {feature.eyebrow}
                        </span>
                      </div>
                      <h3 className="mt-7 text-2xl font-semibold tracking-[-0.035em]">
                        {feature.title}
                      </h3>
                      <p className="mt-3 leading-7 text-slate-600">{feature.summary}</p>
                      <ul className="mt-5 grid gap-2 text-sm leading-6 text-slate-700">
                        {feature.capabilities.map((capability) => (
                          <li className="flex items-start gap-2.5" key={capability}>
                            <CheckCircle2 className="mt-1 size-4 shrink-0 text-teal-700" />
                            {capability}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-6 flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                        <ListChecks className="mt-1 size-4 shrink-0 text-slate-500" />
                        {feature.proof}
                      </div>
                      <div className="mt-6 flex flex-wrap gap-4 text-sm font-semibold">
                        <Link
                          className="inline-flex items-center gap-1.5 text-slate-950"
                          to={feature.example}
                        >
                          Live example
                          <ArrowRight className="size-3.5" />
                        </Link>
                        <Link
                          className="inline-flex items-center gap-1.5 text-teal-800"
                          to={feature.docs}
                        >
                          Read the docs
                          <ArrowRight className="size-3.5" />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </ProductPage>
  );
}
