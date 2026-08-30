# The testing-round plan — 27 items, grouped

Michael's first full pass over the unified field grammar, 2026-08-30. Every item
verified against the code, the Savickas book (2nd ed., page cites below), and
the on-disk logs/artifacts before planning. Items keep Michael's original
numbers in parentheses.

Legend: ⚑ = a decision Michael should confirm before we build.

---

## A. Field mechanics — plain bugs, no design questions

**A1. Ring apex above the screen (1).** Root cause found: at full review the
ellipse has no tilt (`tl = REV_TILT * (1 - K)` → 0 at K=1), yet `orbRevLayout`
ceilings the vertical semi-axis at `(ny − 56) / 0.703` — the divisor inflates
`ryR` to 1.42×(ny−56), pushing the apex ~87px above the viewport for a
mid-screen node. Fix: ceiling `ryR ≤ ny − 64` (apex margin), floor kept small
enough that high nodes stay legal; bottom arc may run off-screen (it reads as
horizon, not as a crop).

**A2. Dots freeze while the orbit transforms (2).** In the seal, boarded dots
DO keep circling through board → circle → shrink → infall. The dead window is
*before* boarding: from authorize until the boarding beat (~0.4s + 140ms/card
+ 560ms) each dot sits motionless at its knot while its card folds into it.
Fix: give knot-parked dots a slow drift during the fold wait (and audit every
seal beat for zero-velocity moments) — angular motion never stops between
authorize and absorb.

**A3. Amend stacks two layouts (4).** `orbRevAmend` un-hides the chat but
leaves the whole review DOM (cards, plaque, picker) on stage at 30% opacity.
Michael's ruling: **on amend the field rolls back to the chat state** — one
state at a time, never a dimmed overlay. The review presentation tears down,
the base orbit keeps circling its dots, the chat returns at full strength; on
the re-drafted push the field presents afresh. The reading's fenced amend is
already in-card — no change there.

**A4. Model card properties duplicated + mislabeled (7).** The review card
renders `descriptors` unlabeled, then `similarities`/`differences` labeled —
and the induced draft put every answer into `descriptors` too, so each line
shows twice and the first "LIKE YOU" label lands on the admire text.
Michael's rulings folded in: attribution must be correct, and the card shows
**only** the three parts — descriptors, LIKE YOU, UNLIKE YOU — never a raw
prose dump. Fix: **assemble the entity part of the draft mechanically from
the slot values** — name/admire/same/differ are already captured in separate
slots, so each answer can only land under its own label; misattribution
becomes structurally impossible (stronger than telling a model to attribute).
The induce keeps only the pattern (primacy, echoes, shared, guides).

**A5. Drop cap in the wrong column (13).** The clipping body uses two CSS
columns + a floated `::first-letter`; on short stories the balancer defers the
float to column 2 ("P graze") while the text stays in column 1. Fix: bodies
under ~90 chars render single-column (JS class on the clipping), drop cap kept.

**A6. Reading card taller than the screen (16).** `perspective_statement` came
back long; the lectern card has no height cap, so the buttons fell below the
fold with no scroll. Michael's ruling: **split by paragraphs** — a long field
becomes several PART cards on its paragraph breaks (the fence path stays the
field, so amends still land). A max-height + internal scroll stays only as
the last-resort safety net for a single unbreakable paragraph.

**A7. Big cards must not sway (18).** The reading card and expanded review
cards follow `swayF`. Eyes tire on swaying body text. Fix: sway contribution
fades out with card scale — the small forming block still breathes with the
node, any card at reading scale sits still. The ring and dots keep swaying
(they're the field; the card is the page).

**A8. ← Previous is dead (22).** `orbReadReopen` guards
`if (rd.phase === "read") return` — but the button only exists on the reading
card, which only exists in the `read` phase. It can never fire. Fix: while
reading, Previous (and tapping a circling dot) does an **in-place swap** — the
current card's dot un-docks, content crossfades to the target card (the ink
animation we already have), no flight choreography. The launch path stays for
reopening from the all-docked state.

**A9. PDF justify (27).** The export is Electron `printToPDF` over the grown
body. Add `text-align: justify; hyphens: auto` to the print body copy (the
clips already carry `lang`, so hyphenation works in both languages).

---

## B. One grammar — finish the unification, purge the string

**B1. ER stories become satellites (11, kills 14).** The newspaper wall was
the last string-dweller, and at review it now collides with the constellation
it duplicates. Unify: ER captures into a clipping-styled block by the node
(borderless newspaper face, same triple-gate slots), completion shrinks it to
an orbit dot named by the headline. The wall (layoutHangs, hangRowFor,
newsKnotGeom, the 55px leaders) retires. Review seeds dots from orbit exactly
like models/media. Clipping typography survives in the capture block and the
review cards — the *wall* dies, the *newspaper* lives.

**B2. Purge every dot-on-string (6).** Re-entering a woven node still pushes
the authored end-knot onto the thread (`pushKnot(true)` in `inlineSeal` and in
the resume walker), and the record view docks cards to the string. After B1
nothing legitimate docks to the string anymore. Purge: `pushKnot` and
`dockCard` go entirely; **the record view for field nodes re-presents the
constellation** — orbit up, dots docked from the artifact, cards on hover/tap,
Amend / Reset / Continue in the foot. Wording sweep: "on the string, circling"
→ "circling"; "Gone to print — on your string" → "Gone to print — circling";
"On the wall — hung on your string" and "Catalogued — on your string" retire
with the wall; comments mentioning the string-dock get rewritten. The braid
thread itself (the journey) is untouched — it's the *chat* string that ends.

**B3. Motto as an object from the start (9).** The motto elicit is two baked
questions already — it converts cleanly to slots mode with a **fixed-title
entity**: the block appears titled "Motto", the first answer fills the
property verbatim, the origin answer adds the detail line, done → orbit. This
also retires motto's judge loop (one less LLM in the room). Decided: the goal
object forms at the *synthesis* moment (the block condenses out of the chat
once candidates exist), not from the first message — D1 shows exactly why a
mechanical first-message grab is wrong for the goal. Motto's property is
verbatim; the goal's is a restatement the user picks.

**B4. No pattern → use the whole ring (10).** When there's no plaque the
center is dead space. Cards distribute around the full ellipse at even angles
(3 media cards ≈ top, lower-left, lower-right), skipping the node's own
angular sector; with a plaque the top-arc row stays as-is. Suggestion beyond
the ask: with 2 cards use the two upper diagonals rather than opposite poles —
opposite poles read as confrontation, diagonals as constellation.

**B5. Reading authorize previews (20).** At sign time the dots are bare
numerals. Add one plaque-sized **rotating preview card** beneath the ring:
crossfades through the confirmed parts (title + first line) every ~5s, pauses
on hover, tap → reopens that part. Hovering a dot still shows its title;
reopen stays free. (This is Michael's "rotate them as a pattern card" —
adopted as proposed.)

---

## C. Capture integrity — the de-LLM guardrails

**C1. Questions are never captured (12, the fix half).** The ER headline slot
swallowed `"…" - what do you think?` whole. Michael's ruling: **no
punctuation heuristics — a semantic check** (people drop the mark; his own
notes do). Implementation: the per-slot small-tier calls that already exist
(the name extractor, the story classifier, the headline verb check) each gain
one boolean — *is this message addressed to the interviewer rather than an
answer* — same single call, no extra latency. When true, nothing is stored;
one small-tier line answers them and the baked question is re-asked. The one
place a model belongs: talking, not recording.

**C2. Stories are spatially insulated (12, the second failure — Michael's
design).** "The previous memory headline should be …" became story 2 partly
because story 1 was still on screen to reference. Fix by architecture:
**each story opens a fresh chat** — on completion the story's exchange slides
away with its dot, and the next baked question lands on a clean page, so
nothing on screen invites cross-story references. A **← Previous story**
control (and tapping a docked story dot) switches the visible segment;
editing a past story is the pencil on its card (C3), never a chat message.
The classifier's `correction` class stays in the back pocket only if testing
still shows residue.

**C3. The pencil (12, Michael's proposal — adopted).** Every capture block and
review card gets a pencil in the header; tap → slot values become editable in
place, save → `slot_edit` to the engine, artifact updates, card re-renders,
verify line reads "edited by you". Direct manipulation beats conversational
repair: the user fixes text themselves and the model cannot misattribute. This
is the same contract the picker's "Edit wording" already established.

**C4. Media names that don't look like titles (8, the skip).** Confirmed in
the transcript: "Greek Mythology" → the small-tier name extractor (temp 0)
returned nothing → the engine fired the probe; the *identical* retry
succeeded, so this is provider nondeterminism, not a rule. Michael's ruling:
**broaden the extractor hint only** — any *named thing they return to* counts
(franchise, mythology, channel, sport, community); the short-answer fallback
and repeat-override ideas are dropped as too specific.

---

## D. The goal — extraction, amendment, and the candidates grammar

**D1. Restatement is currently a copy machine (3).** The `restate` step runs
on the small tier with a validation ("every phrase must appear verbatim") that
literal copying trivially satisfies — so the candidates were the user's three
raw turns, "That's it!" included. The book's answer to Michael's question
(*should we have an interpretation?*): yes — the counselor "articulates a
problem statement" and keeps an agreed restatement, while the client's own
request returns **verbatim** at portrait and closure (pp. 53, 135, 151). Our
shape is right; the composition is lazy. Michael's ruling: **fix the prompt
and the engine so any model extracts the goal and offers options** — no
reliance on a bigger tier. Task rewritten: a candidate must *name the want*
by combining the request and the success answer ("Find the job titles and
industries I need to check — and feel attached to the work again"), never an
acknowledgment, never a whole message copied. Engine: a mechanical
post-filter drops candidates that equal a single user turn, are under ~20
characters, or match the acknowledgment lexicon; one corrective retry when
fewer than two survive; fall back to `request_verbatim` alone rather than
show junk. `request_verbatim` stays immutable underneath, exactly as the
book wants.

**D2. Candidates nodes lose the chat-amend (5, 4-for-goal).** The observed
double-ask ("You want the draft to reflect… — yes — You'd like the draft to
show…") is the small tier (temp 0.4) ignoring its own no-repeat instruction, and the
confirmed change then **couldn't land**: the fenced-recompute branch requires
`structured_review`, so the goal fell through to a full reinduce — re-running
the same verbatim-constrained restate that produced the bad candidates — and
the swap reaches the artifact only on a subsequent authorize (Raymond's goal
artifact was never re-saved after 07:04). The client additionally keeps
`currentText` pinned to the old wording across pushes. Rather than patch
that chain, retire it: for candidates nodes (goal, identity) the picker + **Edit wording**
IS the amend; add a one-shot "re-draft with a note" ghost action (note = the
directive, fenced, no conversation — the reading's contract). If the user
dictates a goal, their dictation becomes the property directly, marked edited
by you. Client resets `currentText` whenever a new draft arrives.

**D3. Post-affirmation guard for the remaining amend chats (5a).** Entity/ER
nodes keep the talked-through amend. Michael's ruling: **soft, prompt-only**
— no engine-side refusal that could break the flow. The amend-chat system
prompt gains an explicit rule: once the change has been played back and the
user answers with agreement, the next action MUST be `revise`; confirming
again in different words is a failure.

---

## E. Induction semantics — what the book actually says

**E1. Differences are not deficits (23).** The book has **no gap reading
anywhere**: identification is selective and freely chosen ("adopt and adapt",
p. 91; take only some characteristics, p. 94) — the client's "different"
answers are self-definition, not shortfall. Forensics pinned the misread: the
deficit framing came from **perspective** (its task teaches only the
deficit-inversion lens — "admiring courage means fear was familiar" — and
nothing says a difference can be an advantage), and it **recurred**: the
amend fixed perspective's text at 11:12, but character_sketch (11:18,
consuming raw role_models, with its own "name how the anchor trait works
against you" instruction) re-cast the same difference lines as what the user
is "still searching for". The correction lived in one artifact's prose and no
other prompt knew. Michael's ruling (decided): **tell every model that
uses this artifact that the difference is not always the flaw** — the
consumers of role_models (perspective + character_sketch) get the rule: a
stated difference is a *chosen divergence* unless the user's own words mark a
lack ("haven't found … yet" is aspirational by its wording — theirs, not
ours); the sketch's shadow-side move (book-legit) may read the *admired
trait* honestly, never convert a difference into a lack. The interview
question keeps its protocol wording (p. 60); no clarifier question is added.

**E2. The arc clause writes itself (15).** "Problem, intensification,
resolution" is real Savickas — but it is **Story Sequence Analysis across the
three recollections** (ER1 the problem, ER2 its exacerbation, ER3 the
resolution, occasionally reversed — pp. 85–86), and the template lives in
**two** prompts: `early_recollections`' salience step ("note in one sentence
whether the three stories read as problem, then intensification, then
resolution — or another order") and perspective's parenthetical. The model
echoes the offered order: across all 36 artifacts on disk, **18 carry the
byte-identical sentence**, and three *different real users* with different
stories all got the template back, while genuinely divergent readings cluster
where three stories didn't exist and the template couldn't apply. Fix: both
prompts stop naming the canonical order; the field must describe the actual
movement across the three *headlines*, quote the words that show each beat,
and say plainly when the order differs — or say the stories don't move.

**E3. Leitmotifs (17) — decided: leave them.** They are headlines by
construction (the prompt orders verbatim selection), Michael's ruling is to
keep them exactly as they are. No change.

**E4. Perspective and "solves" are two poles, not duplicates (19).** Book:
the ER-derived problem/vantage OPENS the portrait (Topic 1, pp. 78, 131) and
the self-as-solution move CLOSES it (role models as solutions, pp. 89,
100–101; Topic 6's preoccupation-to-occupation, p. 134). Keep both fields;
tighten the perspective task to the problem/vantage only (no resolution
sentences), and let the sketch's `solves` line carry the answer-move with copy
that names it as such ("the self you built answers it: …").

**E5. The portrait leads with a summary (26 — Michael's ruling).** The
constituent pieces were already authorized node by node, so the portrait does
not re-read them card by card. Instead: a new `summarize` induce step
composes **the portrait in miniature** — four to six second-person sentences
tracing the arc (the question you came with → the problem you keep facing →
the self you built → where it thrives → the script → the advice → the future
move), quoting the strongest verbatim phrases (headlines, motto). The lectern
presents the summary as the one card; **"Unfold the whole portrait"** expands
the full text inline (movement headings, pull-quotes, per-movement
pencil/fenced amends — the book's revise-after-the-whole, pp. 137–138); one
sign. A movement amend re-derives the summary so the miniature never lies
about the text beneath it. The movement cascade retires for the portrait
only; other derived nodes keep their reading cards. Kills the rubber-stamping
cascade the logs showed (0.3–7.6 min including generation).

**E6. No "who do you associate with" on media (8b).** The book is explicit
about what the media question is for — manifest interests and preferred
settings ("crime-scene residue" of interests, p. 63; shows = environments the
client likes to inhabit, pp. 63–64) — and assigns character-identification to
role models (Q1) and the favorite story (Q3, Scarlett O'Hara p. 67). Adding
association to media would smuggle Q1's function into Q2. Our enrich question
("what draws you back") is already the book's probe. Recommendation: don't
add it; if a show's character matters to the user, it surfaces in role models
— the book even shows characters from shows arriving there (Lassie, p. 61).

---

## F. Pipeline and trust

**F1. Prefetch the next induction (21).** On authorize of a derived node, the
server immediately runs the next induction whose `consumes` are all satisfied
and stores the draft; entering the node presents the reading instantly. The
existing `invalidates` fences already cover staleness (an upstream amend
deletes dependents' drafts). Portrait prefetches once its last input lands.

**F2. Determinism (24).** Answered by forensics: `preferred_settings`
consumes **only media + goal** (role_models isn't an input, and the gap fix
was on perspective anyway), both upstreams were byte-unchanged between the
runs — so changed inputs are ruled out. The step declares no `temperature`
and the adapter sends none when unset → **provider-default sampling**; the
golden runs corroborate (the identical scripted interview yields `A,E` in
most runs, bare `A` in others — the dominant code is stable, the second code
flips). Fix, per Michael's ruling: **self-consistency voting** — the RIASEC
step fires several calls at different temperatures and the most frequent code
wins (ties go to the coldest call; the winning call's prose comes along
whole). Around it: engine default `temperature: 0.2` for induce steps that
don't declare one (env override stays). And the deeper gap: **no LLM call is
logged anywhere today**, and reset hard-deletes with no backup — the EC
output is simply gone. Add a minimal, gitignored induce log (jsonl: node,
upstream content hashes, model, temperature, output hash, timestamp) so the
next flip is a diff, not a debate.

**F3. Empty advice (25) → tech debt.** Forensics: `runInduce` has no retry
and no catch — an empty completion throws, one error frame reaches the
client, nothing persists. Michael's ruling: parked in the tech-debt list
below, not this round.

**F4. Live-test debts carried forward.** Constellation amend round-trip,
ER/story/motto constellation layouts, dot-tap reopen, goal picker E2E after
D2 — all get a scripted pass in the sandbox once A–D land.

---

## Implemented & live-verified (2026-08-30, same day)

Everything above landed in one batch (122/122 tests, tsc clean). Live-proven
in the sandbox with real models: the full ER arc (clipping-faced capture
block with pencil → dot named by truncated headline → "→ … — circling."
whisper → per-story chat sweep with the ‹story›/Now› nav → constellation
review with all three headlines cited in the sequence reading (E2's attractor
dead) → continuous per-dot seal (angles never stop) → woven); the pencil
round-trip on a live block (slot_edit → engine → re-inked); the woven
role_models record as a constellation with the record foot; the goal re-run
(composed candidates, re-draft-with-a-note round-trip landing the dictated
wording with no conversation); the solo Motto object (zero model steps —
`"steps":[]` in the induce log); the perspective prefetch (draft composed 5s
after motto authorized, node opened in ~6s instead of a compose wait) with
Part 1 of 7 chunking, frozen sway, and the resurrected ← Previous (in-place
swap; the after-dock walk returns to the next un-docked part).

Watch next round: the portrait miniature (needs a full journey), the
rev-card pencil (UI present, engine path unit-tested), the question-gate on
a live meta-question, and the N=2 full-ring look (both cards land on the
ring's right side — evenly spaced as specced, but worth an eye). The goal
restate prompt gained the "a problem is what to change, never the wish" rule
after the first live run glued "feel detached" into a goal. The reading
preview card was seen live in the follow-up round below.

### Same-day follow-up (Michael's two catches)

1. **Constant angular rate.** The rule, now law in the code: a dot's period
   never changes while the orbit merely shrinks or reorients — only thinking
   (the boost), and leaving/entering the orbit, may touch speed. Three
   violations fixed: the read infall multiplied the rate by (1−rK) — dots
   FROZE the instant the infall began, then lurched; the rev collapse jumped
   from the 14s period to a 9s one at its first frame; and `orbMul` becalmed
   everything to 0.55 during any collapse. All three now run the base rate
   at the seam, with the infall's own spiral as the only (continuous)
   accelerant.
2. **The state machine.** The prefetch wrote `{node}.draft.json` — the
   practitioner's draft path, which the journey reads as *in_progress* — so
   a background compose woke its node out of order ("Your kind of place"
   right after "What you're into"). Prefetches now live at
   `{node}.prefetch.json`; reset clears them; a boot migration moves any
   stray file home (unmistakable by its `upstream_hash`), so existing
   profiles heal on the next server start. Verified live: the stray
   sandbox file migrated at boot, perspective read *available*, `next`
   returned to favorite_story — and the prefetched draft still presented
   instantly through the full reading (with the rotating preview at the
   lectern) to a clean sign.

---

## Forensics appendix (logs & artifacts, 2026-08-30)

- **Nothing is logged.** LLM calls keep only in-memory usage; the sole server
  logging is a console line on session failure. Node reset hard-deletes
  (`{node}.json`, session, draft, transcript) with no backup; atomic writes
  destroy prior bytes. `artifacts/` was never git-tracked. → F2's induce log.
- **The real run** is `artifacts/profiles/raymond/` — 14 nodes authorized
  07:04–11:43 UTC today. The sandbox persona is separate (RIASEC R,I).
- **RIASEC flip:** inputs unchanged, role_models not an input; verdict =
  default-temperature sampling on the small tier. Golden runs show the same
  second-code instability on identical scripted input.
- **Gap misread:** the sentence is the verbatim `differences` slot answer;
  the deficit framing was authored by *perspective* (prompt teaches only
  deficit-inversion), amended by the user at 11:12 — and re-derived by
  *character_sketch* at 11:18 from raw role_models. Corrections to an
  interpretation currently don't propagate; E1 fixes both prompts.
- **EM amend-as-story:** the run was reset — no artifact survives — but the
  mechanism is unambiguous in code: the story classifier has no
  meta/correction class, and the headline slot stores the whole message
  (raymond's surviving headline is a full two-sentence message). → C1–C3.
- **Media skip:** confirmed in raymond's transcript — the temp-0 name
  extractor returned empty once and succeeded on the identical retry
  (mercury-2 nondeterminism or a transient). → C4.
- **Goal amend:** the double-ask exchange didn't survive reset. Code gives
  two no-swap routes — the verbatim-constrained restate returning
  near-identical candidates, or confirm-without-reauthorize (raymond's goal
  artifact was never re-saved after 07:04). Both routes die with D2.
- **Amend chat** runs small-tier at temp 0.4; the no-repeat instruction has
  been in the prompt since July — the guard must be mechanical (D3).
- **Leitmotifs:** every profile's leitmotifs are the ER headlines verbatim
  (one profile: near-verbatim paraphrases, which are x-verbatim violations).
  The prompt orders selection, not analysis. → E3.
- **Arc clause:** 18 of 36 artifacts carry the byte-identical template
  sentence; three different real users got the prompt's example order echoed
  back. → E2.
- Minor residue: one sandbox artifact still shows the salience array-spread
  deviation (numeric keys) — the engine repair covers single-array schemas
  only; the client reads it tolerantly either way.

---

## Execution order

1. **A (mechanics)** — nine small fixes, one pass, immediately testable.
2. **C + D (capture & goal integrity)** — what testers hit every session;
   D1's restatement quality gates every induction downstream.
3. **E prompt fixes (E1–E4, E6)** — text-only, high leverage; golden slices
   re-run after.
4. **B (unification)** — the ER-to-orbit rework, the purge, motto-as-object,
   ring layouts, authorize previews. Biggest client surface, one coherent
   batch.
5. **E5 (portrait summary)** — the second design rework, after B so it
   reuses the record-view and preview machinery.
6. **F (prefetch, voting, log)** — last, so we never prefetch yesterday's
   semantics.

All ⚑ decisions resolved by Michael 2026-08-30: goal object at synthesis;
differences fixed in consumer prompts only (no clarifier question, protocol
wording untouched); leitmotifs left as-is; ring distribution and the rotating
preview card as proposed; amend rollback = chat state; A6 = paragraph split;
C1 = semantic check, C2 = per-story chats, C4 = hint only; D1 = any-model
prompt+engine; D3 = prompt-only; E5 = summary-first portrait; F2 = consistency
voting; F3 = tech debt.

---

## Tech debt (parked, not this round)

- **Induce retry/whisper (F3):** `runInduce` still throws on an empty or
  unparseable completion with nothing persisted — add one automatic retry +
  a user-visible retry whisper.
- **Salience array-spread repair** covers single-array schemas only; one
  sandbox artifact still carries numeric keys (client reads it tolerantly).
- **Reset keeps no backup** — a `.prev.json` beside the deletion would have
  answered the RIASEC question in one diff.
