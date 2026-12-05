/* Conservative, reproducible answer comparison. Meaning is judged separately. */
function comparisonKey(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().trim()
    .replace(/^[\s.,!?;:]+|[\s.,!?;:]+$/g, "").replace(/\s+/g, " ");
}

function crowdCounts(answers) {
  const counts = new Map();
  for (const item of answers || []) {
    const key = comparisonKey(item.answer);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function exactComparison(record, provider) {
  if (!record.question || !record.answers?.length) return { status: "no_source" };
  const result = record.models?.[provider]?.answer;
  if (result?.status !== "success" || !result.text?.trim()) return { status: "no_model" };
  const key = comparisonKey(result.text);
  const counts = crowdCounts(record.answers);
  return { status: counts.has(key) ? "exact" : "no_exact", count: counts.get(key) || 0,
    crowd_total: record.answers.length };
}

function modelPairComparison(record) {
  const open = record.models?.open?.answer;
  const closed = record.models?.closed?.answer;
  if (!record.question || open?.status !== "success" || closed?.status !== "success" ||
      !open.text?.trim() || !closed.text?.trim()) return { status: "no_model" };
  return { status: comparisonKey(open.text) === comparisonKey(closed.text) ? "exact" : "no_exact" };
}

// This finds explicit inability-to-answer language. Other wording is unclassified,
// not evidence that the model made a confident or incorrect claim.
function responseMode(record, provider) {
  const answer = record.models?.[provider]?.answer;
  if (answer?.status !== "success" || !answer.text?.trim()) return "unavailable";
  const text = answer.text.toLowerCase().replace(/[’]/g, "'");
  return /\b(?:unanswerable|unsuitable|cannot (?:be )?determin(?:e|ed)|can't (?:tell|read|determine|identify)|unable to (?:tell|read|determine|identify)|not (?:visible|readable|legible)|too blurry to (?:read|tell|determine))\b/.test(text)
    ? "explicit_uncertainty" : "other_response";
}

function factorGroups(records, reviews) {
  const groups = [
    ["Answerability", "Labeled answerable", r => r.answerable === 1],
    ["Answerability", "Labeled unanswerable", r => r.answerable === 0],
    ["Blur", "3–5 blur votes", r => r.quality_votes?.BLR >= 3],
    ["Blur", "0–2 blur votes", r => r.quality_votes && r.quality_votes.BLR < 3],
    ["Framing", "3–5 framing votes", r => r.quality_votes?.FRM >= 3],
    ["Framing", "0–2 framing votes", r => r.quality_votes && r.quality_votes.FRM < 3],
    ["Rotation", "3–5 rotation votes", r => r.quality_votes?.ROT >= 3],
    ["Rotation", "0–2 rotation votes", r => r.quality_votes && r.quality_votes.ROT < 3],
    ["Exposure", "At least one dark or bright vote", r => r.quality_votes &&
      (r.quality_votes.DRK >= 1 || r.quality_votes.BRT >= 1)],
    ["Exposure", "No dark or bright votes", r => r.quality_votes &&
      r.quality_votes.DRK === 0 && r.quality_votes.BRT === 0],
    ["Obstruction", "At least one obstruction vote", r => r.quality_votes?.OBS >= 1],
    ["Obstruction", "No obstruction votes", r => r.quality_votes?.OBS === 0],
    ["Text flag", "Text detected", r => r.text_detected === true],
    ["Text flag", "No text detected", r => r.text_detected === false],
    ["Collection", "Food subset", r => r.memberships.includes("food_subset")],
    ["Collection", "Medication products", r => r.memberships.includes("medication_product")],
    ["Crowd concentration", "Top exact answer: 5–10 of 10", r => Math.max(0, ...crowdCounts(r.answers).values()) >= 5],
    ["Crowd concentration", "Top exact answer: 1–4 of 10", r => {
      const top = Math.max(0, ...crowdCounts(r.answers).values()); return top >= 1 && top < 5;
    }],
  ];
  const needs = [
    ["text", "Read printed text"], ["identity", "Identify product"],
    ["ingredients", "Ingredients or allergens"], ["medicine", "Medication or dose"],
    ["other", "Other question need"],
  ];
  for (const [key, title] of needs)
    groups.push(["Analyst question need", title, r => reviews[r.image]?.question_need === key]);
  return groups.map(([factor, label, test]) => ({ factor, label,
    records: records.filter(r => r.question && test(r)) }));
}

function factorCounts(records, reviews, provider) {
  const check = provider === "pair" ? modelPairComparison : r => exactComparison(r, provider);
  const label = r => provider === "pair" ? reviews[r.image]?.model_pair_agreement :
    reviews[r.image]?.models?.[provider]?.crowd_agreement;
  const eligible = records.filter(r => ["exact", "no_exact"].includes(check(r).status));
  const noExact = eligible.filter(r => check(r).status === "no_exact").length;
  const judged = eligible.filter(r => ["same", "different"].includes(label(r)));
  const different = judged.filter(r => label(r) === "different").length;
  return { noExact, eligible: eligible.length, different, judged: judged.length };
}

function patternGroups(records) {
  const groups = [
    ["blur", "Blur", "3–5 of 5 quality votes", r => r.quality_votes?.BLR >= 3],
    ["framing", "Poor framing", "3–5 of 5 quality votes", r => r.quality_votes?.FRM >= 3],
    ["text", "Text detected", "Crowd flag, not text density", r => r.text_detected === true],
    ["unanswerable", "Source unanswerable", "VizWiz answerability label", r => r.answerable === 0],
  ];
  return groups.map(([key, label, detail, test]) => ({ key, label, detail,
    records: records.filter(r => r.question && test(r)) }));
}

function patternMetricCounts(records, reviews, provider, metric) {
  if (metric === "no_exact") {
    const { noExact, eligible } = factorCounts(records, reviews, provider);
    return { count: noExact, total: eligible };
  }
  if (metric === "reviewed_difference") {
    const { different, judged } = factorCounts(records, reviews, provider);
    return { count: different, total: judged };
  }
  if (metric === "explicit_uncertainty") {
    const available = records.filter(r => responseMode(r, provider) !== "unavailable");
    return { count: available.filter(r => responseMode(r, provider) === "explicit_uncertainty").length,
      total: available.length };
  }
  throw new Error(`Unknown pattern metric: ${metric}`);
}

const answerComparison = { comparisonKey, crowdCounts, exactComparison, modelPairComparison,
  responseMode, factorGroups, factorCounts, patternGroups, patternMetricCounts };
if (typeof window !== "undefined") window.answerComparison = answerComparison;
if (typeof module !== "undefined") module.exports = answerComparison;
