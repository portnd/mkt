# 0046. Design Studio: art direction, a scored critique loop and learned taste for brand websites

- **Status:** Proposed (founder asked for it on 2026-12-03; accept after reviewing the client #1
  pilot)
- **Date:** 2026-12-03
- **Deciders:** Founder (sole decision-maker), Claude
- **Related:** ACTION_PLAN §8.14, §8.15.6 and the Web 1 row of §8.15.10; decisions D12, D16; ADR
  [0030](0030-agent-chat-over-mcp-as-the-reasoning-layer.md),
  [0033](0033-web-engine-design-directions-site-workspaces-and-hosting-targets.md) (amended by
  this ADR: how directions are drafted and judged; §1 "a design is data" is unchanged),
  [0041](0041-learning-content-creator.md) (the lesson pattern reused here),
  [0044](0044-web-launch-projects-and-research-foundation.md),
  [0079](0079-read-the-client-before-designing-a-website.md) (amends §6: a brand's design taste comes
  from the client read, not from per-brand lessons).

## Context

The founder rejected three rounds of website directions for client #1 (Bua Rasicha) on
2026-12-03 as rough and unremarkable next to competitors such as Soul Healing House and Soul Glow.
The rounds were drawn on an artifact canvas. Reviewing them showed five causes, none of which is
"the model cannot design":

1. **No idea.** Each direction started from a competitor's page ("like Ice", "like Soul Healing
   House") and changed colours. The result was an average of the market, with no concept of the
   brand's own.
2. **The wrong medium.** A canvas gives coarse control over Thai typography, spacing rhythm, image
   treatment and motion. These are exactly where premium sites differ from ordinary ones.
3. **Generic imagery.** Sixteen Unsplash photos stood in for photography. Premium wellness sites
   get most of their effect from consistent, art-directed real photography.
4. **No judgement loop.** The only check was "it renders". Nothing scored hierarchy, rhythm or
   distinctiveness, and nothing compared the render with the best competitor before showing it.
5. **No memory of taste.** The founder's criticism lived in one conversation. Only one rule
   reached memory ("3 directions, enterprise grade").

ADR 0033 already decided the safe part: a direction is data (tokens, section variants, imagery,
composition), rendered only by reviewed `@agency-os/site-kit` components, never code the model
writes. That stays. What ADR 0033 lacks is everything that makes the data good: an art direction
step, design knowledge, a judgement loop, a site-kit expressive enough to carry a concept, and a
way to learn the founder's and each client's taste.

## Decision

### 1. Art direction comes before tokens

Every `DesignDirection` gains an `artDirection` block that the chat writes first, and that the
automated checks validate before any tokens or sections are accepted:

- **Big idea:** one sentence a client can repeat, tied to at least one confirmed persona finding
  (ADR 0035) by id.
- **Story:** why this idea moves this persona to this lead goal (D14).
- **References:** at least 6, each a public URL with what is borrowed (type, rhythm, imagery,
  motion, structure) and what is deliberately not. At most 2 from the brand's direct competitors.
- **Signature element:** one memorable device the whole site repeats (a shape, a typographic
  gesture, a sound-wave line, a photographic crop).
- **Type system:** a Thai and a Latin family with roles, a modular scale and Thai rules (see §2).
- **Colour:** a palette where every colour has a role, with contrast pairs pre-computed.
- **Layout rhythm:** grid, density, where the layout breaks symmetry, and section pacing.
- **Imagery treatment:** grade, crop rules and a shot list (see §5).
- **Motion profile:** at most 3 motion presets, all off under `prefers-reduced-motion`.

**The three directions in a round must be genuinely different.** The check rejects a round in
which two directions share the same type pairing, or the same layout family and palette family.
Colour swaps of one layout are not three directions.

### 2. Design knowledge the chat loads every time

A versioned package, `packages/design-knowledge`, served to the chat as MCP prompt context by
`draft_design_directions` and `critique_design`:

- **Reference library:** curated sites by category (wellness, hospitality, professional services,
  editorial), each with a public URL, tags and a note on why it works. We store our notes and
  links, not copies of other sites. Screenshots are taken only at critique time and kept
  privately with the critique.
- **Thai typography rules:** tested pairings, a line height of 1.6–1.9 for Thai body text, no
  letter-spacing on Thai, line breaking with word segmentation, and minimum sizes for Thai on
  mobile.
- **Anti-patterns ("the AI look"):** for example purple–blue gradients, three identical icon cards,
  everything centred, emoji as icons, generic stock meditation poses, glassmorphism without
  purpose and a hero with no focal image. The critique fails a direction that shows two or more.
- **The rubric** (§3) and the founder's approved design lessons (§6).

### 3. A scored critique loop before any person sees a direction

1. The worker renders the home, one service page and the corporate page of each direction at 1,440
   and 390 px with Playwright (ADR 0033 §3 step 2 already renders them for axe and Lighthouse).
2. The MCP tool `get_design_render` returns the screenshots to the chat, next to screenshots of
   the two strongest competitor pages from the Research Dossier.
3. The chat runs the prompt `critique_design` and scores each criterion from 1 to 5, with a
   reason tied to a visible part of the render:
   - concept clarity;
   - visual hierarchy;
   - typography (Thai included);
   - spacing and rhythm;
   - colour and contrast;
   - imagery and art direction;
   - distinctiveness compared with the competitors;
   - trust and proof;
   - conversion path to the lead goal;
   - mobile quality.
4. It saves the scores with `save_design_critique` (append-only, one row per round) and revises
   the direction.

**The bar to reach curation:** no criterion below 4, a mean of at least 4.3, at least two recorded
critique rounds, and a written statement of where the direction beats the best competitor. The
deterministic checks of ADR 0033 still run and still block. The Creative Director sees the scores
and the critique history, and can override only with a recorded reason.

### 4. A site-kit that can carry a concept

The site-kit catalogue of ADR 0033 §2 is extended so that the data can express an idea:

- **Section variants with range:** editorial split, full-bleed image, asymmetric overlap, a
  typographic hero, a long-form story, and a sticky media column. Not only centred stacks.
- **Display typography styles,** image treatments (duotone, grain, masks and crops that follow the
  signature element), dividers drawn from the signature element, and an audio sample block.
- **Motion presets:** reveal, parallax with a strict budget, and a hover depth effect. Each
  respects reduced motion and stays inside the Lighthouse budget (≥ 95).

Engineers (Claude Code) write and review these components with tests, as for any package. The
chat still only chooses variants and fills slots (ADR 0033 §1). The pilot prototypes (§7) are the
source for the first premium variants.

### 5. Real imagery first, with a brief

- Each direction carries a shot list and an art direction brief: subjects, light, palette,
  framing and the moments to capture (for client #1: the founder with the instruments, hands and
  bowls, a session in a real living room, a corporate group). The founder or a photographer uses
  it for the shoot.
- **Until the shoot,** previews may use licensed stock photos from Unsplash or Pexels:
  - each is recorded in the creative registry with its licence;
  - each is labelled "ภาพชั่วคราว" (interim image) on internal and client boards;
  - each is graded with the direction's image treatment, so the set looks consistent.
- Stock photos never reach a published site where a real photo of the brand is expected (hero,
  practitioner and testimonials).
- AI-generated images stay under D16, and media creation stays out of the plan (founder,
  2026-12-02).

### 6. Taste that accumulates

- Feedback from the founder, the Creative Director or a client on any direction is saved with the
  MCP tool `propose_design_lesson`. Each lesson has a scope:
  - agency-wide, for example "never ship a hero without a focal image";
  - per brand, for example "Bua: calm, editorial, never mystical".
- A person approves each lesson in the Console, as with the content playbook (ADR 0041).
- Approved lessons are loaded by `draft_design_directions` and `critique_design`. A lesson that
  later directions contradict is flagged for review, not silently dropped.
- Liked and disliked references are kept with the lesson as evidence.

### 7. Pilot before building

Before any Web 1 code, Claude Code builds three directions for client #1 by hand as static HTML
and CSS prototypes, following §1–§5 and running the critique loop with real browser screenshots.

- The prototypes are internal previews. They are not production, not indexed and not a site-kit
  release.
- The founder's verdict calibrates:
  - the rubric weights and pass bar;
  - the anti-pattern list;
  - which layouts become the first site-kit variants.
- The verdict is recorded as the first design lessons.

## Alternatives considered

### Keep designing on an artifact or Figma canvas

- **Why it is tempting:** fast to show something.
- **Rejected:** it is what produced the rejected rounds. Control over Thai type, rhythm and motion
  is coarse, and the result is not what the site-kit renders. A canvas can still be used for
  client presentation boards built from the rendered screenshots.

### Let the model write bespoke code per site

- **Rejected again (ADR 0033):** it puts runtime code from model output on public sites and loses
  the shared quality floor. Expressiveness comes from a richer site-kit instead (§4).

### Rely on a human designer only

- **Not chosen as the default.** It does not scale to the agency's model, and the system can reach
  a premium agency standard with §1–§6.
- **Kept as an option:** an award-level campaign site, custom illustration or photography may need
  human specialists. The art direction brief and shot list (§5) are written to hand to them.

### Generate imagery with AI

- **Out of plan:** media creation was removed by the founder on 2026-12-02, and D16 governs any
  future use.

## Consequences

### Positive

- Directions start from an idea tied to research, not from a competitor's page.
- Nothing reaches a person below a stated quality bar, and every score has a reason the founder
  can read.
- Taste compounds across clients instead of living in one chat.
- The safety model of ADR 0033 is unchanged.

### Negative

- More work before the first board: art direction, knowledge curation and critique rounds.
- The chat's self-critique can be lenient. Mitigations:
  - competitor screenshots side by side;
  - a mandatory "where we beat them" statement;
  - the Creative Director override log;
  - calibration against the founder's verdicts.
- The site-kit grows larger and needs visual regression tests for every variant.

## How it is enforced

- **Zod schema for `artDirection`:**
  - every field is required;
  - at least 6 references;
  - a persona finding id that must exist in insight.
- **Round-level checks:**
  - distinctiveness between the three directions (§1);
  - the critique bar (§3) before the state can move to curation.
- **Critique storage:** critiques are append-only; the Console shows the history and every
  override reason.
- **Golden eval `design_critique`** in the manual `llm-evals.yml`: known-good and known-bad
  renders, including the rejected client #1 rounds, which must score below the bar.
- **Site-kit CI:** visual regression, axe and the Lighthouse budget for every variant (ADR 0033).

## Revisit triggers

- Clients pick a direction in the first round less than 60% of the time after five launches.
- The founder or Creative Director overrides the critique bar on more than 1 in 4 directions.
- Real photography stays unavailable for a client. Revisit imagery with D16.
