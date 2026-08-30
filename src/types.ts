export type Tier = "small" | "large";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface Probe {
  when: string;
  then: string;
}

export interface Stage {
  id: string;
  goal: string;
  opening: string;
  /** Translated anchor wording, keyed by language code (e.g. ru). */
  opening_i18n?: Record<string, string>;
  /** Optional plain-language warm-up spoken before the anchor question in the
   * baked opener (first stage only). UI-side framing for the client — it never
   * becomes part of the anchor and is never model-generated. */
  opening_preamble?: string;
  opening_preamble_i18n?: Record<string, string>;
  probes?: Probe[];
  done_when: string[];
  /** A stage that gives rather than asks (the closing send-off). The engine
   * delivers its utterance and ends elicitation without waiting for a reply —
   * `done_when` is never evaluated, because there is no answer to check. */
  terminal?: boolean;
}

export interface InduceStep {
  id: string;
  task: string;
  model_tier: Tier;
  /** Sampling temperature for this step (extractions want ~0.2; default = provider default). */
  temperature?: number;
  output_schema: Record<string, unknown>;
  validation?: string[];
  /** Slots capture already holds this step's output per-slot — the step runs
   * only for the classic (non-slots) interview path. */
  skip_when_mechanical?: boolean;
  /** The inverse: a step that exists only to refine the mechanical draft
   * (e.g. medium classification) and has no place in the classic path. */
  only_when_mechanical?: boolean;
  /** Self-consistency: run the step n times at different temperatures and
   * keep the run whose `field` value is most frequent (ties → coldest). */
  consistency?: { n: number; field: string; temperatures?: number[] };
}

/** One input on an atomic capture card. Labels are playbook copy, translated
 * like every other playbook string. */
export interface FormFieldSpec {
  id: string;
  label: string;
  label_i18n?: Record<string, string>;
}

/** One slot of a slots-mode capture: a baked question asked in chat, whose
 * answer is stored verbatim into the entity's card. */
export interface SlotSpec {
  id: string;
  /** Baked question (empty for the first slot of the first entity — the
   * anchor asks it; and for later entities the more_prompt does). */
  prompt?: string;
  prompt_i18n?: Record<string, string>;
  /** "story": answers are classified {stores, no_more} before storing.
   * "headline": answers get the one-shot advisory verb check, and a blank
   * earns model suggestions. Absent: store any non-empty answer. */
  kind?: "story" | "headline";
  /** One-shot advisory line when a headline arrives without a verb. */
  verb_nudge?: string;
  verb_nudge_i18n?: Record<string, string>;
}

/** Atomic capture: the stage's material arrives through per-entity cards
 * instead of a judged conversation. The user's words go into the fields and
 * the fields go into the transcript verbatim — doneness is arithmetic
 * (count cards filled), never a model's verdict.
 *
 * Two modes: the default (mention → extraction → editable card) and
 * `mode: "slots"` — a fixed baked question sequence answered in chat, each
 * answer stored by a narrow call while the card fills itself beside the
 * conversation. */
export interface FormSpec {
  mode?: "slots";
  /** Slots-mode question sequence (used instead of `fields`). */
  slots?: SlotSpec[];
  /** Named entities: a mention names each one (extraction pulls the name)
   * before its slots are asked. Unset for story-shaped nodes. */
  named?: boolean;
  /** The wall: all frames stand from the session's first minute. Off for the
   * most personal node — its frames appear as stories do. */
  wall?: boolean;
  /** Italic reassurance on a waiting frame once enough is gathered
   * ("Two stories is a fine harvest."). */
  wait_note?: string;
  wait_note_i18n?: Record<string, string>;
  /** What one entity is called in the card header (e.g. "Model"). */
  entity_label: string;
  entity_label_i18n?: Record<string, string>;
  /** A single fixed-title object (the motto): the header is the bare label,
   * never "Label 1/1". */
  solo?: boolean;
  /** What the story-classifier is listening for, when the first slot is
   * story-kind ("their favorite saying or motto"). Defaults to the early
   * childhood memory. */
  story_hint?: string;
  count: number;
  /** Fewest entities the step accepts without a nudge (default: count). */
  min?: number;
  /** Asked in chat between entities ("Who else did you admire back then?"). */
  more_prompt: string;
  more_prompt_i18n?: Record<string, string>;
  /** What the extraction call is pulling names of — one line of subject
   * matter ("childhood role models; a parent is recorded separately"). */
  extract_hint?: string;
  /** Said when a message yields no name (fallback: the engine's generic line). */
  probe_prompt?: string;
  probe_prompt_i18n?: Record<string, string>;
  /** The single nudge when the user stops below min (fallback: engine's). */
  fewer_prompt?: string;
  fewer_prompt_i18n?: Record<string, string>;
  /** Legacy mention-mode field list — kept for old specs; slots supersede. */
  fields?: FormFieldSpec[];
  /** One enriching follow-up per entity, asked in chat after its card. The
   * instructions are a narrow closed-choice contract (case 1/2/3 → one short
   * question) so the smallest models carry it reliably. */
  enrich?: { instructions: string };
  /** Optional single closing field about all entities together. */
  shared?: FormFieldSpec;
}

export interface Playbook {
  id: string;
  version: string;
  kind: "conversation" | "derived";
  sector: string;
  title: string;
  purpose: string;
  /** Translated purpose text, keyed by language code (e.g. ru). User-facing
   * only — the purpose is never compiled into a model prompt. */
  purpose_i18n?: Record<string, string>;
  consumes: string[];
  invalidates: string[];
  amendable_after?: string;
  /** Unlock rule: "any" (default for derived) or "all" (default for conversation). */
  gate?: "all" | "any";
  /** The step is designed to be declinable — surfaces a visible "Skip this
   * step" affordance (the typed /skip escape works everywhere regardless). */
  skippable?: boolean;
  elicit?: {
    persona: string;
    guardrails: string[];
    stages: Stage[];
    /** Inject authorized upstream artifacts into the interviewer's context (e.g. the closing ritual). */
    share_upstream?: boolean;
    /** Atomic capture spec. Used only when the CC_FORM_CAPTURE flag is on and
     * the session surface supports cards; the stages above remain the classic
     * path and the source of truth for what the step collects. */
    form?: FormSpec;
  };
  induce?: {
    steps: InduceStep[];
  };
  confirm?: {
    present: "candidates" | "structured_review";
    choice_field?: string;
    authorize_language: string;
    /** Translated authorization sentence, keyed by language code (e.g. ru). */
    authorize_language_i18n?: Record<string, string>;
  };
  artifact?: {
    schema: Record<string, unknown>;
    render?: string;
  };
}

export interface ExchangeEntry {
  speaker: "interviewer" | "user";
  text: string;
  /** Turns from an amend conversation over a presented draft, as opposed to
   * the original interview. Lets transcripts render the amend divider.
   * "amend_withdrawn" marks a request the user took back: it stays in the
   * record, because it was said, but never feeds a recompose. */
  phase?: "amend" | "amend_withdrawn";
  /** A pencil edit of a captured slot: `text` is the new value, applied over
   * the walked slot state on replay. Never a conversational turn. */
  edit?: { n: number; slot: string };
}

export interface Artifact {
  playbook_id: string;
  playbook_version: string;
  authorized_at: string;
  /** How the content was produced. Absent on artifacts predating the field — treat as "generated".
   * "skipped": the user chose to close the step without material; content is schema-shaped and empty. */
  origin?: "manual" | "generated" | "mixed" | "skipped";
  content: Record<string, unknown>;
}
