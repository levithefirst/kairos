import { StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { Container, Grid, Section, Rule } from "../ui/layout";
import { Label, Tag } from "../ui/Label";
import { Button, ButtonLink, TextLink } from "../ui/Button";
import { Stat } from "../ui/Stat";
import { Card } from "../ui/Card";
import { Dial, DialMark } from "../ui/Dial";
import { Accordion } from "../ui/Accordion";
import { Icon, type IconName } from "../ui/Icon";

// Figures below are the real batch numbers from docs/data/numbers.json (2026-11-18, 50 runs).
const ICONS: IconName[] = ["arrow-right", "arrow-up-right", "alert", "swap", "close", "plus", "copy", "check"];

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="py-12">
      <Rule label={title} className="mb-8" />
      {children}
    </div>
  );
}

function Preview() {
  const [n, setN] = useState(0);
  return (
    <main>
      <Section space="sm">
        <Container>
          <Label>Kairos Vault / components</Label>
          <h1 className="mt-4 font-display text-h1">Component preview</h1>
          <p className="mt-4 max-w-measure text-body-l text-text-muted">Not linked from the site and not in the production build.</p>

          <Block title="Type">
            <p className="font-display text-display-xl">Kairos</p>
            <h2 className="mt-6 font-display text-h2">The right second, every time.</h2>
            <h3 className="mt-6 text-h3 font-medium">Lasna reacts</h3>
            <p className="mt-4 max-w-measure text-body text-text-muted">
              Any swap on the kETH/kUSD pair emits Sync. KairosReactive prices the mirrored holdings at the new reserves and runs the policy.
            </p>
            <p className="mt-4 text-label label text-text-faint">Label · Base Sepolia · 84532</p>
          </Block>

          <Block title="Grid, 12 columns">
            <Grid className="gap-y-2">
              {Array.from({ length: 12 }, (_, i) => (
                <div key={i} className="col-span-1 h-10 rounded-control border border-line bg-surface" />
              ))}
              <div className="col-span-12 md:col-span-7 rounded-control border border-line bg-surface p-4 label text-text-faint">Text, columns 1 to 7</div>
              <div className="col-span-12 md:col-span-5 rounded-control border border-line bg-surface-2 p-4 label text-text-faint">Data, columns 8 to 12</div>
            </Grid>
          </Block>

          <Block title="Buttons">
            <div className="flex flex-wrap items-center gap-4">
              <Button size="lg" onClick={() => setN(n + 1)}>Skew the pool</Button>
              <Button size="lg" disabled>Ready in 12 s</Button>
              <Button size="lg" disabled>Guest button resting</Button>
              <Button variant="secondary" icon="swap">Retry the callback</Button>
              <ButtonLink href="#loop" icon="arrow-right">Run a live loop</ButtonLink>
              <span className="num text-text-muted">clicks {n}</span>
            </div>
          </Block>

          <Block title="Links">
            <p className="max-w-measure text-text-muted">
              The three legs are linked on-chain by the skew tx hash. Read the <TextLink href="#">callback payload</TextLink> in the source.
            </p>
            <p className="mt-4 flex flex-wrap gap-6">
              <TextLink variant="quiet" href="#">Judge guide</TextLink>
              <TextLink variant="quiet" external href="https://sepolia.basescan.org">Or trigger it yourself on Basescan</TextLink>
            </p>
          </Block>

          <Block title="Labels and tags">
            <div className="flex flex-wrap items-center gap-4">
              <Label>Origin · Base Sepolia</Label>
              <Label tone="muted">Last recorded run</Label>
              <Tag tone="positive">In band</Tag>
              <Tag tone="negative">Out of band</Tag>
              <Tag tone="accent">Rebalancing</Tag>
              <Tag tone="muted">Guest button off</Tag>
            </div>
          </Block>

          <Block title="Stats">
            <Grid className="gap-y-10">
              <Stat className="col-span-12 md:col-span-5" size="xl" value="1,775" unit="ms" label="Full loop, p50" />
              <Stat className="col-span-6 md:col-span-3" size="lg" value="1,400" unit="ms" label="On-chain, p50" />
              <Stat className="col-span-6 md:col-span-2" size="md" value="50/50" label="Runs rebalanced" />
              <Stat className="col-span-6 md:col-span-2" size="md" value="50.00%" label="kETH weight" />
            </Grid>
          </Block>

          <Block title="Dial">
            <Grid className="items-center gap-y-10">
              <div className="col-span-12 flex justify-center md:col-span-6">
                <Dial value={1.775 / 5} size="min(100%, 360px)" label="Full loop p50: 1,775 ms on a 5 second dial">
                  <Label>Full loop, p50</Label>
                  <Stat className="mt-2" size="lg" value="1,775" unit="ms" />
                </Dial>
              </div>
              <div className="col-span-12 md:col-span-6">
                <Dial value={0.6} size={160} className="mb-8" />
                <p className="max-w-measure text-text-muted">
                  60 ticks, one amber hand. The hand sweeps from 12 o&apos;clock to its value in 1.2 s, or starts there with reduced motion.
                  Small version below, as a loader and as a progress mark.
                </p>
                <div className="mt-6 flex items-center gap-6">
                  <span className="inline-flex items-center gap-3 text-text-muted">
                    <DialMark spinning label="Loading" /> loading the live loop…
                  </span>
                  <DialMark size={16} value={0.35} />
                  <DialMark size={24} value={0.7} />
                </div>
              </div>
            </Grid>
          </Block>

          <Block title="Card">
            <Grid className="gap-y-6">
              <Card className="col-span-12 md:col-span-6">
                <Label>Vault</Label>
                <dl className="m-0 mt-4">
                  {[
                    ["Pool price", "2,765.78 kUSD/kETH"],
                    ["Target ± band", "50.00% ± 1.50%"],
                    ["Rebalances executed", "[live]"],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 border-b border-line py-2 last:border-0">
                      <dt className="text-text-muted">{k}</dt>
                      <dd className="num m-0">{v}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
              <Card interactive className="col-span-12 md:col-span-6">
                <a href="#" className="flex h-full items-start justify-between gap-4 no-underline">
                  <span>
                    <Label>KairosVault · Base Sepolia</Label>
                    <span className="num mt-3 block">0x77ca…d1e5</span>
                  </span>
                  <Icon name="arrow-up-right" size={20} className="card-icon text-text-muted" />
                </a>
              </Card>
            </Grid>
          </Block>

          <Block title="Accordion">
            <div className="max-w-3xl">
              <Accordion
                items={[
                  { q: "Who holds the tokens?", a: "The vault contract on Base Sepolia. Kairos has no server that holds keys to it." },
                  { q: "What triggers a rebalance?", a: "Any swap on the pair emits Sync. react() on Lasna checks band, pending, cooldown and dust, then requests a callback." },
                  { q: "Can I withdraw at any time?", a: "Yes. Withdrawals return your pro-rata tokens and are never paused." },
                ]}
              />
            </div>
          </Block>

          <Block title="Icons, 16 and 20 px">
            <div className="flex flex-wrap gap-8">
              {ICONS.map((i) => (
                <div key={i} className="flex flex-col items-center gap-3">
                  <span className="flex items-center gap-3 text-text">
                    <Icon name={i} size={16} />
                    <Icon name={i} size={20} />
                  </span>
                  <span className="label text-text-faint">{i}</span>
                </div>
              ))}
            </div>
          </Block>
        </Container>
      </Section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
