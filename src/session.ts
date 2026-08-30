import type { Artifact, ExchangeEntry, Playbook } from "./types.ts";
import type { LlmAdapter } from "./llm.ts";
import type { Storage } from "./storage.ts";
import {
  hashStr, mechanicalDraft, playbookPurpose, runElicit, runInduce, runConfirm, skipContent,
  slotsExchange, toArtifact, walkFormExchange,
  type FormWalk, type SessionIO, type SessionLang,
} from "./engine.ts";

interface SessionState {
  exchange: ExchangeEntry[];
  stage_index: number;
  elicit_done?: boolean;
  /** The suggested object as last shown. A session that dies during review
   * re-sends exactly this on reopen — nothing the user never authorized may
   * silently recompose into different words. */
  draft?: Record<string, unknown>;
}

export type SessionOutcome = "authorized" | "aborted" | "blocked";

export async function loadUpstream(pb: Playbook, io: SessionIO, store: Storage): Promise<Record<string, unknown>> {
  const upstream: Record<string, unknown> = {};
  for (const dep of pb.consumes) {
    const raw = await store.read(`${dep}.json`);
    if (raw !== null) {
      upstream[dep] = (JSON.parse(raw) as Artifact).content;
    } else {
      io.note(`(note: upstream artifact "${dep}" not found — continuing without it)`);
    }
  }
  return upstream;
}

export async function saveArtifact(
  pb: Playbook,
  content: Record<string, unknown>,
  exchange: ExchangeEntry[],
  store: Storage,
  origin: Artifact["origin"] = "generated",
): Promise<void> {
  await store.write(`${pb.id}.json`, JSON.stringify(toArtifact(pb, content, origin), null, 2));
  if (exchange.length > 0) {
    await store.write(`${pb.id}.transcript.json`, JSON.stringify(exchange, null, 2));
  }
}

/**
 * Edit mode for an already-authorized node: present the saved artifact in the
 * review step immediately (no model call), then let the user amend it turn by
 * turn, reprocess it from sources, or re-authorize as is.
 */
export async function runReviewSession(
  pb: Playbook,
  llm: LlmAdapter,
  io: SessionIO,
  opts: { store: Storage; lang?: SessionLang },
): Promise<SessionOutcome> {
  const store = opts.store;
  const artRaw = await store.read(`${pb.id}.json`);
  if (artRaw === null) {
    io.say("Nothing has been settled for this step yet.");
    return "blocked";
  }
  const upstream = await loadUpstream(pb, io, store);

  const transcriptRaw = await store.read(`${pb.id}.transcript.json`);
  const exchange: ExchangeEntry[] = transcriptRaw !== null ? (JSON.parse(transcriptRaw) as ExchangeEntry[]) : [];

  const content = (JSON.parse(artRaw) as Artifact).content;
  // Candidate-style nodes store only the chosen wording — surface it as the draft.
  const field = pb.confirm?.choice_field;
  const draft: Record<string, unknown> =
    pb.confirm?.present === "candidates" && field && typeof content[field] === "string"
      ? { ...content, candidates: [content[field]] }
      : { ...content };

  // An amend conversation is written down as it happens. It used to reach
  // disk only on authorization, so a client who talked a change through and
  // then walked away came back to a record that ended at the interview.
  const persist = (ex: ExchangeEntry[]) => {
    void store.write(`${pb.id}.transcript.json`, JSON.stringify(ex, null, 2));
  };
  // A slots-captured node re-derives its mechanical entities from the
  // transcript, so a reprocess/amend can never re-attribute the slot answers.
  const mech = slotsExchange(pb, exchange, opts.lang)
    ? mechanicalDraft(pb, await walkFormExchange(pb, llm, exchange, opts.lang))
    : null;
  const authorized = await runConfirm(
    pb, draft, io,
    (feedback, prior) => runInduce(pb, llm, exchange, upstream, io, feedback, opts.lang, prior, mech),
    { existingFirst: true, llm, lang: opts.lang, exchange, upstream, persist },
  );

  await saveArtifact(pb, authorized, exchange, store);
  io.say(`Artifact authorized and saved (${pb.id}).`);
  if (pb.invalidates.length > 0) {
    io.note(`(in the full app this would mark stale: ${pb.invalidates.join(", ")})`);
  }
  return "authorized";
}

/** Full node lifecycle: resume offer → elicit → induce → confirm → save. UI-agnostic. */
export async function runPlaybookSession(
  pb: Playbook,
  llm: LlmAdapter,
  baseIO: SessionIO,
  opts: { store: Storage; header?: boolean; lang?: SessionLang; autoResume?: boolean },
): Promise<SessionOutcome> {
  const store = opts.store;
  const sessionPath = `${pb.id}.session.json`;

  const io: SessionIO = {
    ...baseIO,
    onTurn: (exchange, stageIndex) => {
      void store.write(
        sessionPath,
        JSON.stringify({ exchange, stage_index: stageIndex } satisfies SessionState, null, 2),
      );
      baseIO.onTurn?.(exchange, stageIndex);
    },
  };

  if (opts.header !== false) {
    io.say(`━━━ ${pb.title} ━━━`);
    io.say(`What happens in this step (shown in full, always):\n${playbookPurpose(pb, opts.lang)}`);
  }

  const upstream = await loadUpstream(pb, io, store);

  let exchange: ExchangeEntry[] = [];
  let interviewSkipped = false;
  let savedDraft: Record<string, unknown> | undefined;
  let formWalk: FormWalk | null = null;

  if (pb.elicit) {
    let resume: SessionState | undefined;
    const savedRaw = await store.read(sessionPath);
    if (savedRaw !== null) {
      const saved = JSON.parse(savedRaw) as SessionState;
      if (saved.exchange.length > 0) {
        if (opts.autoResume) {
          resume = saved;
        } else {
          const answer = (
            await io.ask(`a saved conversation (${saved.exchange.length} entries) exists — (r)esume it or (s)tart over`)
          ).trim().toLowerCase();
          if (answer.startsWith("r")) resume = saved;
        }
      }
    }

    if (resume?.elicit_done) {
      exchange = resume.exchange;
      savedDraft = resume.draft; // the object as last shown, if review had begun
      io.note("(the conversation was already finished — going straight to the draft)");
      if (slotsExchange(pb, exchange, opts.lang)) {
        formWalk = await walkFormExchange(pb, llm, exchange, opts.lang);
      }
    } else {
      const elicited = await runElicit(
        pb, llm, io,
        resume ? { exchange: resume.exchange, stageIndex: resume.stage_index } : undefined,
        opts.lang,
        upstream,
      );
      if (elicited.aborted) {
        io.note("(nothing settled yet — your progress is saved; open this step again to pick up where you left off)");
        return "aborted";
      }
      exchange = elicited.exchange;
      interviewSkipped = elicited.skipped === true;
      formWalk = elicited.formWalk ?? null;
      if (elicited.simulated) {
        // /simulateAuthorize testing backdoor: instant close, no review.
        await saveArtifact(pb, skipContent(pb), exchange, store, "skipped");
        await store.remove(sessionPath);
        io.say(`Simulated authorize — node closed empty (${pb.id}).`);
        return "authorized";
      }
      await store.write(
        sessionPath,
        JSON.stringify(
          { exchange, stage_index: pb.elicit.stages.length, elicit_done: true } satisfies SessionState,
          null, 2,
        ),
      );
      // Prefix is load-bearing: public/app.js localizeNote() matches on it.
      io.note("(that's everything — putting it together…)");
    }
  } else {
    const present = pb.consumes.filter((d) => d in upstream);
    if (present.length === 0 && pb.consumes.length > 0) {
      io.say(`This step builds on earlier ones (${pb.consumes.join(", ")}) and none of them are done yet. Start with those.`);
      return "blocked";
    }
    io.note("(no conversation here — this one composes itself from the steps you've approved)");
    // A prefetched draft (composed the moment its sources authorized)
    // presents instantly — but only while its upstream fingerprint matches;
    // an amended source discards it and composes fresh.
    const pre = await store.read(`${pb.id}.prefetch.json`);
    if (pre !== null) {
      try {
        const parsed = JSON.parse(pre) as { upstream_hash?: string; draft?: Record<string, unknown> };
        if (parsed.draft && parsed.upstream_hash === hashStr(JSON.stringify(upstream))) savedDraft = parsed.draft;
        else await store.remove(`${pb.id}.prefetch.json`);
      } catch { await store.remove(`${pb.id}.prefetch.json`); }
    }
  }

  // A skipped interview closes gracefully: no induction over an empty
  // transcript (its schemas demand material that doesn't exist) — a
  // schema-shaped empty artifact is offered for authorization, and the
  // button says what it does: skip this step. The elicit run signals it
  // (checker-verified: no stage done, no satisfied evidence); the fallback
  // covers resumed sessions that were saved before this signal existed.
  const skipped = interviewSkipped || (pb.elicit &&
    !exchange.some((e) => e.speaker === "user" && e.text.trim() && !e.text.trim().startsWith("/")));
  if (skipped) {
    io.note(opts.lang?.code === "ru"
      ? "(шаг закрывается пустым — подтверди, чтобы продолжить путь)"
      : "(this step closes empty — confirm to keep going)");
    const empty = skipContent(pb);
    const authorized = await runConfirm(pb, empty, io, async () => empty, {
      lang: opts.lang, exchange, skipMode: true,
    });
    await saveArtifact(pb, authorized, exchange, store, "skipped");
    await store.remove(sessionPath);
    io.say(`Step skipped and closed (${pb.id}).`);
    return "authorized";
  }

  // The suggested object is re-SENT on reopen, never recomposed: a death
  // during review must bring back the exact words the user was reading.
  let lastDraft: Record<string, unknown> | undefined = savedDraft;
  const writeSession = (ex: ExchangeEntry[]) => {
    void store.write(
      sessionPath,
      JSON.stringify(
        {
          exchange: ex, stage_index: pb.elicit?.stages.length ?? 0,
          elicit_done: true, ...(lastDraft ? { draft: lastDraft } : {}),
        } satisfies SessionState,
        null, 2,
      ),
    );
  };
  // The mechanical entity draft (slots runs): assembled from the captured
  // slots, never re-derived — the induce only adds pattern material over it.
  const mech = formWalk ? mechanicalDraft(pb, formWalk) : null;
  const draft = lastDraft
    ?? await runInduce(pb, llm, exchange, upstream, io, undefined, opts.lang, undefined, mech);
  if (!lastDraft) {
    lastDraft = draft;
    writeSession(exchange); // composed — from here on, reopening re-sends this
  }
  const authorized = await runConfirm(
    pb, draft, io,
    (feedback, prior) => runInduce(pb, llm, exchange, upstream, io, feedback, opts.lang, prior, mech),
    {
      llm, lang: opts.lang, exchange, upstream, persist: writeSession,
      persistDraft: (d) => { lastDraft = d; writeSession(exchange); },
    },
  );

  await saveArtifact(pb, authorized, exchange, store);
  await store.remove(sessionPath);
  if (await store.exists(`${pb.id}.prefetch.json`)) await store.remove(`${pb.id}.prefetch.json`);

  io.say(`Artifact authorized and saved (${pb.id}).`);
  if (pb.invalidates.length > 0) {
    io.note(`(in the full app this would mark stale: ${pb.invalidates.join(", ")})`);
  }
  return "authorized";
}
