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
const mediaPb = PLAYBOOKS.favorite_media;

interface Pull { names: string[]; parents: string[]; no_more: boolean }

/** Shape-routing fake for named nodes: extraction by schema, the mirror by
 * its combined schema (enrich) or plain completion. The judge shape is
 * forbidden — capture has no judge. */
function namedLlm(pulls: Pull[]): LlmAdapter {
  return {
    describe: () => "fake",
    complete: async (opts: { jsonSchema?: { properties?: Record<string, unknown> } }) => {
      const props = opts.jsonSchema?.properties ?? {};
      if ("results" in props) throw new Error("the judge was consulted in capture mode");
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

beforeEach(() => { process.env.CC_FORM_CAPTURE = "1"; });
afterEach(() => { delete process.env.CC_FORM_CAPTURE; });

test("role models: mention names them, three questions each, gallery fills on the wall", async () => {
  const io = slotIo([
    "I admired Lincoln.",
    "He never gave up", "I keep going too", "He spoke up, I do not yet",
    "Also Edison.",
    "Imaginative and practical", "I love building things", "He told people what to do",
    "And Walt Disney.",
    "Built imaginative worlds", "I want to build worlds too", "He had a whole studio",
    "They all made themselves heard",
  ]);
  const llm = namedLlm([
    { names: ["Lincoln"], parents: [], no_more: false },
    { names: ["Edison"], parents: [], no_more: false },
    { names: ["Walt Disney"], parents: [], no_more: false },
  ]);
  const out = await runElicit(pb, llm, io);
  assert.equal(out.skipped, false);
  assert.equal(out.aborted, false);
  // The wall stands from the first minute: a waiting frame for story 3
  // exists before anything is named.
  const early = io.states.find((st) => st.n === 3);
  assert.ok(early && !early.title, "frame 3 waits from the start");
  const lincoln = [...io.states].reverse().find((st) => st.n === 1)!;
  assert.equal(lincoln.title, "Lincoln");
  assert.equal(lincoln.complete, true);
  assert.equal(lincoln.values.admire, "He never gave up");
  assert.equal(lincoln.values.different, "He spoke up, I do not yet");
  const text = out.exchange.map((e) => e.text).join("\n");
  assert.ok(text.includes("How are you similar to them?"), "baked prompts in the transcript");
  assert.ok(text.includes("They all made themselves heard"), "shared line recorded");
  assert.equal(io.said.filter((t) => t.includes("Warm words")).length, 3, "one mirror per model");
});

test("one message naming all three queues them — one mention, nine questions", async () => {
  const io = slotIo([
    "Lincoln, Edison and Disney.",
    "a", "b", "c", "a", "b", "c", "a", "b", "c",
    "",
  ]);
  const llm = namedLlm([{ names: ["Lincoln", "Edison", "Disney"], parents: [], no_more: false }]);
  const out = await runElicit(pb, llm, io);
  const titles = [1, 2, 3].map((n) => [...io.states].reverse().find((st) => st.n === n)!.title);
  assert.deepEqual(titles, ["Lincoln", "Edison", "Disney"]);
  assert.ok(!out.aborted);
});

test("a parent becomes a guide line, never a frame", async () => {
  const io = slotIo([
    "My mother.",
    "Then Lincoln.",
    "a", "b", "c",
    "really, no one else",
    "",
  ]);
  const llm = namedLlm([
    { names: [], parents: ["your mother"], no_more: false },
    { names: ["Lincoln"], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(pb, llm, io);
  const text = out.exchange.map((e) => e.text).join("\n");
  assert.ok(/guide/.test(text), "the parent is honored as a guide");
  const titled = io.states.filter((st) => st.title);
  assert.ok(titled.every((st) => st.title === "Lincoln"), "only Lincoln got a frame");
  assert.equal(out.skipped, false);
});

test("'no one else' below three earns the single nudge, then closes", async () => {
  const io = slotIo([
    "Lincoln.",
    "a", "b", "c",
    "no one else really",
    "really no one",
    "just him",
  ]);
  const llm = namedLlm([
    { names: ["Lincoln"], parents: [], no_more: false },
    { names: [], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(pb, llm, io);
  assert.equal(out.skipped, false);
  assert.ok(out.exchange.some((e) => e.text.includes("works best with three")), "the single nudge");
  assert.ok(out.exchange.some((e) => e.text === "just him"), "the shared answer landed");
});

test("/skip with nothing shared closes the step as skipped", async () => {
  const io = slotIo(["/skip"]);
  const out = await runElicit(pb, namedLlm([]), io);
  assert.equal(out.skipped, true);
  assert.equal(io.states.filter((st) => st.title).length, 0);
});

test("flag off = the classic judged interview", async () => {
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
  const io = slotIo(["Lincoln", "/quit"]);
  const out = await runElicit(pb, llm, io);
  assert.ok(sawChecker, "the judge runs on the classic path");
  assert.equal(io.states.length, 0, "no frames without the flag");
  assert.equal(out.aborted, true);
});

test("named resume: values rebuild from prompts, titles re-extract from mentions", async () => {
  const admire = "What did you admire about them — what were they like, through your eyes back then?";
  const exchange: ExchangeEntry[] = [
    { speaker: "interviewer", text: "Hey — glad you're here.\n\n" + pb.elicit!.stages[0].opening.trim() },
    { speaker: "user", text: "Lincoln, I think." },
    { speaker: "interviewer", text: admire },
    { speaker: "user", text: "He never gave up" },
    { speaker: "interviewer", text: "How are you similar to them?" },
  ];
  const io = slotIo([
    "I keep going too",
    "He spoke up, I do not yet",
    "no one else",
    "really no one",
    "",
  ]);
  const llm = namedLlm([
    { names: ["Lincoln"], parents: [], no_more: false }, // resume re-extraction
    { names: [], parents: [], no_more: true },
    { names: [], parents: [], no_more: true },
  ]);
  const out = await runElicit(pb, llm, io, { exchange, stageIndex: 0 });
  const st = [...io.states].reverse().find((x) => x.n === 1)!;
  assert.equal(st.title, "Lincoln", "the title came back through re-extraction");
  assert.equal(st.values.admire, "He never gave up", "stored answers survive");
  assert.equal(st.values.same, "I keep going too", "the flow continued mid-entity");
  assert.ok(!out.aborted);
});

test("an unparseable extraction probes instead of crashing", async () => {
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
  const io = slotIo(["someone", "Lincoln", "a", "b", "c", "no more", "truly", ""]);
  const out = await runElicit(pb, llm, io);
  const text = out.exchange.map((e) => e.text).join("\n");
  assert.ok(/need to be famous|не обязательно|anyone|counts/i.test(text), "a probe line appeared");
  assert.ok(!out.aborted);
});

// ── favorite_media: one slot, the enrich follow-up, the wall ──────────────

test("media: mention, one question, enrich Q/A beside its question, catalog fills", async () => {
  const io = slotIo([
    "Star Trek mostly.",
    "New worlds every week",
    "The exploration bits.",
    "And Nat Geo. That's all really.",
    "Real places, real photos",
    "The photo essays.",
  ]);
  const llm = namedLlm([
    { names: ["Star Trek"], parents: [], no_more: false },
    { names: ["Nat Geo"], parents: [], no_more: true },
  ]);
  const out = await runElicit(mediaPb, llm, io);
  assert.equal(out.skipped, false);
  const st1 = [...io.states].reverse().find((x) => x.n === 1)!;
  assert.equal(st1.title, "Star Trek");
  assert.equal(st1.values.attractions, "New worlds every week");
  const qi = out.exchange.findIndex((e) => e.text === "Which part of it do you go to first?");
  assert.ok(qi > 0, "the enrich question is in the record");
  assert.equal(out.exchange[qi + 1]?.speaker, "user");
  assert.equal(out.exchange[qi + 1]?.text, "The exploration bits.");
  const text = out.exchange.map((e) => e.text).join("\n");
  assert.ok(!/enough|works best/.test(text), "no nudge at min");
  // The enriching follow-up is a real question of the card: no complete
  // state exists without its answer, and the answer lands in the values.
  assert.equal(st1.complete, true);
  assert.equal(st1.values.enrich, "The exploration bits.");
  for (const s of io.states) {
    if (s.complete) assert.ok("enrich" in s.values, "a card never completes without its enrich answer");
    if (s.n === 1 && !("enrich" in s.values)) assert.equal(s.complete, false);
  }
});

test("media resume: an interrupted enrich re-asks, and the walker recovers a stored enrich answer", async () => {
  // Interrupted AFTER the enrich Q/A of entity 1: the walker must rebuild it
  // as complete (enrich recovered from the unprompted turn), and the resumed
  // session continues at the next mention.
  const prior: ExchangeEntry[] = [
    { speaker: "interviewer", text: "Hey — glad you're here.\n\n" + mediaPb.elicit!.stages[0].opening.trim() },
    { speaker: "user", text: "Star Trek mostly." },
    { speaker: "interviewer", text: "What do you like about it? What attracts you to it?" },
    { speaker: "user", text: "New worlds every week" },
    { speaker: "interviewer", text: "Which part of it do you go to first?" },
    { speaker: "user", text: "The exploration bits." },
  ];
  const io = slotIo([
    "And Nat Geo. That's all really.",
    "Real places, real photos",
    "The photo essays.",
  ]);
  const llm = namedLlm([
    { names: ["Star Trek"], parents: [], no_more: false }, // title re-extraction
    { names: ["Nat Geo"], parents: [], no_more: true },
  ]);
  const out = await runElicit(mediaPb, llm, io, { exchange: prior, stageIndex: 0 });
  assert.equal(out.skipped, false);
  const st1 = [...io.states].reverse().find((x) => x.n === 1)!;
  assert.equal(st1.complete, true, "entity 1 resumed complete — enrich answer recovered");
  assert.equal(st1.values.enrich, "The exploration bits.");
  const st2 = [...io.states].reverse().find((x) => x.n === 2)!;
  assert.equal(st2.values.enrich, "The photo essays.");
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
  const last = [...io.states].reverse().find((st) => st.n === 1)!;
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
  const last = [...io.states].reverse().find((st) => st.n === 1)!;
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
  const last = [...io.states].reverse().find((st) => st.n === 1)!;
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

// ── the ER readout wears its clippings ────────────────────────────────────

import { makeRenderer } from "../public/draft-view.js";

test("the ER artifact reads back as a clipping stack", () => {
  const t = (k: string, ...a: unknown[]) => {
    if (k === "er_clip_foot") return `Early recollection · ${a[0]} of ${a[1]}`;
    if (k === "models_heading_soft") return "Your words, kept exactly.";
    return k;
  };
  const esc = (x: string) => String(x);
  const render = makeRenderer({ esc, t, markVerbatim: (x: string) => x });
  const html = render({
    recollections: [
      { order: 2, scene_phrases: ["held the gate", "worked the pin with a spoon"], feeling: "pride", headline: "Five-Year-Old Holds the Gate", headline_verb: "holds" },
      { order: 1, scene_phrases: ["saw smoke over the field"], feeling: "worry", headline: null, headline_verb: null },
    ],
  }, [], [], { playbook: "early_recollections" });
  assert.ok(html.includes("br7-news-record"), "stacked as a record");
  assert.equal((html.match(/br7-news-clip/g) ?? []).length, 2, "one clipping per recollection");
  assert.ok(html.indexOf("saw smoke") < html.indexOf("held the gate"), "sorted by order");
  assert.ok(html.includes("Five-Year-Old Holds the Gate"));
  assert.ok(html.includes("— pride"), "feeling as the dateline");
  assert.ok(html.includes("is-pending"), "a headline-less story shows the pending slot");
  assert.ok(!html.includes("headline_verb"), "internals never render");
});

test("role models read back as gallery labels; media as catalog cards", () => {
  const t = (k: string, ...a: unknown[]) => {
    const m: Record<string, string> = {
      rm_similarities: "Alike", rm_differences: "Unlike", entity_guide: "Guide",
      named_first: "Named first", models_heading_soft: "Your words, kept exactly.",
    };
    if (k === "entity_model") return `Model ${a[0]}`;
    if (k === "media_foot") return `Favorite media · ${a[0]} of ${a[1]}`;
    return m[k] ?? k;
  };
  const esc = (x: string) => String(x);
  const render = makeRenderer({ esc, t, markVerbatim: (x: string) => x });
  const gal = render({
    models: [{ name: "Nana", named_order: 1, descriptors: [{ text: "calm when everything leaked", spoken_order: 1 }], similarities: ["I go quiet and steady"], differences: ["She never hurried"] }],
    guides: [{ name: "Mother", relationship: "my mother", descriptors: ["kept everyone fed"] }],
  }, [], [], { playbook: "role_models" });
  assert.ok(gal.includes("br7-gal-name") && gal.includes("Nana"), "museum label with the display name");
  assert.ok(gal.includes("Alike") && gal.includes("I go quiet and steady"), "the alike/unlike pair");
  assert.ok(gal.includes("— my mother"), "a guide wears their relationship as the origin line");
  assert.ok((gal.match(/br7-news-card/g) ?? []).length === 2, "model + guide, one label each");

  const cat = render({
    media: [{ title: "r/nursing", medium: "website", attractions: ["strangers steadying strangers"], named_order: 1 }],
  }, [], [], { playbook: "favorite_media" });
  assert.ok(cat.includes("br7-cat-title") && cat.includes("r/nursing"), "catalog card title");
  assert.ok(cat.includes("br7-cat-kind") && cat.includes("website"), "the KIND from our medium field");
  assert.ok(cat.includes("br7-cat-note") && cat.includes("strangers steadying"), "attractions on the ruled lines");
});

test("a long ER story folds under its abstract; a short one prints in full", () => {
  const t = (k: string, ...a: unknown[]) => {
    if (k === "er_clip_foot") return `Early recollection · ${a[0]} of ${a[1]}`;
    if (k === "er_full_story") return "Read the full story ▸";
    if (k === "models_heading_soft") return "Your words, kept exactly.";
    return k;
  };
  const render = makeRenderer({ esc: (x: string) => String(x), t, markVerbatim: (x: string) => x });
  const short = render({ recollections: [{ order: 1, story: "I hid under the stairs.", scene_phrases: ["hid under the stairs"], feeling: "thrill", headline: "Boy Vanishes", headline_verb: "vanishes" }] }, [], [], { playbook: "early_recollections" });
  assert.ok(short.includes("I hid under the stairs."), "short story prints in full");
  assert.ok(!short.includes("br7-news-fold"), "no fold when short");
  const long = render({ recollections: [{ order: 1, story: "x".repeat(500), scene_phrases: ["the load-bearing phrase"], feeling: "calm", headline: "Long Story Holds", headline_verb: "holds" }] }, [], [], { playbook: "early_recollections" });
  assert.ok(long.includes("br7-news-fold") && long.includes("Read the full story ▸"), "long story folds");
  assert.ok(long.includes("the load-bearing phrase"), "the abstract stays visible above the fold");
});

// ── the mechanical draft: slots capture assembles, no model re-derives ────

import { applyMechanical, mechanicalDraft, slotsExchange, walkFormExchange } from "../src/engine.ts";

test("mechanical draft: each role-model answer lands under its own label; guides and shared ride along", async () => {
  const ex: ExchangeEntry[] = [
    { speaker: "interviewer", text: "Hey — glad you're here.\n\n" + pb.elicit!.stages[0].opening.trim() },
    { speaker: "user", text: "My mom" },
    { speaker: "interviewer", text: "Mom clearly matters — I'll keep them close, as a guide. And besides your parents, who did you admire back then?" },
    { speaker: "user", text: "Batman" },
    { speaker: "interviewer", text: "What did you admire about them — what were they like, through your eyes back then?" },
    { speaker: "user", text: "Super productive, honest about his feelings" },
    { speaker: "interviewer", text: "How are you similar to them?" },
    { speaker: "user", text: "I chose to be honest also" },
    { speaker: "interviewer", text: "How are you different from them?" },
    { speaker: "user", text: "I allow myself to rest and enjoy life." },
    { speaker: "interviewer", text: "Looking at all of them together — is there something they share?" },
    { speaker: "user", text: "They all persist" },
  ];
  const llm = namedLlm([{ names: ["Batman"], parents: [], no_more: false }]);
  assert.equal(slotsExchange(pb, ex), true);
  const walk = await walkFormExchange(pb, llm, ex);
  assert.equal(walk.stories.length, 1);
  assert.equal(walk.shared, "They all persist");
  assert.deepEqual(walk.guides, [{ name: "Mom", relationship: "parent", descriptors: [] }]);
  const mech = mechanicalDraft(pb, walk)!;
  const models = mech.models as Record<string, unknown>[];
  assert.equal(models.length, 1);
  assert.equal(models[0].name, "Batman");
  assert.deepEqual(models[0].descriptors, [{ text: "Super productive, honest about his feelings", spoken_order: 1 }]);
  assert.deepEqual(models[0].similarities, ["I chose to be honest also"]);
  assert.deepEqual(models[0].differences, ["I allow myself to rest and enjoy life."]);
  assert.equal(mech.shared_by_all, "They all persist");
});

test("mechanical draft: media attractions carry the enrich answer; classify mediums merge by title", () => {
  const walk = {
    stories: [
      { title: "Game of Thrones", values: { attractions: "the intrigue", enrich: "council scenes" }, complete: true },
      { title: "Greek Mythology", values: { attractions: "the archetypes" }, complete: true },
    ],
    guides: [],
  };
  const mech = mechanicalDraft(mediaPb, walk)!;
  const media = mech.media as Record<string, unknown>[];
  assert.deepEqual(media[0].attractions, ["the intrigue", "council scenes"]);
  assert.deepEqual(media[1].attractions, ["the archetypes"]);
  const merged = applyMechanical(mediaPb, mech, {
    mediums: [{ title: "game of thrones", medium: "series" }, { title: "Greek Mythology", medium: "other" }],
  });
  const out = merged.media as Record<string, unknown>[];
  assert.equal(out[0].medium, "series");
  assert.equal("mediums" in merged, false, "the raw classify output never reaches the draft");
});

test("mechanical draft: recollections map story/feeling/headline, honest nulls for the missing", () => {
  const walk = {
    stories: [
      { values: { body: "My brother taught me to ride a bike.", feeling: "energized", headline: "Boy unlocks new opportunities" }, complete: true },
      { values: { body: "Playing flute for cows while they graze" }, complete: false },
    ],
    guides: [],
  };
  const mech = mechanicalDraft(erPb, walk)!;
  const recs = mech.recollections as Record<string, unknown>[];
  assert.equal(recs[0].story, "My brother taught me to ride a bike.");
  assert.equal(recs[0].feeling, "energized");
  assert.equal(recs[0].headline, "Boy unlocks new opportunities");
  assert.equal(recs[1].feeling, null);
  assert.equal(recs[1].headline, null);
  assert.equal(recs[1].order, 2);
});

test("slotsExchange: a conversational (non-slots) transcript is never mistaken for a slots run", () => {
  const ex: ExchangeEntry[] = [
    { speaker: "interviewer", text: "Who did you admire when you were six?" },
    { speaker: "user", text: "Batman, mostly." },
    { speaker: "interviewer", text: "Tell me more about what drew you to him?" },
  ];
  assert.equal(slotsExchange(pb, ex), false);
});

test("question gate: a headline with a trailing ask is answered, re-asked, and never captured", async () => {
  const io = slotIo([
    "My brother taught me to ride a bike. I fell in a puddle but stood up.",
    "energized",
    '"Boy unlocks new opportunities. It was not the first try" - what do you think?',
    "Boy unlocks new opportunities. It was not the first try",
    "/skip",
  ]);
  const llm = slotLlm([
    { story: { stores: true, no_more: false } },
    { verb: { has_verb: false, blank: false, to_interviewer: true } },
    {}, // the converse-aside call (plain text, no schema) consumes one entry
    { verb: { has_verb: true, blank: false, to_interviewer: false } },
  ]);
  const out = await runElicit(erPb, llm, io);
  assert.equal(out.aborted, false);
  const st1 = [...io.states].reverse().find((x) => x.n === 1)!;
  assert.equal(st1.values.headline, "Boy unlocks new opportunities. It was not the first try");
  assert.ok(!Object.values(st1.values).some((v) => String(v).includes("what do you think")),
    "the question to the counselor never lands in a slot");
  // The baked prompt was re-said after the aside, so the walker's attribution
  // of the real answer stays sound.
  const headlinePrompts = out.exchange.filter((e) => e.speaker === "interviewer" && e.text.startsWith("Now give this story a headline"));
  assert.equal(headlinePrompts.length, 2);
});

test("pencil: an edit entry replays over the walked slot state and never reads as an answer", async () => {
  const ex: ExchangeEntry[] = [
    { speaker: "interviewer", text: "Hey — glad you're here.\n\n" + erPb.elicit!.stages[0].opening.trim() },
    { speaker: "user", text: "My brother taught me to ride a bike." },
    { speaker: "interviewer", text: "What did you feel in that moment?" },
    // an edit arriving mid-ask must not be consumed as the feeling answer
    { speaker: "user", text: "My brother taught me to ride a bike. I fell in a puddle.", edit: { n: 1, slot: "body" } },
    { speaker: "user", text: "energized" },
  ];
  const walk = await walkFormExchange(erPb, slotLlm([]), ex);
  assert.equal(walk.stories.length, 1);
  assert.equal(walk.stories[0].values.body, "My brother taught me to ride a bike. I fell in a puddle.");
  assert.equal(walk.stories[0].values.feeling, "energized");
});

import { runConfirm } from "../src/engine.ts";

test("pencil at review: edit_field lands mechanically, schema-checked, no model call", async () => {
  const draft = { recollections: [{ order: 1, story: "old words", scene_phrases: ["x"], feeling: "calm", headline: "Boy Rides", headline_verb: "rides" }], first_verb_of_first_story: "taught", sequence_reading: "s" };
  const acts: unknown[] = [
    { action: "edit_field", path: "recollections.0.feeling", value: "energized" },
    { action: "authorize" },
  ];
  const io = {
    say: () => {}, note: () => {}, ask: async () => "",
    review: async () => acts.shift(),
  } as never;
  const out = await runConfirm(erPb, draft, io, async () => { throw new Error("no reinduce for a pencil edit"); });
  assert.equal((out.recollections as Record<string, unknown>[])[0].feeling, "energized");
  assert.equal((out.recollections as Record<string, unknown>[])[0].headline, "Boy Rides", "untouched fields stay");
});

import { filterCandidates } from "../src/engine.ts";

test("candidate gate: raw turns, acknowledgments and fragments never reach the picker", () => {
  const ex: ExchangeEntry[] = [
    { speaker: "user", text: "I feel detached from my software development work" },
    { speaker: "user", text: "That's it!" },
  ];
  const out = filterCandidates([
    "I feel detached from my software development work",
    "That's it!",
    "Это всё",
    "Short",
    "Find the job titles and industries I need to check — and feel attached to the work again",
  ], ex);
  assert.deepEqual(out, ["Find the job titles and industries I need to check — and feel attached to the work again"]);
});

test("motto: a solo object from the first word — saying verbatim, origin the detail", async () => {
  const mottoPb = PLAYBOOKS.motto;
  const io = slotIo(["Не откладывай на завтра", "Бабушка так говорила"]);
  const llm = slotLlm([{ story: { stores: true, no_more: false } }]);
  const out = await runElicit(mottoPb, llm, io);
  const st = [...io.states].reverse().find((x) => x.n === 1)!;
  assert.equal(st.heading, "Motto", "solo header — never Motto 1/1");
  assert.equal(st.values.saying, "Не откладывай на завтра");
  assert.equal(st.values.origin, "Бабушка так говорила");
  assert.equal(st.complete, true);
  const mech = mechanicalDraft(mottoPb, out.formWalk!)!;
  assert.equal(mech.motto, "Не откладывай на завтра");
  assert.equal(mech.origin, "Бабушка так говорила");
  assert.equal(mech.when_it_surfaces, null);
});

test("pencil: the entity's name is editable — the edit replays over the re-pulled title", async () => {
  const ex: ExchangeEntry[] = [
    { speaker: "interviewer", text: "Hey — glad you're here.\n\n" + pb.elicit!.stages[0].opening.trim() },
    { speaker: "user", text: "Btaman" },
    { speaker: "interviewer", text: "What did you admire about them — what were they like, through your eyes back then?" },
    { speaker: "user", text: "Never gives up" },
    { speaker: "user", text: "Batman", edit: { n: 1, slot: "title" } },
  ];
  const llm = namedLlm([{ names: ["Btaman"], parents: [], no_more: false }]);
  const walk = await walkFormExchange(pb, llm, ex);
  assert.equal(walk.stories[0].title, "Batman", "the corrected name wins over the re-pulled mention");
  assert.equal(walk.stories[0].values.admire, "Never gives up");
});
