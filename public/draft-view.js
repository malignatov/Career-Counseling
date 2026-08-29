/**
 * Human rendering of a structured draft — never raw JSON. Shared by every
 * review surface: the practitioner modal, the braid session card, the woven
 * passage, and the mobile sheet.
 *
 * What the client reads at the end of a step is not a form: it is the page
 * about them. One column of cards, a person to a card, their own words as
 * chips and quoted lines, and the pattern under the names in its own sage
 * card. The traversal, the verbatim trichotomy and HIDDEN_KEYS are unchanged
 * from the field dump this replaces — the shape around them is not.
 *
 * The heading tells the client what belongs to whom. A tester lost an
 * afternoon to an earlier version where role models and guides both rendered
 * as titled blocks with no heading between them, and the artifact-wide traits
 * underneath looked like they belonged to whoever happened to be last.
 */

export const HIDDEN_KEYS = new Set([
  "_verbatim_warnings", "candidates",
  "named_order", "spoken_order", "first_mentioned_rank", "order",
]);

/* Any list of titled things — role models, media, stories, recollections,
 * portrait movements, plan directions — reads as one card per entity: big
 * serif name, then their material. Titles must never get lost in a field dump. */
const TITLE_KEYS = ["name", "title", "headline", "trait"];

/* Inside a person, their material in the order the interview gathered it:
 * who they were first, then how the client is like them, then unlike them. */
const ENTITY_SECTIONS = [
  ["similarities", "rm_similarities"],
  ["differences", "rm_differences"],
];

/** Two-tone section headings, per playbook and field. Anything unlisted falls
 *  back to the field's own name, in ink, with no trailing phrase. */
const SECTION_COPY = {
  role_models: { models: ["models_heading", "models_heading_soft"] },
  favorite_media: { media: ["media_heading", "media_heading_soft"] },
  // The code stays visible — transparency — but framed as what it is: a
  // practitioner's filing key, not a verdict the client must evaluate.
  preferred_settings: { riasec: ["riasec_heading", "riasec_heading_soft"] },
};

/** The salience pass: artifact-wide, so it reads as its own section. */
const PATTERN_FIELDS = ["primacy_trait", "repeated_traits"];

/**
 * Fields that repeat what the review already shows, or restate words the
 * client authorized in EARLIER nodes — folded by default. The rule that
 * makes this safe (and killed the general fold): only old decisions may
 * collapse. The node's own new text never does. Verified for the portrait:
 * every movement text appears verbatim inside full_portrait, and key_quotes
 * are upstream echoes.
 */
const ECHO_FIELDS = { life_portrait: new Set(["movements", "key_quotes"]) };

/** Declared fields whose emptiness is worth saying out loud. */
const EMPTY_COPY = { guides: "empty_guides", shared_by_all: "empty_shared" };

function entityTitle(v) {
  for (const k of TITLE_KEYS) {
    if (typeof v[k] === "string" && v[k].trim()) return k;
  }
  return null;
}

export function isEntityList(value) {
  return Array.isArray(value) && value.length > 0
    && value.every((v) => v && typeof v === "object" && !Array.isArray(v))
    && value.some((v) => entityTitle(v) !== null);
}

/** A field name as a person would say it, when the playbook has no label. */
const humanize = (key) => key.replaceAll("_", " ");

/**
 * The playbook's declared field order, when the review carries it. A composer
 * emits its JSON keys in whatever order it likes, and the client should not
 * meet the guides before the people the step is actually about.
 */
function ordered(obj, order) {
  const entries = Object.entries(obj);
  if (!Array.isArray(order) || order.length === 0) return entries;
  const rank = new Map(order.map((k, i) => [k, i]));
  const at = (k) => (rank.has(k) ? rank.get(k) : order.length);
  return entries
    .map((e, i) => [e, i])
    .sort((a, b) => at(a[0][0]) - at(b[0][0]) || a[1] - b[1])
    .map(([e]) => e);
}

/** Descriptor entries as plain strings, in the order they were spoken. */
function descriptorTexts(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((it, i) => (typeof it === "string"
      ? { text: it, at: i }
      : { text: it?.text, at: typeof it?.spoken_order === "number" ? it.spoken_order : i }))
    .filter((d) => typeof d.text === "string" && d.text.trim())
    .sort((a, b) => a.at - b.at)
    .map((d) => d.text);
}

export function makeRenderer(ctx) {
  const { esc, t, markVerbatim } = ctx;

  /* Verbatim trichotomy: verified user words are the DEFAULT look — <mark>
   * survives for tooling but carries no highlight. A string the composer
   * offered as a quote that verification could not find in the user's words
   * wears the paraphrase tag, and nothing else. */
  function flagged(value, quotes, warnings) {
    const marked = markVerbatim(value, quotes);
    if (warnings?.includes(value)) {
      return `<span class="assumed">${marked}</span><span class="assumed-tag">${esc(t("assumed_tag"))}</span>`;
    }
    return marked;
  }

  const assumedTag = () => `<span class="assumed-tag">${esc(t("assumed_tag"))}</span>`;

  /**
   * The client's own words, in guillemets. The chrome is the marks alone —
   * what sits between them is the artifact string, character for character —
   * so the paraphrase tag hangs OUTSIDE the closing mark, never inside the
   * quote it is commenting on.
   */
  function quotedText(text, quotes, warnings) {
    const inner = markVerbatim(text, quotes);
    const assumed = warnings?.includes(text);
    return `<span class="dr-gm">«</span><span class="${assumed ? "assumed" : ""}">${inner}</span>`
      + `<span class="dr-gm">»</span>${assumed ? assumedTag() : ""}`;
  }

  const quoted = (text, quotes, warnings, cls = "rm-item") =>
    `<div class="${cls}">${quotedText(text, quotes, warnings)}</div>`;

  function renderValue(value, quotes, warnings) {
    if (value === null || value === undefined || value === "") return "";
    if (typeof value === "string") return `<div class="field-value">${flagged(value, quotes, warnings)}</div>`;
    if (typeof value === "number" || typeof value === "boolean") {
      return `<div class="field-value">${esc(String(value))}</div>`;
    }
    if (Array.isArray(value)) {
      if (value.length === 0) return "";
      if (isEntityList(value)) return renderEntityBlocks(value, quotes, warnings, {});
      if (value.every((v) => typeof v === "string")) {
        return `<ul>${value.map((v) => `<li>${flagged(v, quotes, warnings)}</li>`).join("")}</ul>`;
      }
      return value.map((v) => `<div class="sub-card">${renderValue(v, quotes, warnings)}</div>`).join("");
    }
    if (typeof value === "object") return renderNested(value, quotes, warnings);
    return "";
  }

  /** Nested objects stay plain — a draft must not become boxes inside boxes. */
  function renderNested(obj, quotes, warnings) {
    const parts = [];
    for (const [key, value] of Object.entries(obj)) {
      if (HIDDEN_KEYS.has(key)) continue;
      const body = renderValue(value, quotes, warnings);
      if (body) parts.push(`<div class="field-label">${esc(humanize(key))}</div>${body}`);
    }
    return parts.join("");
  }

  /**
   * One card per person: who they are, the words used about them as chips,
   * then how the client is like and unlike them.
   *
   * `field` and `primacy` are what make the card specific — the eyebrow can
   * only say "Model 2" where the playbook is actually listing models, and the
   * primacy chip is found by matching the trait STRING on the first-named
   * model, never by position.
   */
  function renderEntityBlocks(list, quotes, warnings, { field, primacy } = {}) {
    return list.map((m) => {
      const titleKey = entityTitle(m);
      const isTrait = titleKey === "trait";
      const parts = [];

      const eyebrow = entityEyebrow(m, field);
      if (eyebrow) parts.push(`<div class="dr-eyebrow">${eyebrow}</div>`);
      if (titleKey) parts.push(`<div class="rm-name">${flagged(m[titleKey], quotes, warnings)}</div>`);

      // Short scalar facts that the eyebrow did not already take (a headline's
      // verb, say) sit under the name; long prose falls through below.
      const rest = [];
      for (const [k, v] of Object.entries(m)) {
        if (k === titleKey || HIDDEN_KEYS.has(k) || (k === "relationship" && eyebrow)) continue;
        if (typeof v === "string" && v.trim() && v.length <= 90) {
          parts.push(`<div class="rm-rel">${flagged(v, quotes, warnings)}</div>`);
        } else rest.push([k, v]);
      }

      const chips = descriptorTexts(m.descriptors);
      if (chips.length > 0) {
        const first = m.named_order === 1 && typeof primacy === "string" && primacy.trim();
        parts.push(`<div class="rm-chips">${chips.map((text) => {
          // The primacy chip is found by its TEXT on the first-named model —
          // never by position, which drifts the moment an amend reorders them.
          const sage = first && text === primacy ? " is-primacy" : "";
          return `<span class="rm-chip${sage}">${quotedText(text, quotes, warnings)}</span>`;
        }).join("")}</div>`);
      }

      const duo = [];
      for (const [key, label] of ENTITY_SECTIONS) {
        const items = descriptorTexts(m[key]);
        if (!items.length) continue;
        duo.push(`<div class="dr-rowlab">${esc(t(label))}</div><div class="dr-rowval">${
          items.map((it) => quoted(it, quotes, warnings, "dr-line")).join("")}</div>`);
      }
      if (duo.length > 0) parts.push(`<div class="dr-rule"></div><div class="rm-duo">${duo.join("")}</div>`);

      for (const [k, v] of rest) {
        if (k === "descriptors" || ENTITY_SECTIONS.some(([f]) => f === k)) continue;
        if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string")) {
          parts.push(`<div class="rm-sec">${esc(humanize(k))}</div>${
            v.map((it) => quoted(it, quotes, warnings)).join("")}`);
          continue;
        }
        const rendered = renderValue(v, quotes, warnings);
        if (rendered) parts.push(`<div class="rm-sec">${esc(humanize(k))}</div>${rendered}`);
      }
      return `<div class="rm-block dr-card${isTrait ? " rm-trait" : ""}">${parts.join("")}</div>`;
    }).join("");
  }

  /** "Model 2 · Named first", or a guide with the relationship the client gave. */
  function entityEyebrow(m, field) {
    if (typeof m.relationship === "string" && m.relationship.trim()) {
      return `${esc(t("entity_guide"))} · ${esc(m.relationship)}`;
    }
    if (field !== "models" || typeof m.named_order !== "number") return "";
    return esc(t("entity_model", m.named_order)) + (m.named_order === 1 ? ` · ${esc(t("named_first"))}` : "");
  }

  /** The salience pass, in its own voice: what was said first, what repeated. */
  function renderPattern(content, quotes, warnings) {
    const cards = [];
    const first = content.primacy_trait;
    if (typeof first === "string" && first.trim()) {
      cards.push(`<div class="dr-card dr-sage">`
        + `<div class="dr-eyebrow">${esc(t("salience_first"))}</div>`
        + `<div class="dr-first">${quotedText(first, quotes, warnings)}</div>`
        + `<div class="dr-first-note">${esc(t("salience_first_note"))}</div></div>`);
    }
    for (const item of content.repeated_traits ?? []) {
      if (!item || typeof item !== "object") continue;
      const echoes = descriptorTexts(item.echoes);
      if (!echoes.length && !item.trait) continue;
      // The trait name is the composer's phrasing, so it wears no guillemets;
      // every echo beneath it is the client's, so every echo does.
      cards.push(`<div class="dr-card dr-repeat">`
        + (item.trait ? `<div class="dr-trait">${esc(item.trait)}</div>` : "")
        + echoes.map((e) => quoted(e, quotes, warnings, "dr-echo")).join("")
        + `</div>`);
    }
    if (cards.length === 0) return "";
    return section(["pattern_heading", "pattern_heading_soft"], null, cards.join(""));
  }

  /** A two-tone headline over its cards: the statement, then the quiet half. */
  function section(copy, fallbackKey, body) {
    const head = copy
      ? `${esc(t(copy[0]))} <span class="dr-soft">${esc(t(copy[1]))}</span>`
      : esc(humanize(fallbackKey));
    return `<section class="dv-sec"><h3 class="field-label">${head}</h3>${body}</section>`;
  }

  /** Fields the playbook declares but the client never filled — said plainly
   *  rather than silently dropped, so nothing looks like it went missing. */
  function emptyNote(content, order) {
    if (!Array.isArray(order)) return "";
    const notes = [];
    for (const key of order) {
      if (!(key in EMPTY_COPY)) continue;
      const v = content[key];
      const empty = v === null || v === undefined || v === ""
        || (Array.isArray(v) && v.length === 0);
      if (empty) notes.push(esc(t(EMPTY_COPY[key])));
    }
    return notes.length ? `<div class="dr-empty">${notes.join(" · ")}</div>` : "";
  }

  /**
   * The readout. Every top-level field becomes a titled section of cards; the
   * salience fields are gathered into the pattern section after the people,
   * because they are about all of them and about none of them in particular.
   */


  /** Role models read back as museum wall labels (design: state 17) — the
   * name in the display cut, admired qualities verbatim as the label text,
   * the method's alike/unlike pair beneath a single hairline. Same fields as
   * the person card it replaces; guides wear the same label with their
   * relationship as the origin line. */
  function renderGalleryLabels(models, guides, quotes, warnings, obj) {
    const kv = (label, items) => (items ?? [])
      .filter((x) => typeof x === "string" && x.trim())
      .map((x) => `<p class="br7-gal-kv"><b>${esc(label)}</b><span>${quotedText(x, quotes, warnings)}</span></p>`) 
      .join("");
    const card = (m, i, total, guide) => {
      const adm = descriptorTexts(guide ? m.descriptors : m.descriptors)
        .map((d) => quotedText(d, quotes, warnings)).join(" · ");
      const origin = guide && m.relationship
        ? `<p class="br7-gal-origin">— ${esc(m.relationship)}</p>` : "";
      // named_order, not array index: a live card mid-capture arrives alone,
      // and its position in the flow is the fact worth printing.
      const ord = m.named_order ?? i + 1;
      const foot = guide ? esc(t("entity_guide")) : esc(t("entity_model", ord))
        + (ord === 1 ? ` · ${esc(t("named_first"))}` : "");
      return `<div class="br7-news-card br7-gal">`
        + `<h3 class="br7-gal-name">${esc(m.name ?? "")}</h3>${origin}`
        + `<div class="br7-gal-rule"></div>`
        + (adm ? `<p class="br7-gal-adm">${adm}</p>` : "")
        + `<div class="br7-gal-pair">${kv(t("rm_similarities"), m.similarities)}${kv(t("rm_differences"), m.differences)}</div>`
        + `<div class="br7-news-foot"><span>${foot}</span>`
        + `<span class="br7-news-auth">✓ ${esc(t("models_heading_soft"))}</span></div></div>`;
    };
    const sorted = [...models].sort((a, b) => (a.named_order ?? 0) - (b.named_order ?? 0));
    const parts = sorted.map((m, i) => card(m, i, sorted.length, false));
    for (const g of guides ?? []) parts.push(card(g, 0, 0, true));
    return `<div class="br7-news-record">${parts.join("")}</div>`;
  }

  /** Favorite media as library catalog cards (design: state 18) — title and
   * KIND on one line, attractions written on the card's ruled lines. */
  function renderCatalogCards(media, quotes, warnings, total) {
    const sorted = [...media].sort((a, b) => (a.named_order ?? 0) - (b.named_order ?? 0));
    const cards = sorted.map((m, i) => {
      const ord = m.named_order ?? i + 1;
      const notes = (m.attractions ?? [])
        .filter((x) => typeof x === "string" && x.trim())
        .map((x) => `<p class="br7-cat-note">${quotedText(x, quotes, warnings)}</p>`) 
        .join("");
      return `<div class="br7-news-card br7-cat">`
        + `<div class="br7-cat-head"><h3 class="br7-cat-title">${esc(m.title ?? "")}</h3>`
        + (m.medium ? `<span class="br7-cat-kind">${esc(String(m.medium))}</span>` : "") + `</div>`
        + `<div class="br7-cat-rule"></div>${notes}`
        + `<div class="br7-news-foot"><span>${esc(t("media_foot", ord, total ?? sorted.length))}</span>`
        + `<span class="br7-news-auth">✓ ${esc(t("models_heading_soft"))}</span></div></div>`;
    });
    return `<div class="br7-news-record">${cards.join("")}</div>`;
  }

  /** Early recollections read back as their clippings — the authorized
   * artifact's load-bearing phrases as the body, the client's headline on
   * top. Abstract form: single column, no drop cap — the phrases are an
   * extract, not the full telling. */
  function renderClippings(obj, quotes) {
    const list = [...obj.recollections].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const items = list.map((r, i) => {
      const phrases = (r.scene_phrases ?? []).map((ph) => `<p>${markVerbatim(ph, quotes)}</p>`).join("");
      const storyParas = typeof r.story === "string" && r.story.trim()
        ? r.story.split(/\n{2,}|\n/).map((x) => x.trim()).filter(Boolean)
          .map((x) => `<p>${markVerbatim(x, quotes)}</p>`).join("")
        : "";
      // The full telling, collapsed when long: the phrases stay the visible
      // abstract and the whole story unfolds beneath them.
      const LONG = 380;
      let paras;
      let abstract = true;
      if (storyParas && (r.story ?? "").length <= LONG) { paras = storyParas; abstract = false; }
      else if (storyParas) {
        paras = phrases
          + `<details class="br7-news-fold"><summary>${esc(t("er_full_story"))}</summary>${storyParas}</details>`;
      } else paras = phrases;
      const feeling = r.feeling ? `<p class="br7-news-date">— ${markVerbatim(r.feeling, quotes)}</p>` : "";
      const hl = r.headline
        ? `<h3 class="br7-news-hl">${esc(r.headline)}</h3>`
        : `<h3 class="br7-news-hl is-pending">${esc(t("er_clip_foot", i + 1, list.length))}</h3>`;
      return `<article class="br7-news-clip${abstract ? " is-abstract" : ""}"${abstract ? "" : " data-frozen=\"\""}>${hl}${feeling}`
        + `<div class="br7-news-oxford"></div><div class="br7-news-body">${paras}</div>`
        + `<div class="br7-news-foot"><span>${esc(t("er_clip_foot", i + 1, list.length))}</span>`
        + `<span class="br7-news-auth">✓ ${esc(t("models_heading_soft"))}</span></div></article>`;
    });
    return `<div class="br7-news-record">${items.join("")}</div>`;
  }

  function renderFields(obj, quotes, warnings, opts = {}) {
    const { order, playbook } = opts;
    const copyFor = SECTION_COPY[playbook] ?? {};
    const echoes = ECHO_FIELDS[playbook];
    const parts = [];
    const echoed = [];
    let hasPattern = false;

    for (const [key, value] of ordered(obj, order)) {
      if (HIDDEN_KEYS.has(key)) continue;
      if (playbook === "early_recollections" && key === "recollections" && Array.isArray(value)) {
        parts.push(renderClippings(obj, quotes));
        continue;
      }
      if (playbook === "role_models" && key === "models" && Array.isArray(value)) {
        parts.push(renderGalleryLabels(value, obj.guides, quotes, warnings, obj));
        continue;
      }
      if (playbook === "role_models" && key === "guides") continue; // folded into the labels
      if (playbook === "favorite_media" && key === "media" && Array.isArray(value)) {
        parts.push(renderCatalogCards(value, quotes, warnings, opts.total));
        continue;
      }
      if (PATTERN_FIELDS.includes(key)) { hasPattern = true; continue; }
      const body = isEntityList(value)
        ? renderEntityBlocks(value, quotes, warnings, { field: key, primacy: obj.primacy_trait })
        : wrapCard(renderValue(value, quotes, warnings));
      if (!body) continue;
      (echoes?.has(key) ? echoed : parts).push(section(copyFor[key], key, body));
    }
    if (hasPattern) parts.push(renderPattern(obj, quotes, warnings));
    // The fold line sits at the TOP, worded as provenance — an invitation to
    // look underneath, never a verdict on the artifact. The node's own text
    // stays open below it. Native <details>, so every surface — review card,
    // woven passage, mobile sheet — gets the toggle for free.
    if (echoed.length) {
      parts.unshift(`<details class="dr-echoes"><summary>${esc(t("review_echoes"))}</summary>${echoed.join("")}</details>`);
    }
    parts.push(emptyNote(obj, order));
    return parts.join("");
  }

  /** Loose values still read as a card — the column has one material. */
  const wrapCard = (body) => (body ? `<div class="dr-card">${body}</div>` : "");

  return renderFields;
}

/**
 * Atomic-capture replay: a transcript written by the form path carries a
 * marker entry (`[Model 1/3] Name — labels…`) followed by question/answer
 * pairs (`Name — label` / value), and possibly later "(updated) Name — label"
 * pairs after an Add-more. On reopen those read as raw plumbing — this folds
 * each capture back into a card descriptor `{ card: { heading, title,
 * fields: [{label, value}] } }` and leaves every real conversation entry
 * (mentions, mirror lines, guide notes, probes) untouched. Pure function —
 * every surface renders the descriptors in its own idiom.
 */
const CAPTURE_MARKER = /^\[([^\]]+ \d+\/\d+)\] (.+?) — /;
const UPDATED_PAIR = /^\([^)]*\)\s+(.+?) — (.+)$/s;

export function collapseFormCaptures(entries) {
  const out = [];
  const byName = new Map();
  let i = 0;
  while (i < entries.length) {
    const e = entries[i];
    if (e.speaker === "interviewer") {
      const m = CAPTURE_MARKER.exec(e.text);
      if (m) {
        const name = m[2];
        const fields = [];
        let j = i + 1;
        for (;;) {
          const q = entries[j];
          const a = entries[j + 1];
          if (!q || !a || q.speaker !== "interviewer" || a.speaker !== "user") break;
          if (!q.text.startsWith(`${name} — `)) break;
          fields.push({ label: q.text.slice(name.length + 3), value: a.text });
          j += 2;
        }
        if (fields.length > 0) {
          const nm = /(\d+)\/(\d+)/.exec(m[1]);
          const card = { heading: m[1], title: name, fields, n: nm ? Number(nm[1]) : 1, count: nm ? Number(nm[2]) : 1 };
          byName.set(name, card);
          out.push({ card });
          i = j;
          continue;
        }
        // A marker with no submitted pairs (session died mid-card): the live
        // reconnect will re-issue the card — nothing worth rendering here.
        i++;
        continue;
      }
      const u = UPDATED_PAIR.exec(e.text);
      const a = entries[i + 1];
      if (u && a?.speaker === "user" && byName.has(u[1])) {
        const card = byName.get(u[1]);
        const f = card.fields.find((x) => x.label === u[2]);
        if (f) f.value = a.text;
        else card.fields.push({ label: u[2], value: a.text });
        i += 2;
        continue;
      }
    }
    out.push(e);
    i++;
  }
  return out;
}
