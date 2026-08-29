# Design handoff — the review as an expanded constellation

For a Claude Design session. Goal: on the satellite nodes (role models,
favorite media), the moment the draft is proposed for authorization stops
being a card stack in the chat column and becomes **the field itself**: the
circling dots expand back into their cards, swaying with the node, evenly
spaced across the freed screen, while the chat history steps away. The client
reads their own words hanging in orbit, and authorizes from there. The
deliverable comes back as a self-contained live mock (details at the end);
the engine and client wiring are ours and not part of this handoff.

## Where this picks up

Handoff 4 (rm-satellites) is implemented and live, with adjustments made in
production since the mock — design against THIS state, not the original:

- Orbit **rx 138** (not 158), tilt −14°, squish cos 76°, period 14s. The
  orbit line is earned (fades in only once a dot circles). Dot names ride
  the lower arc, always to the dot's right; on the entry (chat) side the
  name waits until sin ≥ .7 (~44° past the horizontal, ramp .25) before
  fading in. While a dot is hovered, only the hovered name draws.
- **No leader lines anywhere** on satellite nodes, and **no per-message
  thread dots** — the thread carries only the node, the orbit, and (at the
  seal) one big authorize knot.
- The capture block is frameless (.br7-satcap: eyebrow / name in the display
  face / one italic line per answer / "✓ Your words, kept exactly." foot),
  paper-halo text-shadow, pointer-inert, soft-following the node's sway
  (lerp .12). It is **content-fit** (max-content, capped 300px),
  **right-edge anchored** below the node's equator: a bare name hugs at
  nodeX−96 with its top at **nodeY+28**, and once detail lines land the gap
  widens to 150 while the block widens, easing left (CSS left .8s). Dock:
  the block scales to .012 in 420ms, cubic-bezier(.55,0,.8,.35), origin at
  its measured center x and 38% height; the dot condenses late (cubic-in,
  0→5px) and flies 1500ms easeInOutQuart to the freest of three 120° slots.
- The node name steps aside while capture needs the room (canvas glide to
  top-center for waking sessions; a −64px label rise otherwise) and comes
  home after absorption.
- Authorization today: the collapse arms only when every dot is on orbit,
  then a 1500ms infall (radius 1→.145, angular speed rising ×~3.4), pigment
  takes the node, two-ring ping. **This ceremony stays** — the new review
  presentation must hand off into it.
- The review data is already mapped client-side: for each entity we hold
  its authored record (name/title, the admired-qualities or attractions
  lines — the enriching answer included — and for role models the
  alike/unlike pair). An amended re-draft diffs per entity, and only the
  CHANGED entity re-runs the standard flow.

## The moment to design

The interview ends, the induction runs, and the counselor proposes the draft.
Today that draft renders as a bordered card stack inside the chat column
(gallery labels / catalog cards + a pattern section + Change it / Sounds like
me), while the dots keep circling beside it — two records of the same thing,
one of them cramped.

What we want instead:

1. **The chat steps away.** History and composer hide (how — fade, slide,
   recede — is the session's call). The field belongs to the review.
2. **Each dot expands into its card.** The reverse of the dock: the dot
   swells and the card scales up out of it at its position — the client
   watches their words come back out of the knot. Stagger and timing are the
   session's call; the collapse curve above is the natural mirror.
3. **Cards hang evenly across the freed space**, swaying with the node
   (soft-follow, same .12 family), each readable in full — the frameless
   satellite grammar, not the chat's bordered cards. Whether they hold
   still at stations or keep the faintest drift is the session's call;
   they must be comfortably readable.
4. **Authorize from the field.** On "Sounds like me": cards collapse back to
   their dots (dock ceremony, en masse or staggered), and the existing
   infall + pigment + ping absorbs them. On "Change it": the conversation
   returns (see open questions), and when the re-draft lands, only the
   changed card re-sets — in place, since the cards are already out.

## What must find a home on the field

The entity cards are the easy part. The review also carries:

- **The pattern material** (role models): the primacy trait and repeated
  traits with their echoes across models — about all of them, about none of
  them in particular. A center plaque under the node? A fourth card? It must
  not read as one more entity.
- **Guides** (a parent recorded with care, never a model) — today folded
  into the labels.
- **shared_by_all** — the one closing line about all of them together.
- **The verification line**: "✓ N of your exact phrases, checked against
  what you actually said · Underlined phrases are verbatim — your own words,
  kept intact." Verbatim marks (the underlines) matter — they are the
  product's honesty. Where do they live when the cards are frameless?
- **The authorize language** (playbook-worded, e.g. "Your words, just
  sorted. Anything that doesn't sound like you, change it…") and the two
  actions — **Change it / Sounds like me**. These are the only interactive
  elements on the field; everything else stays pointer-inert.

## Constraints (the house rules)

- **Mono discipline**: color = authored meaning. Pigment arrives at
  authorization, not before. The review field is ink on paper.
- **The cursor-war rule**: idle motion is canvas paint or a single translate
  on a pointer-inert element. No per-frame DOM styling near the pointer, no
  CSS animations under a parked cursor. The expanded cards may sway exactly
  the way the capture block does today.
- **The dot lifecycle is the knot lifecycle**: no dot → dot on keep →
  circling, inspectable → absorbed at authorization. Expansion is the
  record made visible, not a new object — a card and its dot are the same
  thing in two states.
- **EN and RU as equals** — RU strings run longer; the layout must carry
  both. Both themes wired to [data-theme] (dark is native; light is paper).
- Typography and geometry come from the repo verbatim: Lora for the display
  and body voices, Karla for labels; the icosahedron level-2 sphere recipe;
  sway ±26px on a 6.5s cycle (bell-falloff along the thread); the Saturn
  wait-rings (33/44/38 ×1.6) during thinking.
- **Narrow viewports fall back** to today's in-column review — same gate
  as capture (min ~300px of stage room). Design for ~1140px and up.

## Counts and layout reality

Two or three entity cards (media accepts two; role models wants three), plus
the pattern/shared material, plus the action pair. The node sits left of
center with the chat column (~415px) on the right — hidden during review,
so the freed space is nearly the whole stage width at ~1140–1728px. Cards
are up to ~300px wide and ~120–220px tall at capture sizes; the review may
size them differently if the reading experience wants it.

## Deliverables (same bundle shape as rm-satellites)

- A standalone HTML + support.js **live click-through mock**: review arrives
  → chat recedes → dots expand (staggered) → reading state with sway →
  "Change it" → one card re-sets from a scripted re-draft → "Sounds like me"
  → collapse → infall → pigment. Scripted state machine, no model.
- A **states sheet** (the dsx format): reading state EN and RU, both themes,
  2-entity and 3-entity layouts, the pattern material's home, the fallback
  note.
- A **README** with the flow beats and every number (positions, spacing
  model, stagger, easings, durations) lifted or extended from the repo's
  recipes, so the port is verbatim.
- A **conversation.md** of the decisions as they unfolded.

## Open questions for the session

1. The spacing model: what does "evenly across the free space" mean with 2
   vs 3 entities plus the pattern plaque — a wider ring? stations around the
   node? a loose grid that still reads as orbit?
2. Do expanded cards hold their stations, or keep a slow orbital drift?
   Reading comfort wins any tie.
3. Where the actions and the authorize language live — with the node, at
   the field's foot, or on a card of their own?
4. How the chat returns for "Change it" — the amend is a conversation, and
   the counselor talks the change through before revising. Do the cards stay
   out while the chat slides back, or does the field yield?
5. The changed-card re-set: today the standard flow replays (came down as a
   dot, record displays, collapses, flies back). With cards already out,
   does the changed card re-set in place (ink refresh?) or make the full
   round trip?
6. Does hover still mean anything when every card is out — or does it
   retire until the cards collapse back to dots?
