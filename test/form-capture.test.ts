/**
 * Atomic capture (CC_FORM_CAPTURE): the role_models elicit runs as cards, not
 * a judged conversation. The user's words land in fields, the fields land in
 * the transcript verbatim, doneness is counting — and the judge is NEVER
 * consulted: a stageTurn-shaped model call in form mode fails the test.
 */
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { runElicit, type SessionIO, type FormPayload, type FormResult } from "../src/engine.ts";
import { PLAYBOOKS } from "../src/playbooks-data.ts";
import type { ExchangeEntry } from "../src/types.ts";
import type { LlmAdapter } from "../src/llm.ts";

const pb = PLAYBOOKS.role_models;

interface Pull { names: string[]; parents: string[]; no_more: boolean }

/** Shape-routing fake: extraction by schema, comment by absence of schema.
 * The checker/stageTurn shape is forbidden here — form mode has no judge. */
function fakeLlm(pulls: Pull[]): LlmAdapter {
  return {
    describe: () => "fake",
    complete: async (opts: { jsonSchema?: { properties?: Record<string, unknown> } }) => {
      const props = opts.jsonSchema?.properties ?? {};
      if ("results" in props) throw new Error("the judge was consulted in form mode");
      if ("names" in props) {
        const next = pulls.shift();
        if (!next) throw new Error("extraction called with an empty script");
        return JSON.stringify(next);
      }
      if ("mirror" in props) {
        return JSON.stringify({ mirror: "Warm words about what you wrote.", question: "Which part of it do you go to first?" });
      }
      return "Warm words about what you wrote.";
    },
  } as unknown as LlmAdapter;
}

interface FakeIO extends SessionIO {
  said: string[];
  formPayloads: FormPayload[];
}

function fakeIo(asks: string[], forms: FormResult[]): FakeIO {
  const io: FakeIO = {
    said: [],
    formPayloads: [],
    say: (t) => io.said.push(t),
    sayAnchor: (t) => io.said.push(t),
    note: () => {},
    ask: async () => {
      const a = asks.shift();
      if (a === undefined) throw new Error("ask called with an empty script");
      return a;
    },
    form: async (payload) => {
      io.formPayloads.push(payload);
      const f = forms.shift();
      if (!f) throw new Error("form called with an empty script");
      return f;
    },
  };
  return io;
}

const fill = (admire: string, same: string, different: string): FormResult =>
  ({ action: "submit", fields: { admire, same, different } });
const sharedAnswer = (v: string): FormResult => ({ action: "submit", fields: { shared_by_all: v } });

beforeEach(() => { process.env.CC_FORM_CAPTURE = "1"; });
afterEach(() => { delete process.env.CC_FORM_CAPTURE; });

test("three mentions become three cards, verbatim in the transcript, no judge", async () => {
  const io = fakeIo(
    ["I admired Lincoln.", "Also Edison.", "And Walt Disney."],
    [
      fill("He never gave up", "I keep going too", "He spoke up, I do not yet"),
      fill("Imaginative and practical", "I love building things", "He told people what to do"),
      fill("Built imaginative worlds", "I want to build worlds too", "He had a whole studio"),
      sharedAnswer("They all made themselves heard"),
    ],
  );
  const llm = fakeLlm([
    { names: ["Lincoln"], parents: [], no_more: false },
    { names: ["Edison"], parents: [], no_more: false },
    { names: ["Walt Disney"], parents: [], no_more: false },
  ]);
  const out = await runElicit(pb, llm, io);
  assert.equal(out.skipped, false);
  assert.equal(out.aborted, false);
  assert.ok(io.said[0].includes("one at a time"),
    "the anchor itself carries the one-at-a-time framing");
  const text = out.exchange.map((e) => e.text).join("\n");
  for (const marker of ["[Model 1/3] Lincoln", "[Model 2/3] Edison", "[Model 3/3] Walt Disney"]) {
    assert.ok(text.includes(marker), `transcript carries ${marker}`);
  }
  assert.ok(text.includes("He never gave up"), "field values are in the transcript verbatim");
  assert.ok(text.includes("They all made themselves heard"), "shared line recorded");
  const comments = io.said.filter((s) => s.includes("Warm words"));
  assert.equal(comments.length, 3, "one mirror line per card");
  // Cards asked for exactly the playbook's fields, in order.
  assert.deepEqual(io.formPayloads[0].fields.map((f) => f.id), ["admire", "same", "different"]);
});

test("one message naming all three yields three cards and no extra asks", async () => {
  const io = fakeIo(
    ["Lincoln, Edison and Disney."],
    [fill("a", "b", "c"), fill("a", "b", "c"), fill("a", "b", "c"), sharedAnswer("")],
  );
  const llm = fakeLlm([{ names: ["Lincoln", "Edison", "Disney"], parents: [], no_more: false }]);
  const out = await runElicit(pb, llm, io);
  assert.equal(out.exchange.filter((e) => /^\[/.test(e.text)).length, 3);
});

test("a parent becomes a guide line, never a card", async () => {
  const io = fakeIo(
    ["My mother.", "Then Lincoln.", "really, no one else"],
    [fill("a", "b", "c"), sharedAnswer("")],
  );
  const llm = fakeLlm([
    { names: [], parents: ["your mother"], no_more: false },
    { names: ["Lincoln"], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(pb, llm, io);
  const text = out.exchange.map((e) => e.text).join("\n");
  assert.ok(/guide/.test(text), "the parent is honored as a guide in the transcript");
  assert.equal(out.exchange.filter((e) => /^\[/.test(e.text)).length, 1, "only Lincoln got a card");
  assert.equal(out.skipped, false);
});

test("'no one else' gets one nudge, then closes to the shared question", async () => {
  const io = fakeIo(
    ["Lincoln.", "no one else really", "really no one"],
    [fill("a", "b", "c"), sharedAnswer("just him")],
  );
  const llm = fakeLlm([
    { names: ["Lincoln"], parents: [], no_more: false },
    { names: [], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(pb, llm, io);
  assert.equal(out.skipped, false);
  assert.ok(out.exchange.some((e) => e.text.includes("works best with three")), "the single nudge appeared");
  assert.ok(out.exchange.some((e) => e.text === "just him"));
  assert.ok(io.formPayloads.every((p) => (p.fields ?? []).length > 0),
    "no chip-only payloads — a submitted card moves straight on");
});

test("/skip with nothing shared closes the step as skipped", async () => {
  const io = fakeIo(["/skip"], []);
  const out = await runElicit(pb, fakeLlm([]), io);
  assert.equal(out.skipped, true);
  assert.equal(io.formPayloads.length, 0);
});

test("flag off = the classic interview, cards never shown", async () => {
  delete process.env.CC_FORM_CAPTURE;
  let sawChecker = false;
  const llm = {
    describe: () => "fake",
    complete: async (opts: { jsonSchema?: { properties?: Record<string, unknown> } }) => {
      if (opts.jsonSchema && "results" in (opts.jsonSchema.properties ?? {})) {
        sawChecker = true;
        return JSON.stringify({ results: [], skip_requested: false, skip_quote: "", say: "" });
      }
      return "And who else?";
    },
  } as unknown as LlmAdapter;
  const io = fakeIo(["Lincoln", "/quit"], []);
  const out = await runElicit(pb, llm, io);
  assert.equal(io.formPayloads.length, 0, "no cards without the flag");
  assert.ok(io.said[0].includes("one at a time"),
    "one anchor wording on every path — the classic hears it too");
  assert.ok(sawChecker, "the judge runs on the classic path");
  assert.equal(out.aborted, true);
});

test("resume with a pending card re-issues it without a duplicate marker", async () => {
  const exchange: ExchangeEntry[] = [
    { speaker: "interviewer", text: "opener" },
    { speaker: "user", text: "Lincoln" },
    { speaker: "interviewer", text: "[Model 1/3] Lincoln — a · b · c" },
  ];
  const io = fakeIo(
    ["no one else", "really"],
    [fill("x", "y", "z"), sharedAnswer("")],
  );
  const llm = fakeLlm([
    { names: [], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(pb, llm, io, { exchange, stageIndex: 0 });
  assert.equal(out.exchange.filter((e) => e.text.startsWith("[Model 1/3]")).length, 1, "marker not duplicated");
  assert.ok(out.exchange.some((e) => e.text.includes("x")), "the pending card was filled");
});

test("an unparseable extraction probes instead of crashing", async () => {
  const io = fakeIo(
    ["someone from my childhood", "Lincoln", "that's all", "truly no one"],
    [fill("a", "b", "c"), sharedAnswer("")],
  );
  const raws = [
    "not json at all",
    JSON.stringify({ names: ["Lincoln"], parents: [], no_more: false }),
    JSON.stringify({ names: [], parents: [], no_more: true }),
    JSON.stringify({ names: [], parents: [], no_more: true }),
  ];
  const llm = {
    describe: () => "fake",
    complete: async (opts: { jsonSchema?: { properties?: Record<string, unknown> } }) => {
      if (opts.jsonSchema && "names" in (opts.jsonSchema.properties ?? {})) return raws.shift() ?? "{}";
      return "Warm words.";
    },
  } as unknown as LlmAdapter;
  const out = await runElicit(pb, llm, io);
  const text = out.exchange.map((e) => e.text).join("\n");
  assert.ok(/need to be famous|не обязательно/.test(text), "the baked probe line appeared");
  assert.equal(out.skipped, false);
});


// ── replay collapse: cards come back as cards ─────────────────────────────

import { collapseFormCaptures } from "../public/draft-view.js";

test("replay folds marker + pairs into one card and keeps conversation", () => {
  const entries = [
    { speaker: "interviewer", text: "opener" },
    { speaker: "user", text: "Jesus Christ I think" },
    { speaker: "interviewer", text: "[Model 1/3] Jesus Christ — What did you admire · How similar · How different" },
    { speaker: "interviewer", text: "Jesus Christ — What did you admire about them?" },
    { speaker: "user", text: "Kind, protected everyone" },
    { speaker: "interviewer", text: "Jesus Christ — How are you similar to them?" },
    { speaker: "user", text: "Attentive to people as well" },
    { speaker: "interviewer", text: "Kindness and protection — those came through clearly." },
  ] as { speaker: "interviewer" | "user"; text: string }[];
  const out = collapseFormCaptures(entries) as ({ card?: { title: string; heading: string; fields: { label: string; value: string }[] } } & { text?: string })[];
  assert.equal(out.length, 4, "opener, mention, card, mirror");
  const card = out[2].card!;
  assert.equal(card.title, "Jesus Christ");
  assert.equal(card.heading, "Model 1/3");
  assert.deepEqual(card.fields.map((f) => f.value), ["Kind, protected everyone", "Attentive to people as well"]);
  assert.ok(out[3].text!.includes("came through clearly"), "the mirror stays conversation");
});

test("replay folds a later (updated) pair into its card", () => {
  const entries = [
    { speaker: "interviewer", text: "[Model 1/3] Zorro — labels" },
    { speaker: "interviewer", text: "Zorro — What did you admire?" },
    { speaker: "user", text: "first pass" },
    { speaker: "interviewer", text: "warm mirror line" },
    { speaker: "interviewer", text: "(updated) Zorro — What did you admire?" },
    { speaker: "user", text: "first pass, and his speeches" },
  ] as { speaker: "interviewer" | "user"; text: string }[];
  const out = collapseFormCaptures(entries) as { card?: { fields: { label: string; value: string }[] } }[];
  assert.equal(out.length, 2, "card + mirror only — the update merged in");
  assert.equal(out[0].card!.fields[0].value, "first pass, and his speeches");
});

test("replay drops a marker that never got its pairs", () => {
  const entries = [
    { speaker: "interviewer", text: "[Model 1/3] Zorro — labels" },
  ] as { speaker: "interviewer" | "user"; text: string }[];
  assert.equal(collapseFormCaptures(entries).length, 0);
});

test("resume on an already-asked 'who else' waits instead of asking twice", async () => {
  const prompt = "Who else did you admire back then?";
  const exchange: ExchangeEntry[] = [
    { speaker: "interviewer", text: "opener" },
    { speaker: "user", text: "Lincoln" },
    { speaker: "interviewer", text: "[Model 1/3] Lincoln — a · b · c" },
    { speaker: "interviewer", text: "Lincoln — What did you admire about them?" },
    { speaker: "user", text: "He never gave up" },
    { speaker: "interviewer", text: "warm mirror" },
    { speaker: "interviewer", text: prompt },
  ];
  const io = fakeIo(["no one else", "really no one"], [sharedAnswer("")]);
  const llm = fakeLlm([
    { names: [], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(pb, llm, io, { exchange, stageIndex: 0 });
  assert.equal(out.exchange.filter((e) => e.text === prompt).length, 1, "the question is not repeated");
  assert.equal(out.skipped, false);
});

// ── favorite_media: same pattern, its own copy and min ────────────────────

const mediaPb = PLAYBOOKS.favorite_media;
const fillMedia = (attractions: string): FormResult => ({ action: "submit", fields: { attractions } });

test("media: two favorites and 'that's all' close without a nudge (min=2)", async () => {
  const io = fakeIo(
    ["Star Trek mostly.", "The exploration bits.", "And Nat Geo. That's all really.", "The photo essays."],
    [fillMedia("New worlds every week"), fillMedia("Real places, real photos")],
  );
  const llm = fakeLlm([
    { names: ["Star Trek"], parents: [], no_more: false },
    { names: ["Nat Geo"], parents: [], no_more: true },
  ]);
  const out = await runElicit(mediaPb, llm, io);
  assert.equal(out.skipped, false);
  const text = out.exchange.map((e) => e.text).join("\n");
  assert.ok(!/enough|works best/.test(text), "no nudge at min");
  assert.equal(out.exchange.filter((e) => /^\[/.test(e.text)).length, 2, "two cards");
  assert.ok(text.includes("[Favorite 1/3] Star Trek"), "media entity label on the marker");
  // No shared question declared — the step ends after the last card.
  assert.ok(!io.formPayloads.some((p) => p.fields.some((f) => f.id === "shared_by_all")));
});

test("media: stopping at one gets the playbook's own nudge, then closes", async () => {
  const io = fakeIo(
    ["Only Star Trek.", "the crew figuring things out", "really nothing else"],
    [fillMedia("New worlds")],
  );
  const llm = fakeLlm([
    { names: ["Star Trek"], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(mediaPb, llm, io);
  assert.ok(out.exchange.some((e) => e.text.includes("Two favorites are enough")),
    "the yaml's fewer_prompt speaks, not the engine fallback");
  assert.equal(out.skipped, false);
});

test("media: the extraction call carries the playbook's subject hint", async () => {
  let system = "";
  const llm = {
    describe: () => "fake",
    complete: async (opts: { system: string; jsonSchema?: { properties?: Record<string, unknown> } }) => {
      if (opts.jsonSchema && "names" in (opts.jsonSchema.properties ?? {})) {
        system = opts.system;
        return JSON.stringify({ names: ["Star Trek"], parents: [], no_more: false });
      }
      return "Warm words.";
    },
  } as unknown as LlmAdapter;
  const out = await runElicit(mediaPb, llm, fakeIo(["Star Trek.", "the crew", "/skip"], [fillMedia("worlds")]));
  assert.ok(system.includes("regular favorites the user keeps returning to"), "hint in the extraction system");
  assert.ok(!out.aborted);
});

test("media: the enrich question and its answer land adjacent in the record", async () => {
  const io = fakeIo(
    ["Star Trek mostly.", "The exploration bits.", "And Nat Geo, that's all.", "The photo essays."],
    [fillMedia("New worlds every week"), fillMedia("Real places")],
  );
  const llm = fakeLlm([
    { names: ["Star Trek"], parents: [], no_more: false },
    { names: ["Nat Geo"], parents: [], no_more: true },
  ]);
  const out = await runElicit(mediaPb, llm, io);
  const qi = out.exchange.findIndex((e) => e.text === "Which part of it do you go to first?");
  assert.ok(qi > 0, "the enrich question is in the record");
  assert.equal(out.exchange[qi + 1]?.speaker, "user");
  assert.equal(out.exchange[qi + 1]?.text, "The exploration bits.");
  assert.ok(io.said.includes("Which part of it do you go to first?"), "the question was actually asked");
});

test("media: /skip at the enrich question skips the question, not the step", async () => {
  const io = fakeIo(
    ["Star Trek.", "/skip", "nothing else", "truly nothing"],
    [fillMedia("worlds")],
  );
  const llm = fakeLlm([
    { names: ["Star Trek"], parents: [], no_more: false },
    { names: [], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(mediaPb, llm, io);
  assert.ok(!out.exchange.some((e) => e.text === "Which part of it do you go to first?"),
    "a declined question stays out of the record");
  assert.equal(out.skipped, false, "the step itself completed");
});

test("role_models keeps the plain mirror — no enrich question, no extra ask", async () => {
  const io = fakeIo(
    ["Lincoln.", "no one else", "really no one"],
    [fill("a", "b", "c"), sharedAnswer("")],
  );
  const llm = fakeLlm([
    { names: ["Lincoln"], parents: [], no_more: false },
    { names: [], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(pb, llm, io);
  assert.ok(!out.exchange.some((e) => e.text.includes("go to first")), "no enrich for a spec without one");
  assert.equal(out.aborted, false);
});

// ── slots mode: ER — three baked questions, the card fills itself ─────────

const erPb = PLAYBOOKS.early_recollections;
import type { CardState } from "../src/engine.ts";

interface SlotScript { story?: { stores: boolean; no_more: boolean }; verb?: { has_verb: boolean; blank: boolean }; heads?: string[] }
function slotLlm(script: SlotScript[]): LlmAdapter {
  return {
    describe: () => "fake",
    complete: async (opts: { jsonSchema?: { properties?: Record<string, unknown> } }) => {
      const props = opts.jsonSchema?.properties ?? {};
      if ("results" in props) throw new Error("the judge was consulted in slots mode");
      const next = script.shift();
      if (!next) throw new Error("slot llm called with an empty script");
      if ("stores" in props) return JSON.stringify(next.story);
      if ("has_verb" in props) return JSON.stringify(next.verb);
      if ("headlines" in props) return JSON.stringify({ headlines: next.heads });
      throw new Error("unexpected call shape");
    },
  } as unknown as LlmAdapter;
}

function slotIo(asks: string[]) {
  const states: CardState[] = [];
  const io = {
    said: [] as string[],
    states,
    say: (t: string) => io.said.push(t),
    sayAnchor: (t: string) => io.said.push(t),
    note: () => {},
    ask: async () => {
      const a = asks.shift();
      if (a === undefined) throw new Error("ask called with an empty script");
      return a;
    },
    cardState: (s: CardState) => { states.push(s); },
  } as unknown as SessionIO & { said: string[]; states: CardState[] };
  return io;
}

test("slots: one story fills body, feeling, headline — the card freezes", async () => {
  const io = slotIo([
    "I hid under the stairs and everyone was looking for me.",
    "Scared and thrilled at once.",
    "Boy Vanishes on Purpose",
    "that's all I remember",
    "really nothing",
  ]);
  const llm = slotLlm([
    { story: { stores: true, no_more: false } },
    { verb: { has_verb: true, blank: false } },
    { story: { stores: false, no_more: true } },
    { story: { stores: false, no_more: true } },
  ]);
  const out = await runElicit(erPb, llm, io);
  assert.equal(out.skipped, false);
  const last = io.states[io.states.length - 1];
  assert.equal(last.complete, true);
  assert.equal(last.values.headline, "Boy Vanishes on Purpose");
  assert.equal(last.values.body, "I hid under the stairs and everyone was looking for me.");
  assert.equal(last.values.feeling, "Scared and thrilled at once.");
  assert.ok(io.said.some((s) => s.includes("fragment counts")), "the below-min nudge spoke once");
  assert.ok(out.exchange.some((e) => e.text === "Boy Vanishes on Purpose"), "answers live in the transcript");
});

test("slots: a verbless headline gets ONE advisory nudge, then their word stands", async () => {
  const io = slotIo([
    "A story about the gate.",
    "pride",
    "The Long Way Around",
    "The Long Way Around, I like it",
    "no more",
    "truly",
  ]);
  const llm = slotLlm([
    { story: { stores: true, no_more: false } },
    { verb: { has_verb: false, blank: false } },
    { verb: { has_verb: false, blank: false } }, // still verbless — stands anyway
    { story: { stores: false, no_more: true } },
    { story: { stores: false, no_more: true } },
  ]);
  const out = await runElicit(erPb, llm, io);
  const nudges = io.said.filter((s) => s.includes("energy from a verb") || s.includes("глагол"));
  assert.equal(nudges.length, 1, "one-shot, never a gate");
  const last = io.states[io.states.length - 1];
  assert.equal(last.values.headline, "The Long Way Around, I like it");
  assert.equal(out.skipped, false);
});

test("slots: a blank earns three verb-bearing suggestions in chat", async () => {
  const io = slotIo([
    "The smoke over the field story.",
    "worry",
    "I can't think of one",
    "Girl Spots the Smoke First",
    "no more",
    "really",
  ]);
  const llm = slotLlm([
    { story: { stores: true, no_more: false } },
    { verb: { has_verb: false, blank: true } },
    { heads: ["Girl Spots the Smoke First", "Mother Doubts the Warning", "Child Sees What Others Miss"] },
    { verb: { has_verb: true, blank: false } },
    { story: { stores: false, no_more: true } },
    { story: { stores: false, no_more: true } },
  ]);
  const out = await runElicit(erPb, llm, io);
  assert.ok(io.said.some((s) => s.startsWith("Maybe:") && s.includes("Mother Doubts")), "suggestions offered");
  const last = io.states[io.states.length - 1];
  assert.equal(last.values.headline, "Girl Spots the Smoke First");
  assert.ok(!out.aborted);
});

test("slots: flag off keeps ER classic; no cardState surface keeps it classic too", async () => {
  delete process.env.CC_FORM_CAPTURE;
  let sawChecker = false;
  const llm = {
    describe: () => "fake",
    complete: async (opts: { jsonSchema?: { properties?: Record<string, unknown> } }) => {
      if (opts.jsonSchema && "results" in (opts.jsonSchema.properties ?? {})) {
        sawChecker = true;
        return JSON.stringify({ results: [], skip_requested: false, skip_quote: "", say: "" });
      }
      return "Tell me more.";
    },
  } as unknown as LlmAdapter;
  const io = slotIo(["a memory", "/quit"]);
  const out = await runElicit(erPb, llm, io);
  assert.ok(sawChecker, "classic judge ran without the flag");
  assert.equal(io.states.length, 0);
  assert.equal(out.aborted, true);
});
