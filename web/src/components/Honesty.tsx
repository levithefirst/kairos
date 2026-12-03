import { useId } from "react";
import { doc } from "../lib/links";
import { Container, Grid } from "../ui/layout";
import { TextLink } from "../ui/Button";

/**
 * "How the money moves". Every line comes from the repo:
 * README "Security notes", "Limitations (honest)" and the keeper table (measured costs, median, testnet units);
 * docs/ARCHITECTURE.md "Shares"; contracts/src/RebalancingVault.sol (no fee, never-paused withdraw, owner bounds);
 * contracts/src/lib/KairosMath.sol (Uniswap V2 0.3% fee, 997/1000).
 */
const GROUPS: { h: string; rows: [string, string][] }[] = [
  {
    h: "Who holds what",
    rows: [
      ["Your tokens", "The vault contract holds the tokens. You hold vault shares (kVS on the demo) that entitle you to your pro-rata slice of whatever the vault holds."],
      ["Withdrawals", "Withdrawals are never paused. Burn your shares and the vault returns your slice."],
      ["The owner", "The owner can pause rebalancing and change the target and band inside fixed limits, but cannot move depositors' tokens."],
      ["The Reactive contract", "It lives on the Reactive Network and holds only the small balance it needs to pay its own gas. It never holds your tokens."],
      ["Who can rebalance", "Only the Reactive callback proxy, carrying our Reactive contract's address. The vault checks both."],
    ],
  },
  {
    h: "Fees and costs",
    rows: [
      ["Kairos fee", "None. Deposits round slightly up and withdrawals slightly down in the vault's favour, and that is all."],
      ["Pool fee", "0.3% of each rebalancing swap, charged by the Uniswap V2 pair."],
      ["Callback gas", "About 0.0000019 ETH per rebalance (median), paid from the vault's ETH reserve."],
      ["Reactive gas", "About 0.043 lREACT per rebalance (median), paid by the Reactive contract."],
    ],
  },
  {
    h: "Risks",
    rows: [
      ["Money", "Two vaults hold real money: the Base and Arbitrum mainnet vaults, about $4 each. The testnet vaults hold demo tokens with no value."],
      ["Price source", "The mainnet vaults trade on the pool's own price, so a large manipulation right before a rebalance could cost the vault up to its slippage bound, which is 50 bps (0.5%) on mainnet. v3 and the Pilot add a Chainlink check for this reason."],
      ["Owner policy", "A bad but bounded policy is possible. A production version would put the owner behind a timelock."],
      ["Relay delays", "The Reactive Network can deliver a callback late. The vault does nothing until it arrives, and the next pool update asks again."],
      ["Audit", "Self-audit only, in the repo. No third-party audit."],
    ],
  },
]


/** One SVG for every width: a vertical line diagram, capped in width so its mono text stays 11 to 15 px. */
function MoneyDiagram() {
  const id = useId().replace(/:/g, "");
  const a = `hm-a-${id}`;
  const mono = { fontFamily: "var(--font-mono)", fontSize: 14.5, fill: "var(--text-faint)" } as const;
  const Box = ({ x, y, w, t, sub }: { x: number; y: number; w: number; t: string; sub: string }) => (
    <g>
      <rect x={x} y={y} width={w} height={54} rx={2} fill="var(--surface)" stroke="var(--text-faint)" strokeOpacity={0.6} />
      <text x={x + 12} y={y + 23} fontSize="16" fill="var(--text)" fontFamily="var(--font-sans)">
        {t}
      </text>
      <text x={x + 12} y={y + 42} {...mono} letterSpacing="0.06em">
        {sub}
      </text>
    </g>
  );
  return (
    <svg
      viewBox="0 0 340 366"
      className="mx-auto block h-auto w-full max-w-[360px]"
      role="img"
      aria-label="Your wallet deposits kETH and kUSD into KairosVault on Base Sepolia and gets kVS shares; withdrawals return tokens. The vault swaps on the Uniswap V2 pair. The pair's Sync events are read by KairosReactive on Lasna, which sends a callback to the vault."
    >
      <defs>
        <marker id={a} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M1 1L7 4L1 7" fill="none" stroke="context-stroke" strokeWidth="1.25" />
        </marker>
      </defs>
      <Box x={0} y={0} w={230} t="Your wallet" sub="ANY ADDRESS" />
      <Box x={0} y={104} w={230} t="KairosVault" sub="BASE · HOLDS TOKENS" />
      <Box x={0} y={208} w={230} t="Uniswap V2 pair" sub="BASE · 0.3% FEE" />
      <Box x={110} y={312} w={230} t="KairosReactive" sub="LASNA · HOLDS lREACT" />

      {/* wallet <-> vault */}
      <path d="M40 54 V104" stroke="var(--text-muted)" markerEnd={`url(#${a})`} />
      <text x="48" y="84" {...mono}>deposit</text>
      <path d="M150 104 V54" stroke="var(--text-muted)" markerEnd={`url(#${a})`} />
      <text x="158" y="84" {...mono}>withdraw</text>
      {/* vault <-> pair */}
      <path d="M40 158 V208" stroke="var(--text-muted)" markerStart={`url(#${a})`} markerEnd={`url(#${a})`} />
      <text x="48" y="188" {...mono}>rebalance swap</text>
      {/* pair -> reactive (read only) */}
      <path d="M180 262 V312" stroke="var(--text-faint)" strokeDasharray="3 3" markerEnd={`url(#${a})`} />
      <text x="172" y="292" textAnchor="end" {...mono}>Sync, read only</text>
      {/* reactive -> vault: callback */}
      <path d="M320 312 V131 H230" fill="none" stroke="var(--text-muted)" markerEnd={`url(#${a})`} />
      <text x="312" y="196" textAnchor="end" {...mono} fill="var(--text-muted)">callback</text>
    </svg>
  );
}

export function Honesty() {
  return (
    <section id="money" aria-labelledby="money-h" className="pt-section-sm md:pt-section-md lg:pt-section-lg">
      <Container>
        <Grid className="gap-y-8">
          <div className="col-span-12 lg:col-span-6">
            <h2 id="money-h" className="m-0 font-display text-h2" data-reveal="heading">
              Where your money sits, and who can touch it
            </h2>
            <p className="mt-5 mb-0 max-w-measure text-text-muted" data-reveal="text">
              Short version: the vault contract holds the tokens, and no server holds a key to them. The details below come from the{" "}
              <TextLink href={doc("README.md")} target="_blank" rel="noreferrer">
                README
              </TextLink>{" "}
              and the{" "}
              <TextLink href={doc("docs/SELF-AUDIT.md")} target="_blank" rel="noreferrer">
                self-audit
              </TextLink>
              , which you can open from here.
            </p>
          </div>
          <div className="col-span-12 lg:sticky lg:top-[calc(var(--header-h,72px)+24px)] lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:self-start">
            <div className="rounded-card border border-line bg-surface p-5 md:p-8">
              <MoneyDiagram />
            </div>
          </div>
          <div className="col-span-12 lg:col-span-6">
            {GROUPS.map((g) => (
              <div key={g.h} className="mt-6 first:mt-0 md:mt-8">
                <h3 className="label m-0 font-normal text-text-faint">{g.h}</h3>
                <dl className="m-0 mt-2 border-t border-line">
                  {g.rows.map(([k, v]) => (
                    <div key={k} className="border-b border-line py-2 text-[15px] sm:grid sm:grid-cols-12 sm:gap-x-4 sm:py-2.5">
                      <dt className="inline font-medium sm:col-span-4 sm:block">
                        {k}
                        <span className="sm:hidden">.</span>{" "}
                      </dt>
                      <dd className="m-0 inline text-text-muted sm:col-span-8 sm:block">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </Grid>
      </Container>
    </section>
  );
}
