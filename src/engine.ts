import type {
  Artifact, ChatTurn, ExchangeEntry, FormFieldSpec, FormSpec, InduceStep, Playbook, SlotSpec, Stage,
} from "./types.ts";
import type { LlmAdapter } from "./llm.ts";
import { borrowedAcrossEntities, gatherMarked, verbatimViolations } from "./verbatim.ts";
import { adoptPaths, applyOps, PATCH_SCHEMA, type PatchOp } from "./patch.ts";
import { extractJson } from "./jsonish.ts";
import { cfg } from "./config.ts";

// Output ceiling for an induce step. Generous by default; env-tunable because
// high reasoning effort spends this budget on thinking before the JSON.
const INDUCE_MAX_TOKENS = Number(cfg("LLM_INDUCE_MAX_TOKENS") ?? 8192);

export interface ReviewPayload {
  mode: "candidates" | "structured_review";
  draft: Record<string, unknown>;
  candidates: string[];
  choice_field?: string;
  authorize_language: string;
  verified_quotes: string[];
  warnings: string[];
  /** True when showing an already-authorized artifact (edit mode), until it is revised. */
  existing?: boolean;
  /** Top-level fields in the order the playbook declares them, for the review. */
  field_order?: string[];
}

export type ReviewAction =
  | { action: "authorize"; value?: string }
  | { action: "feedback"; text: string }
  | { action: "reprocess" };

export interface SessionIO {
  say(text: string): void;
  note(text: string): void;
  ask(prompt: string): Promise<string>;
  /** Called after every exchange so the caller can persist progress incrementally. */
  onTurn?(exchange: ExchangeEntry[], stageIndex: number): void;
  /** Structured confirm step. When absent, confirm falls back to ask()-based chat prompts. */
  review?(payload: ReviewPayload): Promise<ReviewAction>;
  /** A deterministic anchor-question message (baked, not model-generated). Falls back to say(). */
  sayAnchor?(text: string): void;
  /** Atomic capture card. Absent on surfaces without cards — the engine then
   * keeps the classic interview regardless of flags. */
  form?(payload: FormPayload): Promise<FormResult>;
  /** Slots-mode card state: the surface renders/updates one live card per
   * entity as its slots fill. Fire-and-forget display, never awaited. */
  cardState?(state: CardState): void;
}

/** The live card a slots-mode capture fills beside the conversation. */
export interface CardState {
  /** Which entity this card is (1-based) — the surface keys elements on it. */
  n: number;
  count: number;
  heading: string;
  /** Slot values so far, by slot id (e.g. body, feeling, headline). */
  values: Record<string, string>;
  /** All slots filled — the surface freezes the card. */
  complete: boolean;
}

/** A card put in front of the user: labeled inputs, chip actions, or both.
 * Everything here is already translated — the surface renders, never decides. */
export interface FormPayload {
  /** Card heading (the entity's name, or the closing question). */
  title: string;
  /** Small eyebrow line, e.g. "Model 2/3". */
  heading?: string;
  fields: { id: string; label: string; value?: string }[];
  /** Chip actions rendered under the card. A payload with no fields is a
   * pure choice. "submit" is implicit whenever fields exist. */
  actions?: { id: string; label: string }[];
}

export interface FormResult {
  /** "submit" or a chip id. */
  action: string;
  fields?: Record<string, string>;
}

export interface SessionLang {
  code: string;
  instruction: string;
}

const GREETINGS: Record<string, string> = {
  en: "Hey — glad you're here.",
  ru: "Привет. Хорошо, что ты здесь.",
};

export function stageOpening(stage: Stage, lang?: SessionLang): string {
  const localized = lang ? stage.opening_i18n?.[lang.code] : undefined;
  return (localized ?? stage.opening).trim();
}

/** The warm-up line spoken before the first anchor question, localized.
 * Kept separate from stageOpening so the anchor stays pure everywhere else
 * (interviewer prompts, practitioner script view, translations). */
export function stagePreamble(stage: Stage, lang?: SessionLang): string | undefined {
  const localized = lang ? stage.opening_preamble_i18n?.[lang.code] : undefined;
  return (localized ?? stage.opening_preamble)?.trim() || undefined;
}

/** The step's user-facing "what happens here" text, in the session language.
 * Never reaches a model prompt — the purpose is shown, not compiled. */
export function playbookPurpose(pb: Playbook, lang?: SessionLang): string {
  const localized = lang ? pb.purpose_i18n?.[lang.code] : undefined;
  return (localized ?? pb.purpose).trim();
}

/** The sentence shown at the moment of authorization, in the session language. */
export function authorizeLanguage(pb: Playbook, lang?: SessionLang): string {
  const confirm = pb.confirm;
  if (!confirm) return "";
  const localized = lang ? confirm.authorize_language_i18n?.[lang.code] : undefined;
  return (localized ?? confirm.authorize_language).trim();
}

export interface ResumeState {
  exchange: ExchangeEntry[];
  stageIndex: number;
}

export const CHECKER_SYSTEM =
  "You audit an interview transcript against a checklist. Judge only from what the user actually said, and default to unsatisfied when evidence is missing or ambiguous. " +
  "Grade each checklist item literally as written — the stage's broader goals or the flow of the conversation never tighten an item beyond its own text. " +
  "For every checklist item, list the entities it ranges over (the named models, stories, favorites — whatever the item counts or quantifies with 'each' or 'every'), judge each entity separately with a supporting quote from the transcript (truncate quotes to at most eight words), and set required_count to the minimum number of satisfied entities the item demands (null when the item names no count and no 'each'). " +
  "An 'each X' item demands every X the checklist expects, not every X mentioned so far — 'each of the three models' means three. " +
  "A statement the user explicitly applies to several entities at once ('all of them', 'I am like them…') is evidence for each of those entities; a statement about one entity is evidence for that entity alone. " +
  "Never mark an item satisfied on the strength of one single-entity example when it quantifies over several. " +
  "Separately, set skip_requested true ONLY when the user's latest turn addresses the interviewer to ask that this topic be skipped or passed over (in any language), and copy the exact user words that make the request into skip_quote. " +
  "Words like 'skip' inside a story, a memory, or something another person said ('my mama said let's skip it') are shared CONTENT, not a request — skip_requested stays false. When in doubt, false. " +
  "A skip request is never evidence: items stay unsatisfied unless the transcript satisfies them. Return JSON only.";

export function interviewerSystem(
  pb: Playbook,
  stage: Stage,
  lang?: SessionLang,
  upstream?: Record<string, unknown>,
): string {
  const probes = (stage.probes ?? [])
    .map((p) => `- When ${p.when}: ${p.then}`)
    .join("\n");
  return [
    `You are the interviewer for the "${pb.title}" step of a career construction session.`,
    pb.elicit!.persona.trim(),
    "Hard rules you must never break:",
    "- Never announce that a topic or the step is complete, finished, or 'done' — closing happens by itself when everything needed is present. If you feel everything is covered, invite anything the user would add, warmly.",
    ...pb.elicit!.guardrails.map((g) => `- ${g}`),
    `Current topic goal: ${stage.goal}`,
    `Anchor question for this topic (use this wording, adapted only lightly to the flow): ${stageOpening(stage, lang)}`,
    probes ? `Probe guidance:\n${probes}` : "",
    "Ask exactly one question per message and keep each message to a few sentences.",
    "Write plain prose. No markdown, no asterisks, no bullets or headings — the client reads your words set as text, so any markup arrives on screen as literal characters. For emphasis, choose the word.",
    "Messages wrapped in [brackets] are stage directions from the application, not the user. Never mention them.",
    lang
      ? `Conduct the entire conversation in ${lang.instruction}. Translate the anchor question faithfully — keep its meaning intact.`
      : "",
    pb.elicit!.share_upstream && upstream && Object.keys(upstream).length > 0
      ? `The user's authorized artifacts, for reference (when instructed to quote from these, quote exactly, word for word):\n${JSON.stringify(upstream, null, 2)}`
      : "",
  ].filter(Boolean).join("\n\n");
}

interface CheckerItem {
  index: number;
  satisfied: boolean;
  required_count: number | null;
  entities: { name: string; evidence: string; satisfied: boolean }[];
}

/* The small tier pattern-matches "similarities were discussed → satisfied"
 * on items that quantify over entities ("each of the three models"), which
 * once ended a stage after one comparison of three. The schema now forces a
 * per-entity tally with quoted evidence, and the arithmetic lives HERE — the
 * model enumerates, the code counts. */
export function checkerItemOk(r: CheckerItem): boolean {
  const ents = r.entities ?? [];
  if (r.required_count != null) return ents.filter((e) => e.satisfied).length >= r.required_count;
  if (ents.length > 0) return r.satisfied && ents.every((e) => e.satisfied);
  return r.satisfied;
}

export interface StageCheck {
  done: boolean;
  /** The user asked (in any wording/language) to skip this topic. */
  skip: boolean;
  /** The judge's per-item verdict, for the interviewer's eyes — so the next
   * question aims at what is actually missing instead of a guess. */
  results: CheckerItem[];
  /** The transcript satisfied at least one item or entity — real material exists. */
  evidence: boolean;
}

export async function checkStageDone(
  llm: LlmAdapter,
  stage: Stage,
  exchange: ExchangeEntry[],
): Promise<StageCheck> {
  const transcript = exchange.map((e) => `${e.speaker}: ${e.text}`).join("\n");
  const checklist = stage.done_when.map((d, i) => `${i}. ${d}`).join("\n");
  const raw = await llm.complete({
    tier: "small",
    system: CHECKER_SYSTEM,
    temperature: 0,
    messages: [
      {
        role: "user",
        content: `Transcript:\n${transcript}\n\nChecklist:\n${checklist}\n\nFor each item: which entities does it range over, is each satisfied (with a supporting quote), how many satisfied entities does it require, and is the item satisfied?`,
      },
    ],
    jsonSchema: {
      type: "object",
      required: ["results", "skip_requested", "skip_quote"],
      properties: {
        skip_requested: { type: "boolean" },
        skip_quote: { type: "string" },
        results: {
          type: "array",
          items: {
            type: "object",
            required: ["index", "satisfied", "required_count", "entities"],
            properties: {
              index: { type: "integer" },
              satisfied: { type: "boolean" },
              required_count: { type: ["integer", "null"] },
              entities: {
                type: "array",
                items: {
                  type: "object",
                  required: ["name", "evidence", "satisfied"],
                  properties: {
                    name: { type: "string" },
                    evidence: { type: "string" },
                    satisfied: { type: "boolean" },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  try {
    const parsed = extractJson(raw) as JudgeOutput;
    return judgeStage(parsed, stage, exchange);
  } catch {
    return { done: false, skip: false, evidence: false, results: [] };
  }
}

/**
 * One call, one reality. The interviewer and the judge used to be separate
 * calls — separate realities: the counselor announced completion while the
 * checker held the stage open, and a tester sat in the gap. Now a single
 * response carries the audit AND the next words. The code still does the
 * counting on the structured half, so warmth cannot soften the arithmetic;
 * the say half is plain language over the same state, so the words cannot
 * drift from the verdict.
 */
export interface StageTurnResult extends StageCheck {
  say: string;
}

const STAGE_TURN_DUTY =
  "You carry a second, silent duty on every turn: the audit below. The user never hears about it.\n\n" +
  "Additionally return `say` — your next words to the user: ONE question, in your own warm plain language, aimed at whichever checklist items are not yet satisfied. " +
  "Never mention the audit, JSON, checklists, fields, counts, or 'requirements'. " +
  "Never announce that the topic or the step is complete or nearly complete — when everything is satisfied, leave `say` as an empty string and the conversation moves on by itself.";

export async function stageTurn(
  pb: Playbook,
  llm: LlmAdapter,
  stage: Stage,
  exchange: ExchangeEntry[],
  lang?: SessionLang,
  upstream?: Record<string, unknown>,
  resumed = false,
): Promise<StageTurnResult> {
  const transcript = exchange.map((e) => `${e.speaker}: ${e.text}`).join("\n");
  const checklist = stage.done_when.map((d, i) => `${i}. ${d}`).join("\n");
  const raw = await llm.complete({
    tier: "small",
    system: `${interviewerSystem(pb, stage, lang, upstream)}\n\n${STAGE_TURN_DUTY}\n\n${CHECKER_SYSTEM}`,
    // Warm enough for the words, cold enough for the audit — the arithmetic
    // is code-side either way (judgeStage counts, checkerItemOk gates).
    temperature: 0.2,
    messages: [
      {
        role: "user",
        content: `Transcript:\n${transcript}\n\nChecklist:\n${checklist}\n\n${
          resumed ? "[The session was interrupted earlier and has just been resumed — begin your say with one short welcome-back.]\n\n" : ""
        }For each item: which entities does it range over, is each satisfied (with a supporting quote), how many satisfied entities does it require, and is the item satisfied? Then write your say.`,
      },
    ],
    jsonSchema: {
      type: "object",
      required: ["results", "skip_requested", "skip_quote", "say"],
      properties: {
        say: { type: "string" },
        skip_requested: { type: "boolean" },
        skip_quote: { type: "string" },
        results: {
          type: "array",
          items: {
            type: "object",
            required: ["index", "satisfied", "required_count", "entities"],
            properties: {
              index: { type: "integer" },
              satisfied: { type: "boolean" },
              required_count: { type: ["integer", "null"] },
              entities: {
                type: "array",
                items: {
                  type: "object",
                  required: ["name", "evidence", "satisfied"],
                  properties: {
                    name: { type: "string" },
                    evidence: { type: "string" },
                    satisfied: { type: "boolean" },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  try {
    const parsed = extractJson(raw) as JudgeOutput;
    return { ...judgeStage(parsed, stage, exchange), say: (parsed.say ?? "").trim() };
  } catch {
    return { done: false, skip: false, evidence: false, results: [], say: "" };
  }
}

interface JudgeOutput {
  results: CheckerItem[];
  skip_requested?: boolean;
  skip_quote?: string;
  say?: string;
}

/**
 * The CODE's half of judging: the model enumerates, this counts. Shared by
 * the standalone checker (scripts, regression harness) and the combined
 * stage turn, so there is exactly one notion of "done" in the system.
 */
function judgeStage(parsed: JudgeOutput, stage: Stage, exchange: ExchangeEntry[]): StageCheck {
  // Every checklist item must be covered and pass — a shorter answer fails.
  const done = stage.done_when.every((_, i) =>
    parsed.results.some((r) => r.index === i && checkerItemOk(r)));
  const evidence = parsed.results.some((r) =>
    r.satisfied || (r.entities ?? []).some((e) => e.satisfied));
  // Quote-gate against skip false-positives: the model must cite the words
  // that make the request, they must come from the LATEST user turn, and
  // they must BE that turn (not a fragment quoted inside a memory — "my
  // mama said 'let's skip it'" is content, not a request).
  let skip = false;
  if (parsed.skip_requested === true && !done) {
    const lastUser = [...exchange].reverse().find((e) => e.speaker === "user")?.text.trim() ?? "";
    const quote = (parsed.skip_quote ?? "").trim();
    skip = quote.length > 0
      && lastUser.toLowerCase().includes(quote.toLowerCase())
      && quote.length >= lastUser.length * 0.6;
  }
  return { done, skip, evidence, results: parsed.results ?? [] };
}

export interface ElicitResult {
  exchange: ExchangeEntry[];
  userWords: string;
  aborted: boolean;
  /** The user skipped with nothing shared — the step closes gracefully. */
  skipped?: boolean;
  /** Testing backdoor (/simulateAuthorize): close the node immediately with a
   * schema-shaped empty object, no review. Never advertised in the UI. */
  simulated?: boolean;
}

/** Schema-shaped empty content for a step the user chose to skip: every
 * required field present, every field honest about holding nothing. */
export function skipContent(pb: Playbook): Record<string, unknown> {
  const schema = pb.artifact?.schema as
    | { required?: string[]; properties?: Record<string, { type?: string }> }
    | undefined;
  const out: Record<string, unknown> = {};
  for (const key of schema?.required ?? []) {
    const t = schema?.properties?.[key]?.type;
    out[key] = t === "array" ? [] : t === "object" ? {} : t === "string" ? "" : null;
  }
  return out;
}

export async function runElicit(
  pb: Playbook,
  llm: LlmAdapter,
  io: SessionIO,
  resume?: ResumeState,
  lang?: SessionLang,
  upstream?: Record<string, unknown>,
): Promise<ElicitResult> {
  // Atomic capture: with the flag on, a card-capable surface, and a playbook
  // that declares a form, the whole elicit runs mechanically — the user's
  // words land in fields, doneness is arithmetic, and no judge is consulted.
  if (cfg("CC_FORM_CAPTURE") === "1" && pb.elicit?.form) {
    const f = pb.elicit.form;
    if (f.mode === "slots" && io.cardState) return runSlotsElicit(pb, llm, io, resume, lang);
    if (f.mode !== "slots" && io.form) return runFormElicit(pb, llm, io, resume, lang);
  }
  const exchange: ExchangeEntry[] = resume ? [...resume.exchange] : [];
  // Graceful-skip bookkeeping: a session where no stage ever completed and
  // the checker never saw a satisfied item holds no material — it closes as
  // skipped rather than running induction over nothing.
  let anyDone = false;
  let materialSeen = false;
  const messages: ChatTurn[] = exchange.map((e) => ({
    role: e.speaker === "user" ? ("user" as const) : ("assistant" as const),
    content: e.text,
  }));
  const stages = pb.elicit!.stages;
  const startIndex = Math.min(resume?.stageIndex ?? 0, stages.length - 1);
  let resuming = resume !== undefined && exchange.length > 0;

  for (let i = startIndex; i < stages.length; i++) {
    const stage = stages[i];
    // The stage id is an internal handle — it belongs in the transparency
    // panel, not in the user's chat.
    io.note(`(topic ${i + 1} of ${stages.length})`);
    const system = interviewerSystem(pb, stage, lang, upstream);
    let skipGenerate = false;

    if (i === 0 && exchange.length === 0) {
      // The session opener is deterministic: the anchor question is meant to be
      // asked of everyone, verbatim — no model call, no latency, no variation.
      // A preamble, when the playbook carries one, lands between greeting and
      // anchor: the frame softens, the question itself never changes.
      const opener = [
        GREETINGS[lang?.code ?? "en"] ?? GREETINGS.en,
        stagePreamble(stage, lang),
        stageOpening(stage, lang),
      ].filter(Boolean).join("\n\n");
      messages.push({ role: "assistant", content: opener });
      exchange.push({ speaker: "interviewer", text: opener });
      (io.sayAnchor ?? io.say)(opener);
      skipGenerate = true;
    } else if (resuming && exchange[exchange.length - 1]?.speaker === "interviewer") {
      // The saved conversation ends with an unanswered question — no model call,
      // just wait for the answer to the question the user already saw.
      skipGenerate = true;
      resuming = false;
    } else if (resuming && exchange[exchange.length - 1]?.speaker === "user") {
      // The session died between an answer and its verdict. Judge the answer
      // FIRST: a resume must not welcome the user back into a topic they
      // already finished. The combined turn does verdict and welcome-back in
      // one breath: done advances silently; not-done greets and asks for
      // exactly what is still missing.
      resuming = false;
      const turn = await stageTurn(pb, llm, stage, exchange, lang, upstream, true);
      materialSeen ||= turn.evidence;
      if (turn.done || turn.skip) {
        anyDone ||= turn.done;
        continue;
      }
      if (turn.say) {
        messages.push({ role: "assistant", content: turn.say });
        exchange.push({ speaker: "interviewer", text: turn.say });
        io.say(turn.say);
        io.onTurn?.(exchange, i);
        skipGenerate = true;
      } else {
        messages.push({
          role: "user",
          content: "[The session was interrupted earlier and has just been resumed. Welcome the user back in one short sentence and continue this topic where it left off.]",
        });
      }
    } else {
      messages.push({
        role: "user",
        content: resuming
          ? "[The session was interrupted earlier and has just been resumed. Welcome the user back in one short sentence and continue this topic where it left off.]"
          : `[Topic complete. Move on to the next topic and ask its anchor question: ${stageOpening(stage, lang)}]`,
      });
      resuming = false;
    }

    // The stage's first question: the topic-transition or welcome-back turn.
    // Follow-ups within the topic are generated inside the loop, concurrently
    // with the checker.
    if (!skipGenerate) {
      const question = await llm.complete({ tier: "small", system, messages });
      messages.push({ role: "assistant", content: question });
      exchange.push({ speaker: "interviewer", text: question });
      io.say(question);
      // Persist interviewer turns too, so resuming never regenerates a question
      // the user already saw. The baked opener alone is deliberately not
      // persisted — merely opening a node must not mark it in-progress.
      if (exchange.some((e) => e.speaker === "user")) io.onTurn?.(exchange, i);
    }

    // A terminal stage hands something back — the motto, the send-off — and is
    // done the moment it is said. Waiting here would make the user answer a
    // goodbye to be allowed to leave, and it buys the artifact nothing: no
    // terminal stage contributes a field to any schema.
    if (stage.terminal) {
      anyDone = true;
      continue;
    }

    // No turn cap: the checklist alone ends a topic. The user can always
    // /skip a topic or leave (progress is saved), so a strict checker can't
    // trap anyone.
    for (;;) {
      const answer = await io.ask("you");
      if (answer.trim() === "/quit") return { exchange, userWords: userWords(exchange), aborted: true };
      if (answer.trim() === "/simulateAuthorize") {
        io.note("(simulated authorize — closing the node with an empty object)");
        return { exchange, userWords: userWords(exchange), aborted: false, simulated: true };
      }
      if (answer.trim() === "/skip") {
        // A skip before anything was shared ends the WHOLE interview — the
        // remaining topics would probe material that does not exist. The
        // session closes gracefully instead of leaving the node half-open.
        if (!userWords(exchange).trim()) {
          io.note(lang?.code === "ru"
            ? "(шаг пропущен — ничего не рассказано)"
            : "(skipped — nothing was shared for this step)");
          return { exchange, userWords: "", aborted: false, skipped: true };
        }
        io.note(lang?.code === "ru" ? "(идём дальше)" : "(moving on)");
        break;
      }
      messages.push({ role: "user", content: answer });
      exchange.push({ speaker: "user", text: answer });
      io.onTurn?.(exchange, i);

      // ONE call per turn: the audit and the next words come back together,
      // so the counselor can never tell the user a topic is finished while
      // the judge holds it open — same response, same reality. The done-case
      // costs nothing extra: say comes back empty and the stage closes.
      const check = await stageTurn(pb, llm, stage, exchange, lang, upstream);
      materialSeen ||= check.evidence;
      if (check.skip) {
        // "Let's skip", «пропустим» — the spoken skip works like /skip: with
        // no material anywhere the whole step closes gracefully, otherwise
        // only this topic ends and what was shared moves on to induction.
        if (!anyDone && !materialSeen) {
          io.note(lang?.code === "ru"
            ? "(шаг пропущен — ничего не рассказано)"
            : "(skipped — nothing was shared for this step)");
          return { exchange, userWords: userWords(exchange), aborted: false, skipped: true };
        }
        io.note(lang?.code === "ru" ? "(идём дальше)" : "(moving on)");
        break;
      }
      if (check.done) { anyDone = true; break; }
      // The say half of the same response is the follow-up. A model that
      // returned an audit but no words gets one plain fallback generation —
      // the conversation must never stall on an empty string.
      const followUp = check.say || await llm.complete({ tier: "small", system, messages });
      messages.push({ role: "assistant", content: followUp });
      exchange.push({ speaker: "interviewer", text: followUp });
      io.say(followUp);
      io.onTurn?.(exchange, i);
    }
  }

  return { exchange, userWords: userWords(exchange), aborted: false, skipped: !anyDone && !materialSeen };
}

/** Localized playbook copy: the translation when the session has one, the base
 * string otherwise. */
function loc(base: string, i18n: Record<string, string> | undefined, lang?: SessionLang): string {
  return ((lang ? i18n?.[lang.code] : undefined) ?? base).trim();
}

const FORM_COPY = {
  probe: {
    en: "They don't need to be famous — a relative, a neighbor, a teacher, or a character from a book, a cartoon, or a show all count. Who comes to mind?",
    ru: "Это не обязательно кто-то известный — родственник, сосед, учитель или герой книги, мультфильма, сериала. Кто приходит на ум?",
  },
  parent: {
    en: (name: string) => `${name} clearly matters — I'll keep them close, as a guide. And besides your parents, who did you admire back then?`,
    ru: (name: string) => `${name} явно много значит — запишу как наставника, это отдельная роль. А кроме родителей — кем ты восхищался в те годы?`,
  },
  fewer: {
    en: "The method works best with three — anyone else at all? A character from a book or a cartoon counts too. If not, we'll go on with what we have.",
    ru: "Метод лучше всего работает с тремя — есть ещё кто-нибудь? Герой книги или мультфильма тоже считается. Если нет — пойдём дальше с тем, что есть.",
  },
} as const;

const pick = <T,>(m: { en: T; ru: T }, lang?: SessionLang): T =>
  (lang?.code === "ru" ? m.ru : m.en);

/** The synthesized interviewer entry that issues one capture card. The bracket
 * marker is the resume anchor: `[<entity_label> n/count] <name> — <labels>`. */
function formIssueEntry(spec: FormSpec, n: number, name: string, lang?: SessionLang): string {
  const label = loc(spec.entity_label, spec.entity_label_i18n, lang);
  const labels = spec.fields.map((f) => loc(f.label, f.label_i18n, lang));
  return `[${label} ${n}/${spec.count}] ${name} — ${labels.join(" · ")}`;
}

const FORM_MARKER = /^\[[^\]]+ (\d+)\/(\d+)\] (.+?) — /;

/** A submitted card folds into the transcript as question/answer pairs — the
 * interviewer entry carries the entity and the label, the user entry carries
 * the field value untouched. Extraction reads it like any interview, and the
 * verbatim pool holds nothing but the user's own words. */
function formPairs(
  spec: FormSpec, name: string, fields: Record<string, string>, lang?: SessionLang, only?: Set<string>,
): { q: string; a: string }[] {
  const pairs: { q: string; a: string }[] = [];
  for (const f of spec.fields) {
    if (only && !only.has(f.id)) continue;
    const v = (fields[f.id] ?? "").trim();
    if (v) pairs.push({ q: `${name} — ${loc(f.label, f.label_i18n, lang)}`, a: v });
  }
  return pairs;
}

/** Atomic capture for a form-declaring playbook: one free "who?" mention in
 * chat (the anchor stays the anchor), a name pulled by a tiny extraction call,
 * a card per entity, one warm mirror line after each submit, chips instead of
 * judgment for what happens next. Doneness is counting. */
async function runFormElicit(
  pb: Playbook,
  llm: LlmAdapter,
  io: SessionIO,
  resume?: ResumeState,
  lang?: SessionLang,
): Promise<ElicitResult> {
  const spec = pb.elicit!.form!;
  const anchor = pb.elicit!.stages[0];
  const exchange: ExchangeEntry[] = resume ? [...resume.exchange] : [];
  const record = (speaker: "interviewer" | "user", text: string): void => {
    exchange.push({ speaker, text });
    if (exchange.some((e) => e.speaker === "user")) io.onTurn?.(exchange, 0);
  };

  // ----- resume: re-derive progress from the transcript itself — the marker
  // entries make the form state a pure function of what was already said. An
  // entity is complete when any user entry follows its marker before the next
  // marker (a submitted card always records its pairs atomically).
  const done: string[] = [];
  let pendingForm: string | null = null;
  let pendingMention: string | null = null;
  const markers: { i: number; name: string }[] = [];
  for (let i = 0; i < exchange.length; i++) {
    const e = exchange[i];
    if (e.speaker !== "interviewer") continue;
    const m = FORM_MARKER.exec(e.text);
    if (m) markers.push({ i, name: m[3] });
  }
  for (let k = 0; k < markers.length; k++) {
    const from = markers[k].i + 1;
    const to = k + 1 < markers.length ? markers[k + 1].i : exchange.length;
    const answered = exchange.slice(from, to).some((e) => e.speaker === "user");
    if (answered) done.push(markers[k].name);
    else if (k === markers.length - 1) pendingForm = markers[k].name;
  }
  if (!pendingForm && exchange.length > 0 && exchange[exchange.length - 1].speaker === "user"
    && !FORM_MARKER.exec(exchange[exchange.length - 2]?.text ?? "")) {
    // Died between a mention and its card: run the extraction again.
    pendingMention = exchange[exchange.length - 1].text;
  }

  if (exchange.length === 0) {
    const opener = [
      GREETINGS[lang?.code ?? "en"] ?? GREETINGS.en,
      stagePreamble(anchor, lang),
      // The anchor itself carries the one-at-a-time framing — one wording,
      // asked of everyone on every path, word for word.
      stageOpening(anchor, lang),
    ].filter(Boolean).join("\n\n");
    exchange.push({ speaker: "interviewer", text: opener });
    (io.sayAnchor ?? io.say)(opener);
  }

  const finish = (): ElicitResult =>
    ({ exchange, userWords: userWords(exchange), aborted: false, skipped: done.length === 0 });

  // One entity through its card, mirror line (plus the optional enriching
  // question), and add-or-next chips.
  const captureEntity = async (name: string, alreadyIssued = false): Promise<"ok" | "quit" | "simulate"> => {
    const n = done.length + 1;
    if (!alreadyIssued) {
      record("interviewer", formIssueEntry(spec, n, name, lang));
    }
    const filled = await io.form!({
      title: name,
      heading: `${loc(spec.entity_label, spec.entity_label_i18n, lang)} ${n}/${spec.count}`,
      fields: spec.fields.map((f) => ({ id: f.id, label: loc(f.label, f.label_i18n, lang) })),
    });
    const values = filled.fields ?? {};
    for (const p of formPairs(spec, name, values, lang)) {
      exchange.push({ speaker: "interviewer", text: p.q });
      exchange.push({ speaker: "user", text: p.a });
    }
    io.onTurn?.(exchange, 0);
    done.push(name);
    // The one prose moment per card: a warm mirror — and, when the playbook
    // asks for it, ONE narrowly-scoped enriching question in the same call.
    // Any failure or empty string just moves on; the flow never stalls.
    const body = formPairs(spec, name, values, lang).map((p) => `${p.q}\n${p.a}`).join("\n\n");
    if (spec.enrich) {
      let mirrorText = "";
      let question = "";
      try {
        const parsed = extractJson(await llm.complete({
          tier: "small",
          system: formVoiceSystem(pb, name, lang) + "\n\n" + enrichDuty(spec, name),
          temperature: 0.2,
          messages: [{ role: "user", content: body }],
          jsonSchema: {
            type: "object",
            required: ["mirror", "question"],
            properties: { mirror: { type: "string" }, question: { type: "string" } },
          },
        })) as { mirror?: string; question?: string };
        mirrorText = (parsed.mirror ?? "").trim();
        question = (parsed.question ?? "").trim();
      } catch { /* the card speaks for itself */ }
      if (mirrorText) { record("interviewer", mirrorText); io.say(mirrorText); }
      if (question) {
        // The question is recorded only WITH its answer — a crash between
        // the two costs nothing on resume (the entity already stands).
        io.say(question);
        const enrichAns = await io.ask("you");
        const t = enrichAns.trim();
        if (t === "/quit") return "quit";
        if (t === "/simulateAuthorize") return "simulate";
        if (t && t !== "/skip") {
          record("interviewer", question);
          record("user", enrichAns);
        }
      }
    } else {
      try {
        const comment = (await llm.complete({
          tier: "small",
          system: formVoiceSystem(pb, name, lang),
          messages: [{ role: "user", content: body }],
        })).trim();
        if (comment) { record("interviewer", comment); io.say(comment); }
      } catch { /* the card speaks for itself */ }
    }
    // No chip step: a submitted card IS the decision to move on. The frozen
    // card takes its place in the chat and the next mention prompt follows.
    return "ok";
  };

  const closeEarly = (r: "quit" | "simulate"): ElicitResult => {
    if (r === "simulate") io.note("(simulated authorize — closing the node with an empty object)");
    return { exchange, userWords: userWords(exchange), aborted: r === "quit", simulated: r === "simulate" };
  };
  if (pendingForm) {
    const r = await captureEntity(pendingForm, true);
    if (r !== "ok") return closeEarly(r);
  }

  let emptyStreak = 0;
  let nudged = false;
  // The step accepts min without protest; the single nudge fires only below
  // it. Playbook copy wins over the engine's generic lines.
  const minN = spec.min ?? spec.count;
  const nudgeLine = loc(spec.fewer_prompt ?? "", spec.fewer_prompt_i18n, lang) || pick(FORM_COPY.fewer, lang);
  const probeLine = loc(spec.probe_prompt ?? "", spec.probe_prompt_i18n, lang) || pick(FORM_COPY.probe, lang);
  while (done.length < spec.count) {
    let mention = pendingMention;
    pendingMention = null;
    if (mention === null) {
      if (done.length > 0) {
        const prompt = loc(spec.more_prompt, spec.more_prompt_i18n, lang);
        // The floor may already hold this question — a resumed conversation
        // ends on it, and the nudge asks it in its own words. Never twice.
        const last = exchange[exchange.length - 1]?.text;
        if (last !== prompt && last !== nudgeLine) {
          record("interviewer", prompt);
          io.say(prompt);
        }
      }
      const answer = await io.ask("you");
      const t = answer.trim();
      if (t === "/quit") return { exchange, userWords: userWords(exchange), aborted: true };
      if (t === "/simulateAuthorize") {
        io.note("(simulated authorize — closing the node with an empty object)");
        return { exchange, userWords: userWords(exchange), aborted: false, simulated: true };
      }
      if (t === "/skip") {
        if (done.length === 0 && !userWords(exchange).trim()) {
          io.note(lang?.code === "ru" ? "(шаг пропущен — ничего не рассказано)" : "(skipped — nothing was shared for this step)");
          return { exchange, userWords: "", aborted: false, skipped: true };
        }
        io.note(lang?.code === "ru" ? "(идём дальше)" : "(moving on)");
        break;
      }
      record("user", answer);
      mention = answer;
    }

    let pulled: { names: string[]; parents: string[]; no_more: boolean };
    try {
      pulled = extractJson(await llm.complete({
        tier: "small",
        system: nameQuerySystem(spec),
        temperature: 0,
        messages: [{ role: "user", content: mention }],
        jsonSchema: {
          type: "object",
          required: ["names", "parents", "no_more"],
          properties: {
            names: { type: "array", items: { type: "string" } },
            parents: { type: "array", items: { type: "string" } },
            no_more: { type: "boolean" },
          },
        },
      })) as { names: string[]; parents: string[]; no_more: boolean };
    } catch {
      pulled = { names: [], parents: [], no_more: false };
    }

    for (const parent of (pulled.parents ?? []).slice(0, 2)) {
      const line = pick(FORM_COPY.parent, lang)(parent);
      record("interviewer", line);
      io.say(line);
    }
    const fresh = (pulled.names ?? []).filter((n) => n.trim() && !done.includes(n));
    if (fresh.length === 0 && (pulled.parents ?? []).length === 0) {
      if (pulled.no_more && done.length > 0) {
        // One gentle nudge toward the full set; a second "no one" is final —
        // and stopping at min was never a protest-worthy choice at all.
        if (!nudged && done.length < minN) {
          nudged = true;
          record("interviewer", nudgeLine);
          io.say(nudgeLine);
          continue;
        }
        break;
      }
      if (pulled.no_more) emptyStreak = 2; // said "no one" with nothing shared
      if (++emptyStreak >= 3) {
        io.note(lang?.code === "ru" ? "(шаг пропущен — ничего не рассказано)" : "(skipped — nothing was shared for this step)");
        return { exchange, userWords: userWords(exchange), aborted: false, skipped: true };
      }
      record("interviewer", probeLine);
      io.say(probeLine);
      continue;
    }
    emptyStreak = 0;
    for (const name of fresh.slice(0, spec.count - done.length)) {
      const r = await captureEntity(name);
      if (r !== "ok") return closeEarly(r);
    }
    // "Just Lincoln, that's it" — a name and a closing in the same breath;
    // the same single nudge applies before accepting fewer than min.
    if (pulled.no_more && done.length > 0) {
      if (!nudged && done.length < minN) {
        nudged = true;
        record("interviewer", nudgeLine);
        io.say(nudgeLine);
        continue;
      }
      break;
    }
  }

  if (done.length > 0 && spec.shared) {
    const label = loc(spec.shared.label, spec.shared.label_i18n, lang);
    record("interviewer", label);
    const res = await io.form!({ title: "", fields: [{ id: spec.shared.id, label }] });
    const v = (res.fields?.[spec.shared.id] ?? "").trim();
    if (v) record("user", v);
  }
  return finish();
}

function nameQuerySystem(spec: FormSpec): string {
  const hint = spec.extract_hint?.trim()
    ?? "childhood role models — real people, relatives, teachers, fictional or cartoon characters, animal characters all count";
  return (
    "You extract names from ONE message in a counseling conversation. " +
    `The user is being asked to name: ${hint}. Return JSON only. ` +
    "names: what the user actually names, in the order mentioned, each in the user's own wording. " +
    "parents: any figure the user identifies as their own parent (mom, my father, ...). A parent never appears in names. " +
    "no_more: true ONLY when the user says they cannot think of anything else or that they have named everything. " +
    "Never invent a name. Use empty arrays when there is none."
  );
}

/* ── slots mode: a fixed baked question sequence, answered in chat ────────
 * The card fills itself beside the conversation. Three narrow model calls
 * carry the whole node (benched 22/24 on the small tier): classify a story
 * turn, check a headline for a verb, suggest headlines on a blank. */

const SLOT_STORY_SYSTEM =
  "The user was asked to tell one early childhood memory as a story. Classify their ONE message. Return JSON only. " +
  "stores: true when the message tells or continues a memory (any length, any language) — it will be kept verbatim as the story. " +
  "false for questions back, meta-talk, or saying they cannot recall. " +
  "no_more: true ONLY when they say they cannot remember any more stories or have none left.";

const SLOT_VERB_SYSTEM =
  "You check ONE newspaper-style headline the user just offered. Return JSON only: {has_verb: boolean, blank: boolean}. " +
  "has_verb: true when the headline contains a verb in any form that carries action — a finite verb, a participle used as the action, or a clear verbal predicate in any language. A purely nominal headline with no action word is false. " +
  "blank: true ONLY when the message is not a headline at all — the user says they cannot think of one or asks for help.";

const SLOT_SUGGEST_SYSTEM =
  "The user told this early memory and cannot think of a headline. Suggest exactly three newspaper-style headlines for it, in the user's language. " +
  "Every headline MUST contain a verb — the action carries the meaning. Short, no analysis, drawn from the story's own events. " +
  'Return JSON only: {"headlines": ["...", "...", "..."]}';

interface SlotStory { values: Record<string, string>; complete: boolean }

async function runSlotsElicit(
  pb: Playbook,
  llm: LlmAdapter,
  io: SessionIO,
  resume?: ResumeState,
  lang?: SessionLang,
): Promise<ElicitResult> {
  const spec = pb.elicit!.form!;
  const slots = spec.slots ?? [];
  const anchor = pb.elicit!.stages[0];
  const exchange: ExchangeEntry[] = resume ? [...resume.exchange] : [];
  const record = (speaker: "interviewer" | "user", text: string): void => {
    exchange.push({ speaker, text });
    if (exchange.some((e) => e.speaker === "user")) io.onTurn?.(exchange, 0);
  };
  const say = (text: string): void => { record("interviewer", text); io.say(text); };

  const entityLabel = loc(spec.entity_label, spec.entity_label_i18n, lang);
  const morePrompt = loc(spec.more_prompt, spec.more_prompt_i18n, lang);
  const fewerPrompt = loc(spec.fewer_prompt ?? "", spec.fewer_prompt_i18n, lang) || pick(FORM_COPY.fewer, lang);
  const probePrompt = loc(spec.probe_prompt ?? "", spec.probe_prompt_i18n, lang) || pick(FORM_COPY.probe, lang);
  const slotPrompt = (s: SlotSpec): string => loc(s.prompt ?? "", s.prompt_i18n, lang);
  const suggestLead = lang?.code === "ru" ? "Может быть:" : "Maybe:";
  const minN = spec.min ?? spec.count;

  const stories: SlotStory[] = [];
  const pushState = (): void => {
    const i = stories.length - 1;
    if (i < 0) return;
    io.cardState?.({
      n: i + 1,
      count: spec.count,
      heading: `${entityLabel} ${i + 1}/${spec.count}`,
      values: { ...stories[i].values },
      complete: stories[i].complete,
    });
  };

  // ---- resume: the baked prompts are constants, so slot state is a pure
  // function of the transcript. A user entry belongs to the slot whose
  // prompt precedes it; a body answer counts as STORED only when the next
  // interviewer line moved on to the feeling slot (rejections were followed
  // by the probe or the fewer-line); a headline followed by the verb nudge
  // was the verbless first try — the answer after the nudge is the one kept.
  const bodySlot = slots[0];
  const promptKind = (text: string): string => {
    for (const s of slots.slice(1)) if (text === slotPrompt(s)) return s.id;
    const last = slots[slots.length - 1];
    if (last && (text === loc(last.verb_nudge ?? "", last.verb_nudge_i18n, lang) || text.startsWith(suggestLead))) return last.id;
    if (text === morePrompt || text === fewerPrompt || text === probePrompt || text.includes(stageOpening(anchor, lang))) return bodySlot?.id ?? "body";
    return "";
  };
  if (exchange.length > 0) {
    let cur: SlotStory | null = null;
    let pending = "";
    for (let i = 0; i < exchange.length; i++) {
      const e = exchange[i];
      if (e.speaker === "interviewer") {
        const k = promptKind(e.text);
        if (k) pending = k;
        continue;
      }
      if (!pending) continue;
      if (pending === (bodySlot?.id ?? "body")) {
        const nx = exchange.slice(i + 1).find((x) => x.speaker === "interviewer");
        if (nx && slots[1] && nx.text === slotPrompt(slots[1])) {
          cur = { values: { [bodySlot.id]: e.text }, complete: false };
          stories.push(cur);
        }
      } else if (cur) {
        const nx = exchange.slice(i + 1).find((x) => x.speaker === "interviewer");
        const last = slots[slots.length - 1];
        const isNudged = pending === last?.id && nx
          && nx.text === loc(last.verb_nudge ?? "", last.verb_nudge_i18n, lang);
        if (!isNudged) cur.values[pending] = e.text;
      }
      pending = "";
    }
    for (const st of stories) st.complete = slots.every((s) => s.id in st.values);
    for (let i = 0; i < stories.length; i++) {
      io.cardState?.({ n: i + 1, count: spec.count, heading: `${entityLabel} ${i + 1}/${spec.count}`, values: { ...stories[i].values }, complete: stories[i].complete });
    }
  }

  if (exchange.length === 0) {
    const opener = [
      GREETINGS[lang?.code ?? "en"] ?? GREETINGS.en,
      stagePreamble(anchor, lang),
      stageOpening(anchor, lang),
    ].filter(Boolean).join("\n\n");
    exchange.push({ speaker: "interviewer", text: opener });
    (io.sayAnchor ?? io.say)(opener);
  }

  const askUser = async (): Promise<string | { cmd: "quit" | "simulate" | "skip" }> => {
    const answer = await io.ask("you");
    const t = answer.trim();
    if (t === "/quit") return { cmd: "quit" };
    if (t === "/simulateAuthorize") return { cmd: "simulate" };
    if (t === "/skip") return { cmd: "skip" };
    return answer;
  };
  const finishCmd = (cmd: "quit" | "simulate" | "skip"): ElicitResult | null => {
    if (cmd === "quit") return { exchange, userWords: userWords(exchange), aborted: true };
    if (cmd === "simulate") {
      io.note("(simulated authorize — closing the node with an empty object)");
      return { exchange, userWords: userWords(exchange), aborted: false, simulated: true };
    }
    return null; // skip is contextual
  };
  const extractSafe = async (opts: Parameters<LlmAdapter["complete"]>[0]): Promise<Record<string, unknown>> => {
    try { return extractJson(await llm.complete(opts)) as Record<string, unknown>; }
    catch { return {}; }
  };

  let fewerNudged = false;
  let emptyStreak = 0;
  outer: while (stories.length < spec.count) {
    // The current story: resume may leave one mid-slot.
    let cur = stories[stories.length - 1];
    if (!cur || cur.complete) {
      // ---- body slot: told in chat, classified, stored verbatim.
      if (stories.length > 0 && exchange[exchange.length - 1]?.text !== morePrompt
        && exchange[exchange.length - 1]?.text !== fewerPrompt) {
        say(morePrompt);
      }
      for (;;) {
        const a = await askUser();
        if (typeof a !== "string") {
          const r = finishCmd(a.cmd);
          if (r) return r;
          // /skip while collecting: nothing at all → graceful skip; else done collecting.
          if (!userWords(exchange).trim() && stories.length === 0) {
            io.note(lang?.code === "ru" ? "(шаг пропущен — ничего не рассказано)" : "(skipped — nothing was shared for this step)");
            return { exchange, userWords: "", aborted: false, skipped: true };
          }
          break outer;
        }
        record("user", a);
        const p = await extractSafe({
          tier: "small", system: SLOT_STORY_SYSTEM, temperature: 0,
          messages: [{ role: "user", content: a }],
          jsonSchema: { type: "object", required: ["stores", "no_more"], properties: { stores: { type: "boolean" }, no_more: { type: "boolean" } } },
        });
        if (p.stores === true) {
          cur = { values: { [slots[0].id]: a }, complete: false };
          stories.push(cur);
          emptyStreak = 0;
          pushState();
          break;
        }
        if (p.no_more === true && stories.length > 0) {
          // One "even a fragment counts" nudge below min; a second decline ends.
          if (!fewerNudged && stories.length < minN) { fewerNudged = true; say(fewerPrompt); continue; }
          break outer;
        }
        if (p.no_more === true) emptyStreak = 2;
        if (++emptyStreak >= 3) {
          io.note(lang?.code === "ru" ? "(шаг пропущен — ничего не рассказано)" : "(skipped — nothing was shared for this step)");
          return { exchange, userWords: userWords(exchange), aborted: false, skipped: true };
        }
        say(probePrompt);
      }
      continue; // re-enter with cur set
    }

    // ---- remaining slots of the current story, in order.
    for (const s of slots.slice(1)) {
      if (s.id in cur.values) continue;
      if (exchange[exchange.length - 1]?.text !== slotPrompt(s)) say(slotPrompt(s));
      if (s.kind === "headline") {
        let nudged = false;
        for (;;) {
          const a = await askUser();
          if (typeof a !== "string") {
            const r = finishCmd(a.cmd);
            if (r) return r;
            cur.values[s.id] = ""; // skip the headline — the record shows the story
            break;
          }
          record("user", a);
          const v = await extractSafe({
            tier: "small", system: SLOT_VERB_SYSTEM, temperature: 0,
            messages: [{ role: "user", content: a }],
            jsonSchema: { type: "object", required: ["has_verb", "blank"], properties: { has_verb: { type: "boolean" }, blank: { type: "boolean" } } },
          });
          if (v.blank === true) {
            // The book's move: offer a few and shape together — the typed
            // reply (picked, edited, or their own) is the headline.
            const sug = await extractSafe({
              tier: "small", system: SLOT_SUGGEST_SYSTEM, temperature: 0.4,
              messages: [{ role: "user", content: cur.values[slots[0].id] ?? "" }],
              jsonSchema: { type: "object", required: ["headlines"], properties: { headlines: { type: "array", minItems: 3, maxItems: 3, items: { type: "string" } } } },
            });
            const list = Array.isArray(sug.headlines) ? sug.headlines as string[] : [];
            if (list.length) { say(`${suggestLead} ${list.join(" · ")}`); continue; }
          }
          if (v.has_verb === false && v.blank !== true && !nudged && s.verb_nudge) {
            // One-shot and advisory: the next answer stands, verb or not.
            nudged = true;
            say(loc(s.verb_nudge, s.verb_nudge_i18n, lang));
            continue;
          }
          cur.values[s.id] = a;
          break;
        }
      } else {
        const a = await askUser();
        if (typeof a !== "string") {
          const r = finishCmd(a.cmd);
          if (r) return r;
          cur.values[s.id] = ""; // slot declined
        } else {
          record("user", a);
          cur.values[s.id] = a;
        }
      }
      pushState();
    }
    cur.complete = slots.every((sl) => sl.id in cur!.values);
    pushState();
  }

  return { exchange, userWords: userWords(exchange), aborted: false, skipped: stories.length === 0 };
}

/** The enriching follow-up as a closed-choice contract: the playbook names
 * the cases, the engine pins the shape — one short question, their language,
 * the entity by name. Narrow enough for the smallest models. */
function enrichDuty(spec: FormSpec, name: string): string {
  return (
    `Additionally return "question": exactly ONE short follow-up question about ${name}, in the user's language, mentioning ${name} by name. ` +
    `${spec.enrich!.instructions.trim()} ` +
    "One sentence ending in a question mark — no analysis, no advice, no second question. " +
    'Return JSON only: {"mirror": "...", "question": "..."} — mirror is the reflection described above and never contains a question.'
  );
}

/** The persona keeps its voice for the one prose moment left per card. */
function formVoiceSystem(pb: Playbook, name: string, lang?: SessionLang): string {
  const parts = [
    pb.elicit!.persona.trim(),
    `Guardrails:\n${pb.elicit!.guardrails.map((g) => `- ${g}`).join("\n")}`,
    `The user just filled a short written card about ${name} — their exact words are below. Reply with ONE warm, short reflection (one or two sentences) that mirrors their own words back. No analysis, no traits they did not write, no questions — the app itself handles what happens next.`,
  ];
  if (lang?.instruction) parts.push(lang.instruction);
  return parts.join("\n\n");
}

function userWords(exchange: ExchangeEntry[]): string {
  return exchange.filter((e) => e.speaker === "user").map((e) => e.text).join("\n");
}

export function induceStepSystem(pb: Playbook, step: InduceStep, lang?: SessionLang): string {
  return [
    `You are the induction engine for the "${pb.title}" step of a career construction session.`,
    `Task: ${step.task.trim()}`,
    "Every string in a field marked x-verbatim in the schema must be an exact quote of the user's own words — from the transcript or from the upstream artifacts. Never paraphrase those.",
    "Optional fields that allow null: emit null rather than inventing content the user never provided.",
    ...(step.validation ?? []).map((v) => `Constraint: ${v}`),
    "Return only JSON matching the schema.",
    lang
      ? `Write all free-text output in ${lang.instruction}. Strings marked x-verbatim must remain exactly as the user said them, in the user's own language.`
      : "",
  ].filter(Boolean).join("\n\n");
}

/** Everything the models are told for this node, compiled exactly as sent. */
export function compiledPrompts(pb: Playbook, lang?: SessionLang): unknown {
  return {
    stages: (pb.elicit?.stages ?? []).map((s) => ({
      id: s.id,
      system: interviewerSystem(pb, s, lang),
      done_when: s.done_when,
    })),
    checker: pb.elicit ? CHECKER_SYSTEM : null,
    induce: (pb.induce?.steps ?? []).map((st) => ({
      id: st.id,
      model_tier: st.model_tier,
      system: induceStepSystem(pb, st, lang),
      output_schema: st.output_schema,
    })),
  };
}

export function stringValuesDeep(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(stringValuesDeep);
  if (typeof v === "object" && v !== null) return Object.values(v).flatMap(stringValuesDeep);
  return [];
}

async function runInduceStep(
  llm: LlmAdapter,
  pb: Playbook,
  step: InduceStep,
  transcript: string,
  upstream: Record<string, unknown>,
  verbatimSource: string,
  feedback: string | undefined,
  lang: SessionLang | undefined,
  prior?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const system = induceStepSystem(pb, step, lang);

  const sourceBlock = transcript
    ? `Transcript:\n${transcript}`
    : "There is no interview transcript for this step — compose strictly from the upstream artifacts below.";
  const upstreamBlock = Object.keys(upstream).length
    ? `\n\nAuthorized upstream artifacts:\n${JSON.stringify(upstream, null, 2)}`
    : "";
  const priorBlock = prior
    ? `\n\nThe current draft, possibly hand-edited by the user (keep their edits unless the feedback says otherwise):\n${JSON.stringify(prior, null, 2)}`
    : "";
  const feedbackBlock = feedback ? `\n\nUser feedback on the previous draft (address it):\n${feedback}` : "";

  const attempt = async (extra: string): Promise<Record<string, unknown>> => {
    const raw = await llm.complete({
      tier: step.model_tier,
      system,
      messages: [
        { role: "user", content: `${sourceBlock}${upstreamBlock}${priorBlock}${feedbackBlock}${extra}` },
      ],
      jsonSchema: step.output_schema,
      maxTokens: INDUCE_MAX_TOKENS,
      temperature: step.temperature,
    });
    return extractJson(raw) as Record<string, unknown>;
  };

  let result = await attempt("");
  let violations = verbatimViolations(result, step.output_schema, verbatimSource);
  if (violations.length > 0) {
    result = await attempt(
      `\n\nYour previous attempt contained strings that are not exact quotes of the user. Fix these by quoting the user's actual words:\n${violations
        .map((v) => `- "${v}"`)
        .join("\n")}`,
    );
    violations = verbatimViolations(result, step.output_schema, verbatimSource);
    if (violations.length > 0) {
      (result as Record<string, unknown>)._verbatim_warnings = violations;
    }
  }
  // Words the client said about one model, story or favorite must not be
  // attributed to another. Verbatim cannot see this — a borrowed comparison is
  // still the client's own sentence — so the code compares siblings and flags
  // what was shared. Flagged, never deleted: the client decides whether it
  // belongs (they may well have said it of both).
  const borrowed = borrowedAcrossEntities(result, step.output_schema);
  if (borrowed.length > 0) {
    const prior = ((result as Record<string, unknown>)._verbatim_warnings ?? []) as string[];
    (result as Record<string, unknown>)._verbatim_warnings = [...new Set([...prior, ...borrowed])];
  }
  return result;
}

export async function runInduce(
  pb: Playbook,
  llm: LlmAdapter,
  exchange: ExchangeEntry[],
  upstream: Record<string, unknown>,
  io: SessionIO,
  feedback?: string,
  lang?: SessionLang,
  prior?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  // A withdrawn amend stays in the record but never composes: the user took
  // those words back, and the composer quotes what it is given.
  const live = exchange.filter((e) => e.phase !== "amend_withdrawn");
  // The change conversation belongs in the source — the words the client just
  // said are as quotable as anything from the interview — but it is marked,
  // so a request to fix the draft is never mistaken for an answer about their
  // life.
  const transcript = live.map((e) => {
    const who = e.speaker === "user" ? "user" : "interviewer";
    return e.phase === "amend" ? `[about the draft] ${who}: ${e.text}` : `${who}: ${e.text}`;
  }).join("\n");
  const verbatimSource = [
    ...live.filter((e) => e.speaker === "user").map((e) => e.text),
    ...stringValuesDeep(upstream),
  ].join("\n");
  const draft: Record<string, unknown> = {};
  for (const step of pb.induce!.steps) {
    io.note(lang?.code === "ru" ? "(собираю…)" : "(putting it together…)");
    Object.assign(draft, await runInduceStep(llm, pb, step, transcript, upstream, verbatimSource, feedback, lang, prior));
  }
  return draft;
}

/* ── the amend conversation ─────────────────────────────────────────────
 * A change request is talked through before anything is rewritten: the
 * counselor clarifies, plays the planned change back, and only a clear
 * user confirmation triggers the recompose. */

const MAX_AMEND_TURNS = 8;

const AMEND_TURN_SCHEMA = {
  type: "object",
  properties: {
    action: { type: "string", enum: ["reply", "revise", "drop"] },
    say: { type: "string" },
    directive: { type: "string" },
    paths: { type: "array", items: { type: "string" } },
  },
  required: ["action", "say", "directive", "paths"],
  additionalProperties: false,
};

export function amendChatSystem(pb: Playbook, lang?: SessionLang): string {
  return [
    `You are the counselor for the "${pb.title}" step of a career construction session. The user is reviewing a drafted artifact and has asked for a change. Your job is to settle WHAT should change through a short conversation — the rewrite itself happens later, by a separate engine.`,
    [
      "Each turn, return JSON with:",
      '- action "reply" — keep talking: `say` is your next message, asking exactly one question. Clarify when the request is ambiguous or could be applied more than one way; once the change is clear, play back in one or two sentences exactly what will change and ask the user to confirm. Leave `directive` empty.',
      '- action "revise" — the user has clearly confirmed (yes / go ahead / exactly). `directive` compiles every agreed change into one compact instruction for the rewrite engine; `say` is a brief acknowledgment, or empty. `paths` names where the change lands, as dotted paths into the draft — `models.2.similarities`, `guides`, `recollections.0.feeling`. Name the NARROWEST thing that contains it: a single field when the change is confined to that field, the whole item only when it genuinely spans several. Everything you do not name is guaranteed to stay exactly as the user already approved it, so a path wider than the change lets untouched wording be rewritten.',
      '- action "drop" — ONLY when the user has said to leave the draft alone: they took the request back, or they are satisfied as it stands. Frustration is not withdrawal, and neither is a demand to tear the artifact up and rebuild it — that is the widest possible revise. `say` acknowledges briefly; the draft stays. Leave `directive` and `paths` empty.',
    ].join("\n"),
    [
      "Settle the change in as few turns as you can. Reply once to confirm what you understood, then revise. Ask a second question only when the request could genuinely be applied in more than one place and you cannot tell which — and never ask the same thing twice in different words. If the user repeats themselves, insists, or shows frustration, you already have your answer: revise.",
      "You are holding the interview above. Never ask the user to tell you again what they already said in it — read it. \"Use what I told you\", \"rebuild it from the chat\", \"recalculate everything\" are complete instructions on their own: confirm once and revise, with `paths` covering what they named.",
      "Do not raise what the rewrite engine will need — quotes, minimum counts, which field a thing lives in. That is not the user's problem. Settle what they want in their terms; if it truly cannot be built from their words, the rewrite says so afterwards.",
    ].join("\n"),
    "Never rewrite the draft yourself inside `say`, and never put changes into `directive` that the user did not agree to. The draft is already displayed to the user above this conversation — you cannot paste, attach, or send anything, so never say that you have. If they ask to see it, tell them it is shown above and ask what they would like changed.",
    "The passage may only hold the user's own words. If the change would need words they have not said — a comparison they never made, a feeling they never named — do not agree to supply them: ask for them, in their words, and settle the change around what they give you.",
    "Write `say` as plain prose — no markdown, no asterisks — and never name a schema field to the user: speak of the passage in their own terms.",
    lang ? `Write \`say\` in ${lang.instruction}.` : "",
  ].filter(Boolean).join("\n\n");
}

/** Returns the agreed change directive, or null when the user drops the
 * request. The dialogue is appended to `exchange` (marked `phase:"amend"`)
 * so the recompose can quote the user's new words and the saved transcript
 * carries the full session log. */
export interface AgreedChange {
  directive: string;
  /** Where in the artifact it lands — the fence the recomposition runs inside. */
  paths: string[];
}

export async function runAmendChat(
  pb: Playbook,
  llm: LlmAdapter,
  draft: Record<string, unknown>,
  firstComment: string,
  io: SessionIO,
  lang: SessionLang | undefined,
  exchange: ExchangeEntry[],
  persist?: (exchange: ExchangeEntry[]) => void,
): Promise<AgreedChange | null> {
  const start = exchange.length;
  exchange.push({ speaker: "user", text: firstComment, phase: "amend" });
  persist?.(exchange);
  const userAsks = () =>
    exchange.slice(start)
      .filter((e) => e.speaker === "user" && e.phase !== "amend_withdrawn")
      .map((e) => e.text).join("\n");

  // The interview itself. Without it the counselor cannot answer "use what I
  // already told you" and ends up asking the user to repeat things it is
  // holding — which is exactly how one tester's change conversation went.
  const interview = exchange
    .slice(0, start)
    .filter((e) => e.phase !== "amend_withdrawn")
    .map((e) => `${e.speaker === "user" ? "user" : "counselor"}: ${e.text}`)
    .join("\n");

  for (let turn = 0; turn < MAX_AMEND_TURNS; turn++) {
    const convo = exchange
      .slice(start)
      .map((e) => `${e.speaker === "user" ? "user" : "counselor"}: ${e.text}`)
      .join("\n");
    let out: { action?: string; say?: string; directive?: string; paths?: string[] };
    try {
      const raw = await llm.complete({
        tier: "small",
        system: amendChatSystem(pb, lang),
        messages: [{
          role: "user",
          content: `What the user said in the interview:\n${interview}`
            + `\n\nThe draft under review:\n${JSON.stringify(draft, null, 2)}`
            + `\n\nThe change conversation so far:\n${convo}`,
        }],
        jsonSchema: AMEND_TURN_SCHEMA,
        temperature: 0.4,
      });
      out = extractJson(raw) as typeof out;
    } catch {
      // A failed chat turn must never strand the request — fall back to the
      // old immediate behavior with everything the user has asked so far.
      return { directive: userAsks(), paths: [] };
    }
    const say = out.say?.trim() || (out.action === "reply" ? "…" : "");
    if (say) {
      io.say(say);
      exchange.push({ speaker: "interviewer", text: say, phase: "amend" });
      persist?.(exchange);
    }
    if (out.action === "revise") {
      return {
        directive: out.directive?.trim() || userAsks(),
        paths: (out.paths ?? []).map((p) => String(p).trim()).filter(Boolean),
      };
    }
    if (out.action === "drop") {
      // Withdrawn. The words were still said, so they stay in the record —
      // marked, so no later recompose can be steered by a request the user
      // took back (the transcript feeds the composer verbatim).
      for (const e of exchange.slice(start)) e.phase = "amend_withdrawn";
      persist?.(exchange);
      return null;
    }
    const answer = await io.ask("you");
    exchange.push({ speaker: "user", text: answer, phase: "amend" });
    persist?.(exchange);
  }
  return { directive: userAsks(), paths: [] }; // cap reached — revise with everything asked
}

/**
 * Invalidate and recompute: the artifact is composed again from the
 * transcript — which by now contains the change conversation, so the words
 * the client just said are ordinary source material — and then only the
 * agreed parts of that fresh composition are kept. Everything outside the
 * fence stays byte-for-byte what it was, so re-deriving one model cannot
 * quietly empty the guides beside it.
 */
export async function runAmendRecompute(
  pb: Playbook,
  current: Record<string, unknown>,
  change: AgreedChange,
  recompose: (feedback: string) => Promise<Record<string, unknown>>,
  exchange: ExchangeEntry[],
  upstream: Record<string, unknown>,
): Promise<AmendResult> {
  if (change.paths.length === 0) return { content: current, changed: false, summary: "", blocked: "", rejected: [] };
  const schema = artifactSchema(pb);
  const { _verbatim_warnings: _prior, ...clean } = current;

  const fresh = await recompose(change.directive);
  const { next, applied, rejected } = adoptPaths(clean, fresh, change.paths, schema);
  const refused = rejected.map((r) => `${r.op.path}: ${r.reason}`);
  if (applied.length === 0 || JSON.stringify(next) === JSON.stringify(clean)) {
    return { content: current, changed: false, summary: "", blocked: "", rejected: refused };
  }

  const live = exchange.filter((e) => e.phase !== "amend_withdrawn");
  const verbatimSource = [
    ...live.filter((e) => e.speaker === "user").map((e) => e.text),
    ...stringValuesDeep(upstream),
  ].join("\n");
  const flagged = [...new Set([
    ...verbatimViolations(next, schema, verbatimSource),
    ...borrowedAcrossEntities(next, schema),
  ])];
  if (flagged.length > 0) (next as Record<string, unknown>)._verbatim_warnings = flagged;

  return { content: next, changed: true, summary: "", blocked: "", rejected: refused };
}

/* ── the amend patch ────────────────────────────────────────────────────
 * An agreed change is applied as named edits, not a rewrite. The model that
 * reads the request only has to say WHERE and WHAT; the code does the moving,
 * and can therefore report exactly what happened — including "nothing", which
 * used to come back as an unchanged draft and no explanation at all. */

/**
 * The shape of the whole artifact. An induce run has several steps and the
 * saved object is their union, so a patch judged against one step's schema
 * would call the other step's fields invented and refuse to touch them.
 */
export function artifactSchema(pb: Playbook): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const st of pb.induce?.steps ?? []) {
    const own = (st.output_schema as { properties?: Record<string, unknown> }).properties;
    if (own) Object.assign(properties, own);
  }
  return { type: "object", properties };
}

export function amendPatchSystem(pb: Playbook, schema: Record<string, unknown>, lang?: SessionLang): string {
  return [
    `You are editing a settled artifact from the "${pb.title}" step of a career construction session. The user asked for a change and it has already been talked through and agreed with them. Your job is to say precisely which parts of the artifact change.`,
    "Do not ask the user anything — that conversation is over. Where the agreed change leaves a detail open (exactly where to cut a quote, whether a section should be emptied or an item dropped), take the most faithful reading, make the edit, and tell them what you chose in `summary`.",
    [
      "Return JSON with:",
      '- `ops` — the edits, smallest set that does the job. Each is `{ "op": "set" | "add" | "remove", "path": "...", "value": ... }`.',
      '  Paths are dotted, with numbers for list positions: `models.2.similarities.0`, `guides.1.name`. To append to a list, end the path with `-`: `models.2.similarities.-`. To drop an item, `remove` its exact path.',
      '  Touch nothing the user did not ask about. Do not restate unchanged parts.',
      '- `summary` — one short sentence telling the user what you changed, in their own terms. Never name a schema field.',
      '- `blocked` — leave empty when you made the edits. It has exactly one use: the change would need words the user never said. Then return NO ops and write, in one or two sentences, what you would need to hear. This text is shown to the user as the counselor speaking — address them as "you", never as "the user".',
    ].join("\n"),
    [
      "The user has already agreed to this change — it is your instruction, and it needs no quote of its own. What needs quoting is only what ends up STORED in a field marked x-verbatim: every such string must be an exact quote of the user's own words, from the transcript or the upstream artifacts.",
      "So: removing, reordering, renaming, or trimming are all free. Dividing one long quote into two shorter ones is free as well, as long as each part is still an unbroken stretch of what the user actually said — you are cutting their sentence, not rewriting it.",
      "What you may never do is write in a quote the user never said, or move a phrase the user said about one person, story or favorite onto another. If the change needs words that are not in the transcript, make no edits and use `blocked` to say what you would need to hear from them.",
      "",
      "Two worked examples.",
      'To break the stored quote "I can be counted on. And always finding strength to do right things" into two, cut it where the user paused: `[{"op":"set","path":"models.0.similarities.0","value":"I can be counted on"},{"op":"add","path":"models.0.similarities.-","value":"always finding strength to do right things"}]`. Both halves are still exactly what they said.',
      'To empty a section the schema requires, set it to an empty list rather than removing the field: `[{"op":"set","path":"guides","value":[]}]`.',
    ].join("\n"),
    `The artifact's schema:\n${JSON.stringify(schema, null, 2)}`,
    lang ? `Write \`summary\` and \`blocked\` in ${lang.instruction}.` : "",
  ].filter(Boolean).join("\n\n");
}

export interface AmendResult {
  content: Record<string, unknown>;
  changed: boolean;
  summary: string;
  /** Why nothing changed, in the counselor's voice — empty when it did. */
  blocked: string;
  /** Edits the code refused, for the log; the user hears `blocked` instead. */
  rejected: string[];
}

/**
 * Applies an agreed change to the current draft. Returns the draft untouched
 * when the change cannot be made honestly — with the reason, so the counselor
 * can say it out loud rather than redrawing the same artifact in silence.
 */
export async function runAmendPatch(
  pb: Playbook,
  llm: LlmAdapter,
  current: Record<string, unknown>,
  directive: string,
  exchange: ExchangeEntry[],
  upstream: Record<string, unknown>,
  lang?: SessionLang,
): Promise<AmendResult> {
  const schema = artifactSchema(pb);
  const tier = pb.induce?.steps?.[0]?.model_tier ?? "small";
  // A withdrawn amend stays in the record but never composes: the user took
  // those words back, and the composer quotes what it is given.
  const live = exchange.filter((e) => e.phase !== "amend_withdrawn");
  // The change conversation belongs in the source — the words the client just
  // said are as quotable as anything from the interview — but it is marked,
  // so a request to fix the draft is never mistaken for an answer about their
  // life.
  const transcript = live.map((e) => {
    const who = e.speaker === "user" ? "user" : "interviewer";
    return e.phase === "amend" ? `[about the draft] ${who}: ${e.text}` : `${who}: ${e.text}`;
  }).join("\n");
  const verbatimSource = [
    ...live.filter((e) => e.speaker === "user").map((e) => e.text),
    ...stringValuesDeep(upstream),
  ].join("\n");

  const { _verbatim_warnings: _priorWarnings, ...clean } = current;
  const raw = await llm.complete({
    tier,
    system: amendPatchSystem(pb, schema, lang),
    messages: [{
      role: "user",
      content: `Transcript:\n${transcript}\n\nThe artifact as it stands:\n${JSON.stringify(clean, null, 2)}`
        + `\n\nThe agreed change:\n${directive}`,
    }],
    jsonSchema: PATCH_SCHEMA,
    maxTokens: INDUCE_MAX_TOKENS,
    temperature: 0.2,
  });
  const out = extractJson(raw) as {
    ops?: PatchOp[]; summary?: string; blocked?: string;
  };

  const ops = Array.isArray(out.ops) ? out.ops : [];
  const blocked = (out.blocked ?? "").trim();
  if (ops.length === 0) return { content: current, changed: false, summary: "", blocked, rejected: [] };

  const { next, applied, rejected } = applyOps(clean, ops, schema);
  const refused = rejected.map((r) => `${r.op.op} ${r.op.path}: ${r.reason}`);
  // Nothing landed: the draft stands, and the user is told, not shown the
  // same artifact again with no word about it. Ops that leave the artifact
  // exactly as it was count as nothing landing — a summary claiming a change
  // that did not happen is the same silence wearing a different face.
  if (applied.length === 0 || JSON.stringify(next) === JSON.stringify(clean)) {
    return { content: current, changed: false, summary: "", blocked, rejected: refused };
  }

  // The same discipline the composer answers to: an edit may not put words in
  // the user's mouth, and may not lend one person's words to another.
  const violations = verbatimViolations(next, schema, verbatimSource);
  const borrowed = borrowedAcrossEntities(next, schema);
  const flagged = [...new Set([...violations, ...borrowed])];
  if (flagged.length > 0) (next as Record<string, unknown>)._verbatim_warnings = flagged;

  return { content: next, changed: true, summary: (out.summary ?? "").trim(), blocked: "", rejected: refused };
}

function collectVerbatim(pb: Playbook, draft: Record<string, unknown>): { verified_quotes: string[]; warnings: string[] } {
  const warnings = (draft._verbatim_warnings ?? []) as string[];
  const all = (pb.induce?.steps ?? []).flatMap((step) => gatherMarked(draft, step.output_schema));
  const verified = [...new Set(all.filter((q) => !warnings.includes(q)))];
  return { verified_quotes: verified, warnings };
}

export async function runConfirm(
  pb: Playbook,
  draft: Record<string, unknown>,
  io: SessionIO,
  reinduce: (feedback?: string, prior?: Record<string, unknown>) => Promise<Record<string, unknown>>,
  opts: {
    existingFirst?: boolean; llm?: LlmAdapter; lang?: SessionLang;
    exchange?: ExchangeEntry[]; skipMode?: boolean;
    /** Sources for the patch step; without them an amend falls back to a rewrite. */
    upstream?: Record<string, unknown>;
    /** Called after each amend turn so a conversation left mid-way is still recorded. */
    persist?: (exchange: ExchangeEntry[]) => void;
    /** Called whenever the presented draft changes, so a death during review
     * re-sends exactly what the user was reading — never a recomposition. */
    persistDraft?: (draft: Record<string, unknown>) => void;
  } = {},
): Promise<Record<string, unknown>> {
  const confirm = pb.confirm!;
  let current = draft;
  let existing = opts.existingFirst ?? false;
  // A skipped step reviews as plain fields (nothing to choose between) and
  // the authorize action says what it really does: skip this step.
  const authLang = opts.skipMode
    ? (opts.lang?.code === "ru" ? "Пропустить этот шаг" : "Skip this step")
    : authorizeLanguage(pb, opts.lang);
  const present = opts.skipMode ? "structured_review" : confirm.present;

  if (io.review) {
    for (;;) {
      const candidates = (current.candidates ?? []) as string[];
      const act = await io.review({
        mode: present,
        draft: current,
        candidates,
        choice_field: confirm.choice_field,
        authorize_language: authLang,
        existing,
        // The playbook decides what the client reads first; without this the
        // review follows whatever order the composer happened to emit.
        field_order: Object.keys((artifactSchema(pb).properties ?? {}) as Record<string, unknown>),
        ...collectVerbatim(pb, current),
      });
      if (act.action === "feedback" || act.action === "reprocess") {
        let feedback = act.action === "feedback" ? act.text : undefined;
        if (act.action === "feedback" && opts.llm) {
          // Talk the change through first; only a confirmed request revises.
          const settled = await runAmendChat(
            pb, opts.llm, current, act.text, io, opts.lang, opts.exchange ?? [], opts.persist,
          );
          if (settled === null) continue; // withdrawn — the draft stands
          feedback = settled.directive;
          // A settled artifact is not rewritten wholesale: the parts the
          // change touches are composed again from the transcript, and the
          // rest is left exactly as the client already approved it. If that
          // moves nothing, the change is made as a direct edit instead —
          // two ways to land it before anyone is told it cannot be done.
          // Candidate steps are different: there the draft IS a wording.
          if (present === "structured_review" && pb.induce?.steps?.length) {
            io.note("(reworking it…)");
            try {
              let amended = await runAmendRecompute(
                pb, current, settled,
                (directive) => reinduce(directive, undefined),
                opts.exchange ?? [], opts.upstream ?? {},
              );
              if (!amended.changed) {
                amended = await runAmendPatch(
                  pb, opts.llm, current, feedback,
                  opts.exchange ?? [], opts.upstream ?? {}, opts.lang,
                );
              }
              if (amended.changed) {
                current = amended.content;
                existing = false;
                opts.persistDraft?.(current);
                if (amended.summary) io.say(amended.summary);
                continue;
              }
              // Refused, honestly: say why rather than redraw the same thing.
              if (amended.blocked) {
                io.say(amended.blocked);
                if (opts.exchange) opts.exchange.push({ speaker: "interviewer", text: amended.blocked, phase: "amend" });
                opts.persist?.(opts.exchange ?? []);
                continue;
              }
            } catch { /* both routes failed outright — rewrite instead */ }
          }
        }
        io.note("(reworking it…)");
        // A feedback revision hands the current draft over as `prior` so the
        // recomposer keeps everything that was not discussed — the amend
        // conversation promises "only this changes", and a from-scratch
        // recompose is free to drop fields (it silently emptied guides in
        // testing). Reprocess deliberately recomposes from sources alone.
        current = await reinduce(feedback, act.action === "feedback" ? current : undefined);
        existing = false;
        opts.persistDraft?.(current);
        continue;
      }
      if (present === "candidates") {
        const field = confirm.choice_field ?? "chosen";
        const { candidates: _dropped, ...rest } = current;
        return { ...rest, [field]: act.value ?? candidates[0] ?? "" };
      }
      return current;
    }
  }

  if (confirm.present === "candidates") {
    const candidates = (current.candidates ?? []) as string[];
    io.say("Here are drafts assembled from your own words — pick one, or edit:");
    candidates.forEach((c, i) => io.say(`  ${i + 1}. ${c}`));
    let chosen: string | undefined;
    while (chosen === undefined) {
      const answer = (await io.ask("number to pick, or type your own version")).trim();
      const n = Number(answer);
      if (Number.isInteger(n) && n >= 1 && n <= candidates.length) chosen = candidates[n - 1];
      else if (answer.length > 0) chosen = answer;
    }
    const field = confirm.choice_field ?? "chosen";
    const { candidates: _dropped, ...rest } = current;
    current = { ...rest, [field]: chosen };
    io.say(authLang);
    return current;
  }

  // structured_review
  for (;;) {
    io.say("Draft artifact — your words, organized:");
    io.say(JSON.stringify(current, null, 2));
    const answer = (await io.ask("press enter to authorize, or describe what to fix")).trim();
    if (answer === "") {
      io.say(authLang);
      return current;
    }
    io.note("(reworking it…)");
    current = await reinduce(answer, current);
  }
}

export function toArtifact(
  pb: Playbook,
  content: Record<string, unknown>,
  origin: Artifact["origin"] = "generated",
): Artifact {
  return {
    playbook_id: pb.id,
    playbook_version: pb.version,
    authorized_at: new Date().toISOString(),
    origin,
    content,
  };
}
