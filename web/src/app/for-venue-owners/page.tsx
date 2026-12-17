import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClass } from '@/components/button';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { Steps } from '@/components/steps';

export const metadata: Metadata = {
  title: 'Sponsorship for venue owners',
  description:
    'Learn how LinkUp gives promoted venues in Lleida more visibility when they fit a group’s night out.',
};

const steps = [
  {
    title: 'Promote your venue',
    text: 'Any eligible venue can appear in a plan. Once sponsorship opens, you’ll be able to pay to have your venue marked as promoted.',
  },
  {
    title: 'Reach the right groups',
    text: 'When several places fit, the planner gives promoted venues preference. That can help groups discover you while they’re deciding where to go.',
  },
  {
    title: 'Keep it clear',
    text: 'A plan can include at most one promoted venue. We label that stop “Sponsored” in the app and on the website so everyone can identify it.',
  },
];

export default function VenueOwnersPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="grid items-center gap-12 pt-12 sm:pt-16 lg:grid-cols-[1fr_27rem] lg:gap-20">
          <div>
            <p className="font-display text-2xl font-black text-coral uppercase">
              For venue owners
            </p>
            <h1 className="mt-4 font-display text-[clamp(3.75rem,10vw,7.5rem)] leading-[0.95] font-black text-butter uppercase text-balance">
              Be part of their night.
            </h1>
            <p className="mt-6 max-w-[32rem] text-lg leading-relaxed text-mauve">
              LinkUp helps groups plan a night out in Lleida, from dinner to the last stop.
              Sponsorship can help more groups discover your venue when it fits their plans.
            </p>
          </div>

          <figure className="max-w-md sm:-rotate-2">
            <figcaption className="mb-4 font-display text-2xl font-black uppercase">
              A Friday night example
            </figcaption>
            <div className="rounded-xl bg-butter text-wine">
              <div className="p-6 sm:p-8">
                <p className="font-display text-5xl font-black uppercase">Dinner for four</p>
                <p className="mt-2 font-bold">20:30 · €25 each · Up to 2 km on foot</p>
              </div>
              <div className="relative rounded-b-xl border-t-[3px] border-dashed border-wine/60 bg-coral p-6 sm:p-8">
                <span
                  aria-hidden="true"
                  className="absolute -top-3 -left-2.5 size-5 rounded-full bg-wine"
                />
                <span
                  aria-hidden="true"
                  className="absolute -top-3 -right-2.5 size-5 rounded-full bg-wine"
                />
                <p className="font-display text-3xl font-black uppercase">
                  Could your restaurant fit?
                </p>
                <p className="mt-2 leading-relaxed">
                  An €18 dinner a kilometre away could work. If your kitchen closes at 20:00,
                  sponsorship can’t put you in that dinner slot.
                </p>
              </div>
            </div>
          </figure>
        </div>

        <Steps title="How sponsorship works" steps={steps} />

        <section
          aria-labelledby="fair"
          className="mt-16 grid gap-6 border-t-[3px] border-dashed border-plum pt-12 md:grid-cols-2">
          <h2
            id="fair"
            className="font-display text-5xl leading-none font-black text-butter uppercase text-balance sm:text-6xl">
            The group comes first
          </h2>
          <div className="max-w-prose leading-relaxed text-mauve">
            <p className="font-bold text-blush">
              Sponsorship never guarantees a place in a plan. Some nights have no sponsored stops.
            </p>
            <p className="mt-3">
              The whole plan must fit the group’s budget. Each visit must fit your opening hours and
              the group’s schedule. Their chosen activities, travel distance, available transport
              and accessibility needs still apply. LinkUp uses group size to calculate the total
              cost.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="next"
          className="mt-16 flex flex-col gap-8 rounded-3xl bg-plum p-6 sm:p-12 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2
              id="next"
              className="font-display text-4xl font-black text-butter uppercase sm:text-5xl">
              Interested in sponsoring?
            </h2>
            <p className="mt-4 max-w-[32rem] leading-relaxed text-mauve">
              Sponsorship signups aren’t open yet. See how a group compares times, prices and
              distances in a LinkUp plan.
            </p>
          </div>
          <Link href="/#example-night" className={`${buttonClass} self-start lg:self-center`}>
            See an example plan
          </Link>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
