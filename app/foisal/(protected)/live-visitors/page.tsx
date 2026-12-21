import { LiveVisitorsPanel } from "@/components/admin/live-visitors-panel";
import { BiText } from "@/components/i18n/bi-text";

export const dynamic = "force-dynamic";

export default function LiveVisitorsPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold sm:text-2xl">
          <BiText bn="লাইভ ভিজিটর" en="Live Visitors" />
        </h1>
        <p className="mt-0.5 text-[12px] text-sand-100/60">
          <BiText
            bn="এই মুহূর্তে কতজন ওয়েবসাইটে আছেন এবং কোন পণ্য কতজন দেখছেন — রিয়েল-টাইমে দেখুন।"
            en="See how many visitors are on the site right now and which products they are viewing in real time."
          />
        </p>
      </div>

      <LiveVisitorsPanel />
    </div>
  );
}
