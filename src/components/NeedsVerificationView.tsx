import { VERIFICATION_ITEMS } from '../data/architectureData';

export function NeedsVerificationView() {
  return (
    <div className="space-y-8">
      <div className="max-w-3xl space-y-2">
        <p className="text-xs font-medium text-[#526071]">
          Section 5 · Rule 1 compliance
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Needs Verification
        </h1>
        <p className="text-[15px] leading-relaxed text-[#334155]">
          In accordance with Rule 1, none of the items below have been guessed or hardcoded. Each must be verified against the real OS platform, crate version, or installed binary in the indicated phase or spike.
        </p>
      </div>

      <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                <th className="py-3 px-4 whitespace-nowrap">#</th>
                <th className="py-3 px-4 whitespace-nowrap">Area</th>
                <th className="py-3 px-4 whitespace-nowrap">Target Gate</th>
                <th className="py-3 px-4">Item &amp; Rationale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDE2E8]">
              {VERIFICATION_ITEMS.map((item, idx) => (
                <tr key={item.id} className="hover:bg-[#F6F7F9]/60">
                  <td className="py-4 px-4 font-mono text-xs text-[#526071] tabular-nums align-top whitespace-nowrap">
                    {idx + 1}
                  </td>
                  <td className="py-4 px-4 font-medium text-[#0F172A] align-top whitespace-nowrap">
                    {item.area}
                  </td>
                  <td className="py-4 px-4 font-mono text-[12px] text-[#334155] align-top whitespace-nowrap">
                    {item.targetStep}
                  </td>
                  <td className="py-4 px-4 space-y-1 align-top">
                    <div className="text-[#0F172A] font-medium leading-snug">
                      {item.question}
                    </div>
                    <div className="text-xs text-[#526071] leading-relaxed">
                      {item.whyItMatters}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
