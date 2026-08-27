# Design handoff — Early Recollections as newspaper clippings

> **REV 2 — read this first.** The input model changed: there are **no form
> fields**. The client answers three fixed questions **in the chat** (typed or
> dictated), one at a time — story, then feeling, then headline — and the
> clipping is a **live display artifact beside the conversation that fills
> itself in as they speak**: body copy appears after the story, the feeling
> line after the feeling, the headline lands last and completes it. Then
> "Noted." and the next story begins. So design the clipping in its
> **filling states** (empty frame → body set → +feeling → complete), not as
> an editable form. Headline suggestions and the verb nudge happen in the
> chat flow (suggestions as tappable lines that submit as the client's
> answer — still theirs to edit before sending). Two flow rules from live
> model benching: the **verb nudge is one-shot and advisory** — the client's
> headline stands if they keep it (the book: the client authorizes); and a
> "the others are vague" answer earns one **"even a fragment counts"** line
> before the step accepts fewer stories. Everything below about the
> clipping's visual language, typography, RU/EN, themes, and the frozen/
> record states still applies unchanged — only the input mechanics moved
> from fields to conversation.

For a Claude Design session. Goal: the visual design of the Early Recollections
(ER) atomic-capture flow in the braid desktop client — story cards, a headline
pass styled as **newspaper clippings**, and their frozen/replayed form. The
deliverable comes back as a self-contained HTML/CSS mock (details at the end);
the engine work is ours and is not part of this handoff.

## Why this exists

Testing shows ER is the most error-prone surface in the app. It carries more
judged gates than any node — three stories told, a feeling named per story, a
headline per told story, user-approved, a verb in each headline — over long
free storytelling that a model must segment and count. Each of those gates
becomes mechanical in the card flow the app already uses for role models and
favorite media (doneness = counting; the user's words go into fields verbatim;
the judge is never consulted).

The method itself blesses the form. Savickas (2nd ed., pp. 68–70): the
practitioner asks for three stories from ages 3–6, has the client describe
the **setting, action, and results** of each, may ask the client to **name the
feeling** at the moment of the action — and then, as a separate closing pass,
has the client give each story a headline, pretending it will run in
"tomorrow's newspaper." The verb rule is the book's: "A headline gets its
energy from a verb." If the client draws a blank, the practitioner offers a
few suggestions and shapes it together until the client authorizes one. The
newspaper is not our decoration — it is the instrument the method prescribes.
The design should take it seriously.

## The flow to design (two phases, then the frozen record)

**Phase 1 — three story cards, one at a time.**
Card header: "Story 1/3 · the earliest one" (then 2/3, 3/3 — plain "Story
N/3"). Two fields:

1. The story — a generous textarea. Guidance text (placeholder or label
   support line) built on setting → action → result: "What happened? Where
   were you, what did you do, how did it end?" This is the most personal
   question in the whole method — the card must feel unhurried and private,
   not like a form to complete.
2. The feeling — one small field: "What did you feel in that moment?"

Submit → one warm mirror line in chat (exists; not part of this design) →
next story card. The step is skippable and that affordance must stay quietly
visible (existing skip affordance pattern). Fewer than three stories is a
legitimate outcome.

**Phase 2 — the headline pass, one clipping per told story.**
After the last story, each story returns once more — now AS A NEWSPAPER
CLIPPING with an empty headline slot:

- The clipping shows the client's own story as the printed **body copy**
  (read-only here — it was already captured).
- The **headline slot** sits on top in newsprint display type, empty,
  inviting. Prompt copy in the spirit of: "Tomorrow's paper runs this story.
  Write its headline." (Final strings ours; design the slot, not the copy.)
- A quiet **"Suggest headlines"** affordance for the blank-page case — the
  book's practitioner offers a few and shapes together. Tapping shows 2–3
  model-suggested headlines (each with a verb); choosing one INSERTS it into
  the editable slot — the client still edits and submits, so authorship stays
  theirs. Design the suggestion presentation (small stack under the slot?
  typeset as alternative front pages?).
- The **verb nudge**: if the submitted headline has no verb, one gentle baked
  line appears once ("Give it a verb — what happens in it?") and the slot
  reopens. Design the nudge's placement/tone: editorial note, not error state.

Submitting the headline freezes the clipping: headline set in place above the
body — the client just made their own front page. That moment should feel
like something: the story they lived, headlined in their words.

**Frozen & replayed.** The frozen clipping is the card's permanent form — in
the live chat after submit, on reopen, and inside the "Authored · Woven In"
record. One design, three contexts, identical rendering (this identity is an
app invariant: live view ≡ replay ≡ record).

## Design questions we want explored

- The newsprint voice inside the braid's world: the app is a MONO field —
  pure grayscale, color only for authored meaning; cards are outline-only
  (no fills), radius 18px, on paper-warm light and near-black dark themes.
  How does "newspaper" live inside that? Column rules, hairlines, justified
  body, drop cap? A masthead-less clipping, not a pastiche front page.
- Type: the app carries Lora (serif, used for counselor voice and titles),
  Karla and Manrope (sans). Is Lora bold/tight enough for a headline cut, or
  does the mock argue for one more face (self-hosted, single weight)? Show
  both if in doubt.
- Where does the **feeling** live on the frozen clipping? Candidates: a
  kicker line in small caps above the headline; a byline-style dateline
  ("— fear, age six"); omitted from the clipping (it lives in the record
  only). Recommend one.
- The clipping in RU: Cyrillic headline typography (no small-caps cheating —
  Cyrillic needs real sizes), longer strings, «guillemets» culture. Mock at
  least one RU clipping.
- Density: three clippings will sit in one chat column (~560px wide) and in
  the woven record. Show the stacked state.

## Hard constraints (do not redesign these)

- The braid stage, thread, spheres, camera, composer — untouched. The cards
  live in the existing message column (`.br7-msgs`).
- Both themes via the existing token system (`--t4ink`, `--t4btnBd`, `--acc`,
  paper `#EFEAE0` light / `#0d0c08` dark); no new colors — mono discipline.
- Outline-only cards, 18px radius, no fills, no shadows heavier than the
  existing ones.
- EN and RU are equals — every state mocked must survive both.
- The anchor question wording is not a design surface.
- Accessibility: real text throughout, focus states on every input, and the
  story textarea must autosize (dictation-friendly — many clients speak).

## What comes back

Like previous handoffs: a folder with a self-contained HTML file per state
(or one file, all states stacked), inline CSS only, no external assets, class
names prefixed `br7-news-`, both themes wired to `[data-theme]`, desktop
column width. States wanted: empty story card · filled story card · headline
slot empty · suggestions open · verb nudge · frozen clipping (EN + RU) ·
three clippings stacked in the record.

## Context screenshots to look at first

Run the app (`npm run app`, flag already on) and open "Who you looked up to"
or "What you're into" for the current card language: eyebrow, title, labeled
fields, Done — then a submitted card transforming into the authorized
"Your words, kept exactly" presentation. The ER clipping should read as the
same family's most ceremonial member.
