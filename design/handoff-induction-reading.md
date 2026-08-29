# Design handoff — the induction readings: deep reading for the derived nodes

For a Claude Design session. Goal: the reading experience of the journey's
back half — the eight derived nodes whose composed texts the client must
actually read, reflect on, and sign. The interview half now captures and
signs on the field (satellites, the constellation review); the induction
readings are the last un-designed surface, and our own usage logs say they
are being skimmed. The deliverable comes back as a live mock bundle (details
at the end); engine and client wiring are ours.

## Why this exists — the evidence from our own logs

Numbers below are mined from every journey on this machine: five real
completed journeys plus thirty golden benchmark runs (fictional client).
Metrics only — no client text leaves the logs, by policy.

**The back half is a book chapter read in minutes.** Median reading text per
derived node, real journeys:

| node                | read text (median words) | shape it already has |
|---------------------|--------------------------|----------------------|
| character_sketch    | ~250                     | sketch 184 + core_traits + solves |
| perspective         | ~365                     | statement 125 + preoccupation 19 + first-story reading 73 + leitmotifs |
| script              | ~434                     | six fields: statement 154, scene 37, credo 31, passive→active 53, notes 89, phrases 31 |
| preferred_settings  | ~430                     | four Ps ~25–32 each + niche 37 + evidence |
| action_recipe       | ~534                     | directions 145 + week_one 105 (stepped lists) |
| advice_to_self      | ~126                     | call_to_action + motto + answers_the_request |
| identity_statement  | ~95 × 3 candidates       | candidates picker |
| **life_portrait**   | **~650**                 | **6 titled movements × ~111 words (p90 166) + ~11 verbatim key_quotes** |

Cumulative: roughly **2,800 words of composed reflective prose**, sentence
median 26 words (p90 53) — long-breathed counseling prose, not web copy.

**It is being rubber-stamped.** Authorize-to-authorize gaps in the real
journeys, generation time INCLUDED: character_sketch 1.2–7.6 min,
advice_to_self **0.3–2.0 min**, script 2.3–16 min, life_portrait 3.3–10.5
min. Subtract the multi-step induction (extract → salience → compose runs
tens of seconds to a couple of minutes on the small tier) and the portrait —
the counseling deliverable itself — is being read in about two minutes:
right at or past the research's ~250 wpm skim threshold, on the densest text
in the app. And the amend affordance is used in **1 of 39** real node
sessions: the review is a one-way gate in practice.

**The reflection IS the intervention.** Savickas's change mechanism
(articulate → reflect → macro-narrative) makes the reading step the point of
the whole exercise, and validation work on the related My Career Story
workbook found reflective capacity and hope rising when the reflection is
actually engaged. A skimmed portrait is a failed treatment delivered
successfully.

## The research base (attached: "Designing for Deep Reading", Opus)

Design against these, in order of evidence strength:

1. **Segmenting is the lever** (Mayer, 10/10 tests, median effect 0.79):
   learner-paced chunks with an explicit user-controlled Continue — for a
   ~700-word text, 5–9 cards of ~80–150 words, one idea per card. Boundary
   conditions (complex material, novice reader) match us exactly.
2. **Self-reference is our unfair advantage** (Symons & Johnson meta,
   129 studies, ~0.45): the texts are built from the client's own words —
   already primed for deep encoding. Pair chunks with light, optional
   micro-responses (a highlight, "which line feels most true", a one-tap
   reaction) — meaning-making interaction, never friction.
3. **Coercion fails, always** (Obar & Oeldorf-Hirsch; "performative
   scrolling"): no forced timers, no must-scroll gates, no "I read this"
   checkboxes. Default-full presentation beats optional reveals; skimming to
   the end must stay possible.
4. **User-triggered reveals good, auto-timed reveals bad** (NN/G).
5. **Honest inherent progress** ("Movement 3 of 6") to say "short and
   finite" — never a claimed completion booster; progress-bar lift claims
   are marketing.
6. **Typography is a completion lever**: 50–75 CPL (~66 ideal; 30–50
   mobile), line-height ~1.5, **body ≥16px**. Our current reading surface is
   13.5–14.5px Lora in a ~400px chat column — record-keeping type, not
   deep-reading type.
7. **Scrollytelling preserved comprehension and measurably improved
   engagement/clarity/load** (CHI 2026, N=454) — a candidate treatment for
   the portrait specifically, user-triggered only.

Caveats the session should respect: pagination-vs-scroll is a wash for
comprehension (cards win on reflection affordances, not comprehension);
most evidence measures comprehension, not completion; verify exact effect
sizes against the originals before quoting them in any formal spec.

## The punchline the data hands us

**The portrait is already authored in card form.** Six titled movements,
~111 words each, plus ~11 key quotes of the client's exact words — the
artifact IS the research's 5–9 × 80–150 prescription. Script, perspective,
recipe, settings all carry natural field-level chunks of 20–150 words. The
current UI flattens all of it into one scrolling column and puts a button at
the bottom. The design task is not to invent structure — it is to stop
hiding the structure we already compose.

## The flow to design (the client's ruling — this is the spine)

**One big card at a time, each confirmed into orbit.** The reading is the
capture grammar run in reverse gear:

1. The induction composes; the counselor's staged whispers carry the wait.
2. The FIRST chunk appears as a satellite card beside the node — the
   capture-block grammar at reading scale: reading typography (≥16px,
   ~66 CPL, 1.5 line height, generous space — a reading card, not the chat
   column), the movement's title, the client's key quotes set apart as the
   self-reference layer (their words visibly theirs — display treatment,
   not only underlines).
3. The reader **confirms or amends it**. Confirm is a feather-light
   "Noted"-weight tap — Mayer's Continue made meaningful, never a
   checkbox-flavored gate (the coercion evidence is unambiguous). Amend is
   RIGHT THERE, scoped to this chunk — the model revises ~111 words inside
   a fence and cannot misattribute across the text; the revised card
   re-sets in place (the existing ink-refresh + pulse) and is confirmed
   again.
4. On confirm the card **collapses to its dot and docks to orbit** — the
   established dock ceremony. The next card appears. And so on.
5. The circling dots ARE the stepper — progress made physical ("three of
   six circling"). **Going back is free**: tap a circling dot (or a quiet
   ← → affordance) and its card returns for re-reading or a late amend;
   returning NEVER un-confirms the cards after it — re-docking is quiet,
   no ceremony replayed.
6. All chunks circling → the authorize foot (the existing constellation
   sign-off) → the seal: fold → board → ring home → infall → pigment.

This one flow covers the portrait (6 movement cards) and the mid-weights
(script/perspective/sketch/settings/recipe/advice — their fields are the
cards, 3–6 per node, chunk sizes in the table above). The interview half
already taught every beat of this grammar; the reading half completes it.

**identity_statement**: 95 words × 3 candidates — the goal-card grammar
(one card + wording picker) already fits; inherit it, don't redesign it.

**The induction wait, mostly absorbed.** Per-card pacing hides the wait
after the first card by construction — the reader is with card 1 while
nothing later is needed yet. Design the remaining first-card wait as the
counselor's staged whispers (honest progress per induce step); if the
session wants movements revealing as they compose, reveals mark READY and
are read on TAP — never auto-advance, and the design must degrade cleanly
when composition finishes faster than reading.

**5. What to instrument** (so the design can be judged later): per-card
dwell time and card-to-card drop-off. The research's thresholds: drop-off
above ~20–30% on early cards → chunks too long/too many; dwell implying
well under ~250 wpm → skimming (fix with better chunks and prompts, never
with timers).

## House rules (unchanged)

Mono discipline; cursor-war rule (idle motion is canvas or a single
translate on pointer-inert elements; interactions are event-driven); the
verbatim honesty layer (underlines / quote treatment — the client's words
are never restyled into ours); EN and RU as equals (RU runs longer);
[data-theme] both ways; narrow stages fall back to the in-column review;
REDUCED motion = no choreography, full content. The node vocabulary (sphere,
thread, dots, the seal) is established — the reading surface should feel
like a chamber of the same building, not a new app.

## Deliverables (the rm-review bundle shape)

- A standalone HTML + support.js **live click-through mock**: induction wait
  (staged whispers) → the portrait movement sequence (6 cards, stepper,
  quote layer, micro-response) → sign-off into the existing seal; plus one
  mid-weight node (script) in whichever grammar the session settles on.
- A **states sheet**: movement card EN/RU, both themes, first/middle/last
  states, the wait state, the micro-response states, narrow fallback note.
- A **README** with the flow beats and every number (card sizes, type
  scale, spacing, timings, easings), repo-recipe faithful, for a verbatim
  port.
- A **conversation.md** of the decisions.

## Open questions for the session

1. The reading card's station: does it hold one fixed place beside the node
   (each card arriving where the last one stood — a lectern), or does each
   card arrive nearer its eventual orbit slot? Reading comfort wins ties.
2. Confirm/amend affordance ON the card: wording and weight ("Noted" /
   "Sounds like me" per chunk vs a wordless advance), and where the scoped
   amend input lives (inline under the card? the chat sliding back?).
3. The stepper's visible form: dots-as-stepper alone, or also a quiet
   "Movement 3 of 6" line / ← → pair? (Honest inherent progress — never a
   completion-booster bar.)
4. Do the client's key quotes deserve a tap-to-keep gesture (a highlight
   that could seed identity_statement / the closing), or is quote display
   treatment alone enough for this round?
5. The first-card wait: staged whispers only, or movements revealing as
   composed (READY-marked, tap-to-read)?
6. RU lengths: movement cards run longer in Russian — the card scale must
   carry ~166-word (p90) movements in both languages without scrolling
   inside the card. If a card must scroll internally, is that acceptable or
   should the chunking re-slice?
