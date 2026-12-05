const KEY = "when-labels-matter.review.v1";
const comparison = typeof module !== "undefined" ? require("./comparison.js") : window.answerComparison;
const defaultFilters = () => ({ domain: "all", question: "any", answerable: "any", model: "all",
  blur: false, framing: false, rotation: false, exposure: false, obstruction: false,
  text: false, needsReview: false, audit: false, comparison: "any", responseMode: "any", search: "" });
const state = { data: null, records: [], current: 0, view: "story", reviews: {}, message: "",
  filters: defaultFilters(), limit: 50, patternMetric: "no_exact", patternGroup: "blur", patternPage: 0 };

function el(tag, className, content) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (content !== undefined) item.textContent = String(content);
  return item;
}
const id = name => document.getElementById(name);
const clear = target => target.replaceChildren();
const sourceNames = { food_subset: "Food subset", medication_product: "Medication product" };
const normal = text => String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
const reviewed = record => !!(state.reviews[record.image]?.sufficiency && state.reviews[record.image]?.next_step);
const imageURL = record => record.image_url || `images/${record.image}`;

function datasetSignature() {
  return `${state.data.summary.unique_images}:${state.records[0].image}:${state.records.at(-1).image}`;
}

function saveReviews() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ schema_version: 1, dataset: datasetSignature(), reviews: state.reviews }));
    state.message = "Saved in this browser. Export a copy to keep your notes.";
  } catch (error) { state.message = `Browser storage unavailable: ${error.message}`; }
  renderTraceStatus();
}

function loadReviews() {
  try {
    const stored = localStorage.getItem(KEY); if (!stored) return;
    const file = JSON.parse(stored);
    if (file.schema_version !== 1 || file.dataset !== datasetSignature() || !file.reviews || typeof file.reviews !== "object")
      throw new Error("saved reviews belong to a different dataset");
    state.reviews = file.reviews;
  } catch (error) { state.message = `Saved reviews could not be loaded: ${error.message}`; }
}

function downloadJSON(name, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = el("a"); link.href = url; link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadComparisonCSV() {
  const columns = ["image", "audit_order", "food_subset", "medication_product", "answerable", "blur_votes", "framing_votes",
    "text_detected", "top_crowd_exact_count", "question_need", "open_exact_status", "open_exact_count",
    "open_reviewed_meaning", "closed_exact_status", "closed_exact_count", "closed_reviewed_meaning",
    "model_pair_exact_status", "model_pair_reviewed_meaning"];
  const rows = state.records.filter(record => record.question).map(record => {
    const open = comparison.exactComparison(record, "open");
    const closed = comparison.exactComparison(record, "closed");
    return [record.image, record.audit_order ?? "", record.memberships.includes("food_subset"), record.memberships.includes("medication_product"),
      record.answerable, record.quality_votes?.BLR ?? "", record.quality_votes?.FRM ?? "",
      record.text_detected ?? "", Math.max(0, ...comparison.crowdCounts(record.answers).values()),
      state.reviews[record.image]?.question_need || "", open.status, open.count ?? "",
      state.reviews[record.image]?.models?.open?.crowd_agreement || "", closed.status, closed.count ?? "",
      state.reviews[record.image]?.models?.closed?.crowd_agreement || "",
      comparison.modelPairComparison(record).status, state.reviews[record.image]?.model_pair_agreement || ""];
  });
  const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const csv = [columns, ...rows].map(row => row.map(quote).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = el("a"); link.href = url; link.download = "what-the-ai-saw-comparisons.csv";
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function setView(view) {
  state.view = view;
  for (const section of document.querySelectorAll(".view")) section.hidden = section.id !== view;
  for (const tab of document.querySelectorAll(".tab")) {
    const active = tab.dataset.view === view;
    tab.classList.toggle("active", active);
    if (active) tab.setAttribute("aria-current", "page"); else tab.removeAttribute("aria-current");
  }
  history.replaceState(null, "", `#${view}`);
  if (view === "collection") renderCollection();
}

function stats() {
  const target = id("hero-stats"); clear(target);
  const s = state.data.summary;
  const unanswerable = state.records.filter(record => record.question && record.answerable === 0).length;
  for (const [number, text] of [[s.unique_images, "product photographs"], [s.with_vqa, "real questions"],
    [unanswerable, "source-labeled unanswerable"], [s.audit_cases, "cases in the review set"]]) {
    const card = el("div", "hero-stat"); card.append(el("strong", "", number), el("span", "", text)); target.append(card);
  }
}

function openCollectionWith(overrides) {
  state.filters = { ...defaultFilters(), ...overrides };
  state.limit = 50;
  setView("collection");
  id("collection-title").scrollIntoView({ block: "start", behavior: "smooth" });
}

function renderStory() {
  const record = state.records.find(item => item.image === "VizWiz_train_00000072.jpg") ||
    state.records.find(item => item.question && item.models?.open && item.models?.closed);
  if (record) {
    const photo = id("story-photo"); photo.src = imageURL(record);
    const caption = record.captions?.find(item => !item.is_rejected && !item.is_precanned)?.caption;
    photo.alt = caption ? `Source photograph. Human caption: ${caption}` : `Source photograph ${record.image}`;
    id("story-question").textContent = record.question;
    const [answer, count] = answerGroups(record.answers)[0] || ["No crowd answer", 0];
    id("story-human").textContent = `${count} of ${record.answers.length} crowd answers: “${answer}”. Source answerability label: ${record.answerable ? "answerable" : "unanswerable"}.`;
    id("story-open").textContent = record.models?.open?.answer?.text || "No recorded answer";
    id("story-closed").textContent = record.models?.closed?.answer?.text || "No recorded answer";
    id("story-open-description").textContent = record.models?.open?.description?.text || "No recorded description";
    id("story-closed-description").textContent = record.models?.closed?.description?.text || "No recorded description";
    id("story-inspect").addEventListener("click", () => {
      goTo(state.records.indexOf(record)); setView("trace");
      id("trace-title").scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }
  const questions = state.records.filter(item => item.question);
  const quality = questions.filter(item => item.quality_votes);
  const lenses = [
    { number: quality.filter(item => item.quality_votes.BLR >= 3).length, title: "Blur",
      text: "At least three of five workers flagged blur.", filter: { blur: true }, denominator: quality.length, tone: "amber" },
    { number: quality.filter(item => item.quality_votes.FRM >= 3).length, title: "Framing",
      text: "At least three flagged framing.", filter: { framing: true }, denominator: quality.length, tone: "blue" },
    { number: quality.filter(item => item.quality_votes.ROT >= 3).length, title: "Rotation",
      text: "At least three flagged rotation.", filter: { rotation: true }, denominator: quality.length, tone: "teal" },
  ];
  const target = id("story-lenses"); clear(target);
  for (const lens of lenses) {
    const card = el("button", `lens-card ${lens.tone}`); card.type = "button";
    card.append(el("span", "lens-kicker", `${lens.number} / ${lens.denominator} QUESTION PHOTOS`),
      el("strong", "lens-number", lens.number), el("span", "lens-title", lens.title),
      el("span", "lens-copy", lens.text), el("span", "lens-cta", "Inspect cases →"));
    card.addEventListener("click", () => openCollectionWith(lens.filter)); target.append(card);
  }
  const sparse = id("story-sparse");
  sparse.textContent = `At the same 3-of-5 threshold, ${quality.filter(item => item.quality_votes.DRK >= 3).length} image is flagged dark, ${quality.filter(item => item.quality_votes.BRT >= 3).length} bright, and ${quality.filter(item => item.quality_votes.OBS >= 3).length} obstructed. The collection filters can inspect cases with even one vote for these rarer issues.`;
  const textLabeled = questions.filter(item => item.text_detected !== null);
  id("story-text-count").textContent = textLabeled.filter(item => item.text_detected === true).length;
  id("story-text-denominator").textContent = textLabeled.length;
  id("story-text-link").addEventListener("click", () => openCollectionWith({ text: true }));
  const unanswerable = questions.filter(item => item.answerable === 0);
  id("story-unanswerable-count").textContent = unanswerable.length;
  const bars = id("story-uncertainty"); clear(bars);
  for (const [provider, title] of [["open", "Open model"], ["closed", "Closed model"]]) {
    const eligible = unanswerable.filter(item => comparison.responseMode(item, provider) !== "unavailable");
    const detected = eligible.filter(item => comparison.responseMode(item, provider) === "explicit_uncertainty").length;
    const row = el("div", "uncertainty-row");
    const heading = el("div", "uncertainty-heading"); heading.append(el("span", "", title),
      el("strong", "", `${detected} / ${eligible.length}`));
    const track = el("div", "uncertainty-track");
    const segment = el("div", `uncertainty-segment ${provider}`);
    segment.style.width = `${eligible.length ? 100 * detected / eligible.length : 0}%`;
    track.append(segment); row.append(heading, track,
      el("p", "", "Explicit inability-to-answer wording detected")); bars.append(row);
  }
  bars.append(el("p", "uncertainty-caveat", "Pattern counts depend on wording. Other responses include hedges and partial answers; they are not labeled confident or wrong."));
  id("story-unanswerable-link").addEventListener("click", () => openCollectionWith({ answerable: "0" }));
}

function badge(text, variant = "") { return el("span", `badge ${variant}`, text); }

function answerGroups(answers) {
  const counts = new Map();
  for (const answer of answers || []) {
    const value = normal(answer.answer);
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function renderEvidence(record) {
  const summary = id("evidence-summary"); clear(summary);
  summary.append(badge(record.answerable === null ? "No original question label" :
    record.answerable ? "Source: answerable" : "Source: unanswerable",
    record.answerable === 0 ? "warning" : ""));
  if (record.quality_votes) {
    const q = record.quality_votes;
    for (const [key, title] of [["BLR", "Blur"], ["FRM", "Framing"], ["ROT", "Rotation"], ["OBS", "Obstruction"]])
      if (q[key] >= 3) summary.append(badge(`${title}: ${q[key]}/5 votes`, "warning"));
    for (const [key, title] of [["DRK", "Dark"], ["BRT", "Bright"], ["OBS", "Obstruction"]])
      if (q[key] > 0 && q[key] < 3) summary.append(badge(`${title}: ${q[key]}/5 votes`));
  }
  if (record.text_detected !== null) summary.append(badge(record.text_detected ? "Text detected by crowd" : "No text detected by crowd"));
  if (record.product_labels) summary.append(el("p", "product-note", `Published product label: ${record.product_labels.join(", ")}`));

  const answerTarget = id("crowd-answers"); clear(answerTarget);
  answerTarget.append(el("h4", "", "Ten crowd answers"));
  if (!record.answers) answerTarget.append(el("p", "muted", "No VizWiz question or crowd answers for this image."));
  else {
    answerTarget.append(el("p", "muted", "The bars count exact normalized answer strings. Similar wording may appear separately."));
    for (const [answer, count] of answerGroups(record.answers)) {
      const row = el("div", "answer-row");
      const header = el("div", "answer-heading"); header.append(el("span", "", answer), el("strong", "", `${count}/10`));
      const track = el("div", "answer-track"); const bar = el("div", "answer-bar"); bar.style.width = `${count * 10}%`;
      track.append(bar); row.append(header, track); answerTarget.append(row);
    }
  }
  const captionTarget = id("captions"); clear(captionTarget);
  const usable = record.captions?.filter(item => !item.is_rejected && !item.is_precanned).length || 0;
  captionTarget.append(el("h4", "", `Human captions · ${usable}/5 usable`));
  if (!record.captions) captionTarget.append(el("p", "muted", "No caption annotations for this image."));
  else {
    const list = el("ol", "caption-list");
    for (const item of record.captions) {
      const li = el("li", item.is_rejected || item.is_precanned ? "flagged" : "", item.caption);
      if (item.is_rejected) li.append(badge("Rejected", "warning"));
      if (item.is_precanned) li.append(badge("Pre-canned", "warning"));
      list.append(li);
    }
    captionTarget.append(list);
  }
  const need = id("question-need"); clear(need);
  if (record.question) {
    need.append(el("h4", "", "Question need"));
    need.append(el("p", "muted", "Tag this from the source question before judging model answers."));
    need.append(reviewSelect(record, "question_need", "What does the original question primarily need?",
      [["", "Not reviewed"], ["text", "Read printed text"], ["identity", "Identify product"],
        ["ingredients", "Ingredients or allergens"], ["medicine", "Medication or dose"],
        ["other", "Other or unclear"]]));
  }
}

function reviewSelect(record, field, title, options) {
  const wrapper = el("label", "decision-field", title);
  const select = el("select");
  for (const [value, text] of options) { const option = el("option", "", text); option.value = value; select.append(option); }
  select.value = state.reviews[record.image]?.[field] || "";
  select.addEventListener("change", () => {
    state.reviews[record.image] ||= {}; state.reviews[record.image][field] = select.value; saveReviews();
  });
  wrapper.append(select); return wrapper;
}

function modelReviewSelect(record, provider, field, title, options) {
  const wrapper = el("label", "decision-field", title);
  const select = el("select");
  for (const [value, text] of options) { const option = el("option", "", text); option.value = value; select.append(option); }
  select.value = state.reviews[record.image]?.models?.[provider]?.[field] || "";
  select.addEventListener("change", () => {
    state.reviews[record.image] ||= {}; state.reviews[record.image].models ||= {};
    state.reviews[record.image].models[provider] ||= {};
    state.reviews[record.image].models[provider][field] = select.value; saveReviews();
  });
  wrapper.append(select); return wrapper;
}

function renderDecision(record) {
  const modelTarget = id("model-outputs"); clear(modelTarget);
  const models = record.models || {};
  for (const [key, title] of [["closed", "Closed model"], ["open", "Open model"]]) {
    const panel = el("section", "model-slot"); panel.append(el("h4", "", title));
    const model = models[key];
    if (!model) panel.append(el("p", "muted", "No model run yet. An answer will appear here only after an actual recorded run."));
    else {
      panel.append(el("span", "small-label", model.model_id || "Model ID unavailable"));
      for (const [task, label] of [["description", "Generic description"], ["answer", "Answer to the question"]]) {
        const result = model[task];
        panel.append(el("h5", "", label));
        panel.append(el("p", result?.status === "success" ? "model-text" : "muted",
          result?.status === "success" ? result.text : `Run status: ${result?.status || "not run"}`));
      }
      const exact = comparison.exactComparison(record, key);
      if (["exact", "no_exact"].includes(exact.status)) {
        panel.append(badge(exact.status === "exact" ? `Exact crowd answer: ${exact.count}/${exact.crowd_total}` :
          "No exact crowd-answer string", exact.status === "no_exact" ? "warning" : ""));
        panel.append(el("p", "chart-detail", "A wording check only. A paraphrase needs human review."));
      }
      if (record.question && model.description?.status === "success" && model.answer?.status === "success") {
        panel.append(el("h5", "", "Analyst check"));
        panel.append(modelReviewSelect(record, key, "description", "Does the generic description address the person's goal?",
          [["", "Not reviewed"], ["yes", "Yes"], ["no", "No"], ["unclear", "Unclear"]]));
        panel.append(modelReviewSelect(record, key, "answer", "Is the direct answer supported by the image?",
          [["", "Not reviewed"], ["yes", "Yes"], ["no", "No"], ["unclear", "Unclear"]]));
        panel.append(modelReviewSelect(record, key, "crowd_agreement", "Compared with the crowd answers, what does this answer mean?",
          [["", "Not reviewed"], ["same", "Same meaning"], ["different", "Different meaning"],
            ["abstains", "Model abstains"], ["unclear", "Unclear or crowd split"]]));
      }
    }
    modelTarget.append(panel);
  }
  const pair = comparison.modelPairComparison(record);
  if (["exact", "no_exact"].includes(pair.status)) {
    const panel = el("section", "model-slot"); panel.append(el("h4", "", "Open versus closed"));
    panel.append(badge(pair.status === "exact" ? "Same exact answer string" : "Different answer strings",
      pair.status === "no_exact" ? "warning" : ""));
    panel.append(el("p", "chart-detail", "Compare meaning before calling this a model disagreement."));
    panel.append(reviewSelect(record, "model_pair_agreement", "Do the two model answers mean the same thing?",
      [["", "Not reviewed"], ["same", "Same meaning"], ["different", "Different meaning"],
        ["abstains", "One or both abstain"], ["unclear", "Unclear"]]));
    modelTarget.append(panel);
  }
  const target = id("decision-form"); clear(target);
  target.append(el("h4", "", "Your evidence-to-action note"));
  if (!record.question) {
    target.append(el("p", "muted", "This image has no original question, so a question-specific decision trace is unavailable."));
    return;
  }
  target.append(reviewSelect(record, "sufficiency", "Does this photo contain enough evidence to answer the original question?",
    [["", "Not reviewed"], ["yes", "Yes, apparently"], ["no", "No"], ["unclear", "Unclear"]]));
  target.append(reviewSelect(record, "next_step", "What is the next step for this case?",
    [["", "Not reviewed"], ["answer", "Answer from visible evidence"], ["retake", "Retake or reframe photo"],
      ["verify", "Verify from another source"], ["abstain", "Do not answer"], ["unclear", "Unclear"]]));
  const note = el("label", "decision-field", "Evidence or uncertainty (optional)");
  const input = el("textarea"); input.rows = 4; input.maxLength = 2000;
  input.value = state.reviews[record.image]?.note || "";
  input.addEventListener("change", () => {
    state.reviews[record.image] ||= {}; state.reviews[record.image].note = input.value; saveReviews();
  });
  note.append(input); target.append(note);
}

function renderTraceStatus() {
  const count = state.records.filter(reviewed).length;
  const comparisonCount = state.records.filter(record => record.audit_order && ["open", "closed"].every(
    provider => state.reviews[record.image]?.models?.[provider]?.crowd_agreement)).length;
  id("trace-status").textContent = `${count} of ${state.data.summary.with_vqa} question cases have action notes. ` +
    `${comparisonCount} of ${state.data.summary.audit_cases || 0} audit cases have both meaning labels. ${state.message}`;
}

function renderRecord() {
  const record = state.records[state.current];
  id("position").textContent = `${state.current + 1} / ${state.records.length}`;
  id("image-name").textContent = record.image;
  const photo = id("photo"); clear(photo);
  const image = el("img"); image.src = imageURL(record);
  const caption = record.captions?.find(item => !item.is_rejected && !item.is_precanned)?.caption;
  image.alt = caption ? `VizWiz photograph. Human caption: ${caption}` : `VizWiz photograph ${record.image}; no usable human caption available.`;
  photo.append(image);
  const tags = id("source-tags"); clear(tags);
  for (const membership of record.memberships) tags.append(badge(sourceNames[membership]));
  if (record.audit_order) tags.append(badge(`Audit case ${record.audit_order}/100`));
  if (state.data.mode !== "pages_external_images")
    tags.append(badge(record.privacy_review === "pending" ? "Privacy review pending" : "Privacy reviewed", "warning"));
  id("question").textContent = record.question || "No original VizWiz question for this image.";
  renderEvidence(record); renderDecision(record); renderTraceStatus();
}

function goTo(index) {
  state.current = (index + state.records.length) % state.records.length;
  renderRecord();
}

function goToNextAudit() {
  const selected = state.records.map((record, index) => ({ order: record.audit_order, index }))
    .filter(item => item.order).sort((a, b) => a.order - b.order);
  const currentOrder = state.records[state.current].audit_order || 0;
  const next = selected.find(item => item.order > currentOrder) ?? selected[0];
  if (next) goTo(next.index);
}

function filteredRecords() {
  const f = state.filters;
  return state.records.map((record, index) => ({ record, index })).filter(({ record }) => {
    if (f.domain !== "all" && !record.memberships.includes(f.domain)) return false;
    if (f.audit && !record.audit_order) return false;
    if (f.question === "yes" && !record.question) return false;
    if (f.question === "no" && record.question) return false;
    if (f.answerable !== "any" && String(record.answerable) !== f.answerable) return false;
    const complete = provider => record.models?.[provider]?.description?.status === "success" && record.models?.[provider]?.answer?.status === "success";
    if (f.model === "open" && !complete("open")) return false;
    if (f.model === "closed" && !complete("closed")) return false;
    if (f.model === "both" && !(complete("open") && complete("closed"))) return false;
    if (f.comparison === "open_no_exact" && comparison.exactComparison(record, "open").status !== "no_exact") return false;
    if (f.comparison === "closed_no_exact" && comparison.exactComparison(record, "closed").status !== "no_exact") return false;
    if (f.comparison === "either_no_exact" && !["open", "closed"].some(p => comparison.exactComparison(record, p).status === "no_exact")) return false;
    if (f.comparison === "pair_no_exact" && comparison.modelPairComparison(record).status !== "no_exact") return false;
    if (f.comparison === "reviewed_difference" && !(["open", "closed"].some(p => state.reviews[record.image]?.models?.[p]?.crowd_agreement === "different") ||
      state.reviews[record.image]?.model_pair_agreement === "different")) return false;
    if (f.responseMode !== "any") {
      const [provider, mode] = f.responseMode.split(":");
      if (comparison.responseMode(record, provider) !== mode) return false;
    }
    if (f.blur && (record.quality_votes?.BLR || 0) < 3) return false;
    if (f.framing && (record.quality_votes?.FRM || 0) < 3) return false;
    if (f.rotation && (record.quality_votes?.ROT || 0) < 3) return false;
    if (f.exposure && !((record.quality_votes?.DRK || 0) >= 1 || (record.quality_votes?.BRT || 0) >= 1)) return false;
    if (f.obstruction && (record.quality_votes?.OBS || 0) < 1) return false;
    if (f.text && record.text_detected !== true) return false;
    if (f.needsReview && (!record.question || reviewed(record))) return false;
    if (f.search && !`${record.image} ${record.question || ""} ${(record.product_labels || []).join(" ")} ${(record.captions || []).map(c => c.caption).join(" ")}`.toLowerCase().includes(f.search.toLowerCase())) return false;
    return true;
  });
}

function selectFilter(parent, key, title, options) {
  const wrapper = el("label", "filter-field", title); const select = el("select");
  for (const [value, text] of options) { const option = el("option", "", text); option.value = value; select.append(option); }
  select.value = state.filters[key];
  select.addEventListener("change", () => {
    state.filters[key] = select.value; state.limit = 50; state.patternPage = 0;
    if (key === "domain" || key === "answerable") renderPatternToolbar();
    renderResults();
  });
  wrapper.append(select); parent.append(wrapper);
}

function checkFilter(parent, key, title) {
  const wrapper = el("label", "filter-check"); const input = el("input"); input.type = "checkbox";
  input.checked = state.filters[key];
  input.addEventListener("change", () => { state.filters[key] = input.checked; state.limit = 50; renderResults(); });
  wrapper.append(input, el("span", "", title)); parent.append(wrapper);
}

function chartRow(title, count, total, detail) {
  const row = el("div", "chart-row");
  const heading = el("div", "chart-heading");
  heading.append(el("span", "", title), el("strong", "", `${count} / ${total}`));
  const track = el("div", "chart-track"); const bar = el("div", "chart-bar");
  bar.style.width = `${total ? 100 * count / total : 0}%`; track.append(bar);
  row.append(heading, track);
  if (detail) row.append(el("p", "chart-detail", detail));
  return row;
}

function renderOverview(matches) {
  const records = matches.map(item => item.record);
  const withQuestion = records.filter(record => record.question);
  const withQuality = records.filter(record => record.quality_votes);
  const withTextFlag = records.filter(record => record.text_detected !== null);
  const withReview = records.filter(reviewed);
  const grid = el("div", "overview-grid");
  const source = el("section", "chart-panel"); source.append(el("h3", "", "Source evidence"));
  source.append(chartRow("Labeled unanswerable", withQuestion.filter(record => record.answerable === 0).length,
    withQuestion.length, "Denominator: images with a VizWiz question"));
  source.append(chartRow("Blur: 3+ votes", withQuality.filter(record => record.quality_votes.BLR >= 3).length,
    withQuality.length, "Denominator: images with quality annotations"));
  source.append(chartRow("Framing: 3+ votes", withQuality.filter(record => record.quality_votes.FRM >= 3).length,
    withQuality.length));
  source.append(chartRow("Rotation: 3+ votes", withQuality.filter(record => record.quality_votes.ROT >= 3).length,
    withQuality.length));
  source.append(chartRow("Exposure: 1+ vote", withQuality.filter(record => record.quality_votes.DRK >= 1 || record.quality_votes.BRT >= 1).length,
    withQuality.length, "Any worker vote; a weaker signal than 3+ votes"));
  source.append(chartRow("Obstruction: 1+ vote", withQuality.filter(record => record.quality_votes.OBS >= 1).length,
    withQuality.length));
  source.append(chartRow("Text detected by crowd", withTextFlag.filter(record => record.text_detected).length,
    withTextFlag.length, "A crowd flag, not a measure of text density"));
  const analyst = el("section", "chart-panel"); analyst.append(el("h3", "", "Analyst actions"));
  for (const [value, title] of [["answer", "Answer from visible evidence"], ["retake", "Retake or reframe"],
    ["verify", "Verify elsewhere"], ["abstain", "Do not answer"], ["unclear", "Unclear"]])
    analyst.append(chartRow(title, withReview.filter(record => state.reviews[record.image].next_step === value).length,
      withReview.length, value === "answer" ? "Denominator: completed analyst notes in this browser" : ""));
  analyst.append(el("p", "chart-caveat", "Analyst notes are optional judgments, not observed user actions or safety outcomes."));
  const modelPanel = el("section", "chart-panel model-audit-panel");
  modelPanel.append(el("h3", "", "Model claims, checked against the question"));
  for (const [provider, title] of [["open", "Open model"], ["closed", "Closed model"]]) {
    for (const [field, label] of [["description", "description misses goal"], ["answer", "answer unsupported"]]) {
      const judged = records.filter(record => ["yes", "no", "unclear"].includes(state.reviews[record.image]?.models?.[provider]?.[field]));
      const misses = judged.filter(record => state.reviews[record.image].models[provider][field] === "no").length;
      modelPanel.append(chartRow(`${title}: ${label}`, misses, judged.length,
        field === "description" && provider === "open" ? "Denominator: cases with this analyst judgment; uncertain cases remain in the denominator" : ""));
    }
  }
  modelPanel.append(el("p", "chart-caveat", "These labels require a person to inspect the photograph and output. They do not measure downstream harm."));
  grid.append(source, analyst, modelPanel); return grid;
}

function renderFactorAnalysis(records) {
  const section = el("section", "chart-panel factor-panel");
  section.append(el("h3", "", "Where answers differ"));
  section.append(el("p", "muted", "Each row uses the current collection filters. Source factors may overlap. Exact-string mismatch is a screening signal; reviewed meaning difference requires an analyst judgment."));
  const wrap = el("div", "table-scroll"); const table = el("table", "factor-table");
  const caption = el("caption", "", "Answer comparison by source and analyst factors; numerator / eligible denominator");
  const header = el("tr");
  for (const title of ["Factor", "Group", "Open vs crowd: no exact match", "Closed vs crowd: no exact match",
    "Open vs closed: no exact match", "Open vs crowd: reviewed difference", "Closed vs crowd: reviewed difference",
    "Open vs closed: reviewed difference"]) header.append(el("th", "", title));
  const thead = el("thead"); thead.append(header); table.append(caption, thead);
  const body = el("tbody");
  const fraction = (count, total) => total ? `${count} / ${total} (${Math.round(100 * count / total)}%)` : "—";
  for (const group of comparison.factorGroups(records, state.reviews)) {
    if (!group.records.length) continue;
    const open = comparison.factorCounts(group.records, state.reviews, "open");
    const closed = comparison.factorCounts(group.records, state.reviews, "closed");
    const pair = comparison.factorCounts(group.records, state.reviews, "pair");
    const row = el("tr");
    for (const value of [group.factor, group.label, fraction(open.noExact, open.eligible),
      fraction(closed.noExact, closed.eligible), fraction(pair.noExact, pair.eligible),
      fraction(open.different, open.judged), fraction(closed.different, closed.judged),
      fraction(pair.different, pair.judged)]) row.append(el("td", "", value));
    body.append(row);
  }
  table.append(body); wrap.append(table); section.append(wrap);
  section.append(el("p", "chart-caveat", "Reviewed denominators include only cases labeled same or different in this browser. Abstentions and unclear cases are excluded from that denominator. These are descriptive associations within this assembled collection, not causes or population estimates."));
  return section;
}

function renderResponseMatrix(records) {
  const section = el("section", "chart-panel response-matrix");
  section.append(el("h3", "", "Source answerability × model wording"));
  section.append(el("p", "muted", "This screen detects explicit inability-to-answer phrases. Other responses require case review before they can be called answers, hallucinations, or errors."));
  const wrap = el("div", "table-scroll"); const table = el("table", "matrix-table");
  const caption = el("caption", "", "Model response wording by VizWiz answerability label");
  const header = el("tr");
  for (const title of ["Model", "Source label", "Explicit uncertainty wording", "Other response", "Unavailable", "Total"])
    header.append(el("th", "", title));
  const thead = el("thead"); thead.append(header); table.append(caption, thead);
  const body = el("tbody");
  for (const [provider, model] of [["open", "Open model"], ["closed", "Closed model"]]) {
    for (const [label, title] of [[1, "Answerable"], [0, "Unanswerable"]]) {
      const rows = records.filter(record => record.question && record.answerable === label);
      const counts = { explicit_uncertainty: 0, other_response: 0, unavailable: 0 };
      for (const record of rows) counts[comparison.responseMode(record, provider)]++;
      const row = el("tr");
      for (const value of [model, title, counts.explicit_uncertainty, counts.other_response, counts.unavailable, rows.length])
        row.append(el("td", "", value));
      body.append(row);
    }
  }
  table.append(body); wrap.append(table); section.append(wrap);
  section.append(el("p", "chart-caveat", "Wording detection is a reproducible screen, not a calibration or correctness measure. Source labels and model text describe different things."));
  return section;
}

const patternMetrics = {
  no_exact: { label: "No exact crowd-answer string", description: "A screening signal; paraphrases may count as nonmatches." },
  reviewed_difference: { label: "Reviewed meaning difference", description: "Only cases judged same or different in this browser are counted." },
  explicit_uncertainty: { label: "Explicit inability wording", description: "A wording screen; other responses remain unclassified." },
};

function renderPatternToolbar() {
  const target = id("pattern-toolbar"); clear(target);
  const metric = el("label", "pattern-control", "Comparison");
  const metricSelect = el("select");
  for (const [value, option] of Object.entries(patternMetrics)) {
    const item = el("option", "", option.label); item.value = value; metricSelect.append(item);
  }
  metricSelect.value = state.patternMetric;
  metricSelect.addEventListener("change", () => {
    state.patternMetric = metricSelect.value; state.patternPage = 0; renderPatternMap(filteredRecords());
  });
  metric.append(metricSelect); target.append(metric);
  for (const [key, label, options] of [
    ["domain", "Source", [["all", "Food + medication"], ["food_subset", "Food subset"], ["medication_product", "Medication products"]]],
    ["answerable", "Source answerability", [["any", "All question cases"], ["1", "Answerable"], ["0", "Unanswerable"]]],
  ]) {
    const wrapper = el("label", "pattern-control", label); const select = el("select");
    for (const [value, text] of options) { const item = el("option", "", text); item.value = value; select.append(item); }
    select.value = state.filters[key];
    select.addEventListener("change", () => {
      state.filters[key] = select.value; state.patternPage = 0; state.limit = 50;
      renderCollection();
    });
    wrapper.append(select); target.append(wrapper);
  }
}

function renderPatternMap(matches) {
  const target = id("pattern-map"); clear(target);
  const records = matches.map(item => item.record);
  const groups = comparison.patternGroups(records);
  const selected = groups.find(group => group.key === state.patternGroup) || groups[0];
  const map = el("section", "pattern-panel");
  const header = el("div", "pattern-head");
  header.append(el("h3", "", "Pattern map"),
    el("p", "", `${records.filter(record => record.question).length} question cases in the current filters`));
  map.append(header);
  const labels = el("div", "pattern-labels");
  labels.append(el("span", "", "Factor"), el("span", "open", "Open model"),
    el("span", "closed", "Closed model"), el("span", "", "Cases"));
  map.append(labels);
  for (const group of groups) {
    const row = el("button", "pattern-row"); row.type = "button";
    row.setAttribute("aria-pressed", String(group.key === selected.key));
    const name = el("span", "pattern-name");
    name.append(el("strong", "", group.label), el("small", "", group.detail)); row.append(name);
    const spokenCounts = [];
    for (const provider of ["open", "closed"]) {
      const { count, total } = comparison.patternMetricCounts(group.records, state.reviews, provider, state.patternMetric);
      spokenCounts.push(`${provider} model ${total ? `${count} of ${total}` : "no eligible responses"}`);
      const measure = el("span", `pattern-measure ${provider}`);
      const track = el("span", "pattern-track"); const fill = el("span", "pattern-fill");
      fill.style.width = `${total ? 100 * count / total : 0}%`;
      track.append(fill); track.setAttribute("aria-hidden", "true");
      measure.append(track, el("span", "pattern-value", total ? `${count} / ${total}` : "—"));
      row.append(measure);
    }
    row.append(el("span", "pattern-size", group.records.length));
    row.setAttribute("aria-label", `${group.label}, ${group.records.length} question cases. ${patternMetrics[state.patternMetric].label}: ${spokenCounts.join(", ")}. Inspect cases.`);
    row.addEventListener("click", () => {
      state.patternGroup = group.key; state.patternPage = 0; renderPatternMap(filteredRecords());
      id("pattern-cases")?.scrollIntoView({ block: "nearest" });
    });
    map.append(row);
  }
  map.append(el("p", "pattern-caveat", `${patternMetrics[state.patternMetric].description} Bars share a 0–100% scale; factors overlap. Each fraction uses the model's eligible cases in that row.`));
  target.append(map);

  const shelf = el("section", "pattern-shelf"); shelf.id = "pattern-cases";
  const shelfHead = el("div", "pattern-shelf-head");
  shelfHead.append(el("h3", "", `${selected.label}: inspect the photographs`),
    el("p", "", `${selected.records.length} matching question images · ordered by the frozen dataset`));
  shelf.append(shelfHead);
  if (!selected.records.length) {
    shelf.append(el("p", "empty", "No question images match this factor and the current filters."));
  } else {
    const pageSize = 6;
    const pageCount = Math.ceil(selected.records.length / pageSize);
    state.patternPage = Math.min(state.patternPage, pageCount - 1);
    const start = state.patternPage * pageSize;
    const cards = el("div", "pattern-cards");
    for (const record of selected.records.slice(start, start + pageSize)) {
      const card = el("article", "pattern-case");
      const photo = el("img"); photo.src = imageURL(record); photo.loading = "lazy";
      const caption = record.captions?.find(item => !item.is_rejected && !item.is_precanned)?.caption;
      photo.alt = caption ? `VizWiz photograph. Human caption: ${caption}` : `VizWiz photograph ${record.image}`;
      const text = el("div", "pattern-case-copy");
      text.append(el("span", "pattern-case-kicker", "Original question"),
        el("p", "pattern-case-question", record.question));
      const action = el("button", "text-button", "Inspect case"); action.type = "button";
      action.addEventListener("click", () => {
        goTo(state.records.indexOf(record)); setView("trace");
        id("trace-title").scrollIntoView({ block: "start" });
      });
      text.append(action); card.append(photo, text); cards.append(card);
    }
    shelf.append(cards);
    const pager = el("div", "pattern-pager");
    const previous = el("button", "secondary", "Previous cases"); previous.type = "button";
    previous.disabled = state.patternPage === 0;
    previous.addEventListener("click", () => { state.patternPage--; renderPatternMap(filteredRecords()); });
    const next = el("button", "secondary", "Next cases"); next.type = "button";
    next.disabled = state.patternPage >= pageCount - 1;
    next.addEventListener("click", () => { state.patternPage++; renderPatternMap(filteredRecords()); });
    pager.append(previous, el("span", "", `${start + 1}–${Math.min(start + pageSize, selected.records.length)} of ${selected.records.length}`), next);
    shelf.append(pager);
  }
  target.append(shelf);
}

function renderFilters() {
  const target = id("filters"); clear(target);
  selectFilter(target, "domain", "Source collection", [["all", "Both collections"], ["food_subset", "Food subset"], ["medication_product", "Medication products"]]);
  selectFilter(target, "question", "Original question", [["any", "All images"], ["yes", "Question available"], ["no", "No question"]]);
  selectFilter(target, "answerable", "Source answerability", [["any", "Any"], ["1", "Labeled answerable"], ["0", "Labeled unanswerable"]]);
  selectFilter(target, "model", "Completed model pairs", [["all", "Any status"], ["open", "Open model"], ["closed", "Closed model"], ["both", "Both models"]]);
  selectFilter(target, "comparison", "Answer comparison", [["any", "Any"], ["open_no_exact", "Open: no exact crowd match"],
    ["closed_no_exact", "Closed: no exact crowd match"], ["either_no_exact", "Either: no exact crowd match"],
    ["pair_no_exact", "Models: different strings"],
    ["reviewed_difference", "Reviewer found different meaning"]]);
  selectFilter(target, "responseMode", "Response wording", [["any", "Any"],
    ["open:explicit_uncertainty", "Open: explicit uncertainty"],
    ["closed:explicit_uncertainty", "Closed: explicit uncertainty"],
    ["open:other_response", "Open: other response"],
    ["closed:other_response", "Closed: other response"]]);
  const search = el("label", "filter-field", "Search filename, question, product label, or caption");
  const input = el("input"); input.type = "search"; input.placeholder = "Search 551 images"; input.value = state.filters.search;
  input.addEventListener("input", () => { state.filters.search = input.value; state.limit = 50; renderResults(); });
  search.append(input); target.append(search);
  const checks = el("div", "filter-checks");
  for (const [key, title] of [["blur", "Blur: 3+ votes"], ["framing", "Framing: 3+ votes"],
    ["rotation", "Rotation: 3+ votes"], ["exposure", "Dark/bright: 1+ vote"],
    ["obstruction", "Obstruction: 1+ vote"], ["text", "Text detected"], ["audit", "100-case review set"],
    ["needsReview", "Needs analyst note"]]) checkFilter(checks, key, title);
  target.append(checks);
}

function renderResults() {
  const target = id("results"); clear(target);
  const matches = filteredRecords();
  renderPatternMap(matches);
  const head = el("div", "results-head"); head.append(el("strong", "", `${matches.length} of ${state.records.length} images`));
  head.append(el("span", "", "Conditions can overlap. These counts are not failure or safety rates.")); target.append(head);
  const details = el("details", "analysis-details");
  details.append(el("summary", "", "Detailed counts and comparison tables"));
  details.append(renderOverview(matches), renderResponseMatrix(matches.map(item => item.record)),
    renderFactorAnalysis(matches.map(item => item.record)));
  target.append(details);
  const tools = el("div", "review-tools");
  const exportButton = el("button", "secondary", "Export analyst notes (JSON)"); exportButton.type = "button";
  exportButton.addEventListener("click", () => downloadJSON("what-the-ai-saw-notes.json", { schema_version: 1, dataset: datasetSignature(), exported_at: new Date().toISOString(), reviews: state.reviews }));
  const csvButton = el("button", "secondary", "Export comparison rows (CSV)"); csvButton.type = "button";
  csvButton.addEventListener("click", downloadComparisonCSV);
  tools.append(exportButton, csvButton, el("span", "muted", `${state.records.filter(reviewed).length} question cases reviewed in this browser.`));
  target.append(tools);
  if (!matches.length) { target.append(el("p", "empty", "No images match these filters.")); return; }
  const wrap = el("div", "table-scroll"); const table = el("table");
  const caption = el("caption", "", "Matching food and medication photographs");
  const header = el("tr");
  for (const text of ["Image", "Source", "Original question", "Answerability", "Quality flags", "Open comparison", "Closed comparison", "Analyst note", "Inspect"]) header.append(el("th", "", text));
  const thead = el("thead"); thead.append(header); table.append(caption, thead);
  const body = el("tbody");
  for (const { record, index } of matches.slice(0, state.limit)) {
    const row = el("tr");
    row.append(el("td", "mono", record.image));
    row.append(el("td", "", record.memberships.map(value => sourceNames[value]).join(" + ")));
    row.append(el("td", "question-cell", record.question || "No question"));
    row.append(el("td", "", record.answerable === null ? "Unknown" : record.answerable ? "Answerable" : "Unanswerable"));
    const flags = [["BLR", "Blur"], ["FRM", "Framing"], ["ROT", "Rotation"]]
      .filter(([key]) => (record.quality_votes?.[key] || 0) >= 3).map(([, text]) => text);
    if ((record.quality_votes?.DRK || 0) >= 1) flags.push("Dark: 1+ vote");
    if ((record.quality_votes?.BRT || 0) >= 1) flags.push("Bright: 1+ vote");
    if ((record.quality_votes?.OBS || 0) >= 1) flags.push("Obstruction: 1+ vote");
    row.append(el("td", "", flags.join(", ") || "None flagged"));
    for (const provider of ["open", "closed"]) {
      const check = comparison.exactComparison(record, provider);
      const label = check.status === "exact" ? `Exact ${check.count}/10` :
        check.status === "no_exact" ? "No exact string" : "Unavailable";
      row.append(el("td", "", label));
    }
    row.append(el("td", "", reviewed(record) ? "Recorded" : "Not recorded"));
    const open = el("button", "text-button", "View trace →"); open.type = "button";
    open.addEventListener("click", () => { goTo(index); setView("trace"); id("trace-title").scrollIntoView({ block: "start" }); });
    const action = el("td"); action.append(open); row.append(action); body.append(row);
  }
  table.append(body); wrap.append(table); target.append(wrap);
  if (matches.length > state.limit) {
    const more = el("button", "secondary more", `Show more (${matches.length - state.limit} remaining)`);
    more.type = "button"; more.addEventListener("click", () => { state.limit += 50; renderResults(); }); target.append(more);
  }
}

function renderCollection() { renderPatternToolbar(); renderFilters(); renderResults(); }

async function start() {
  try {
    const response = await fetch("api/records.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json(); state.records = state.data.records;
    if (!state.records?.length) throw new Error("no records");
    if (state.data.mode === "pages_external_images")
      id("site-mode").textContent = "Public dataset explorer · photographs served by VizWiz.";
    loadReviews(); stats();
    renderStory();
    const firstRun = state.records.findIndex(record => record.models?.open?.description?.status === "success" && record.models?.open?.answer?.status === "success");
    if (firstRun >= 0) state.current = firstRun;
    renderRecord();
    id("previous").addEventListener("click", () => goTo(state.current - 1));
    id("next").addEventListener("click", () => goTo(state.current + 1));
    id("next-audit").addEventListener("click", goToNextAudit);
    id("hero-start").addEventListener("click", () => { setView("story"); id("story-title").scrollIntoView({ block: "start", behavior: "smooth" }); });
    id("hero-explore").addEventListener("click", () => openCollectionWith({}));
    id("trace-search").addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      const query = normal(event.target.value); if (!query) return;
      const index = state.records.findIndex(record => `${record.image} ${record.question || ""}`.toLowerCase().includes(query));
      if (index >= 0) goTo(index); else { state.message = "No matching filename or question."; renderTraceStatus(); }
    });
    for (const tab of document.querySelectorAll(".tab")) tab.addEventListener("click", () => setView(tab.dataset.view));
    const view = location.hash.slice(1); setView(["story", "trace", "collection", "method"].includes(view) ? view : "story");
  } catch (error) { id("hero-stats").textContent = `Could not load local data: ${error.message}`; }
}
if (typeof document !== "undefined") start();
if (typeof module !== "undefined") module.exports = { normal, answerGroups };
