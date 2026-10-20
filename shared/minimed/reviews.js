export const TAXONOMY = {
  connectivity:
    /bluetooth|connect(?:ion|ivity|ing|ed)?|disconnect|signal|pairing/i,
  sensor: /sensor|cgm|glucose|instinct|simplera/i,
  setup: /setup|set up|initializ|training|onboard|install|log.?in/i,
  battery: /battery|drain|charging|charge/i,
  compatibility:
    /compatib|ios|iphone|android|watch|widget|support.{0,15}(?:phone|device)/i,
  service:
    /customer service|technical support|on hold|support team|helpline|call(?:ed|ing)?|representative/i,
};

// Auditable keyword mentions, NOT a sentiment model or a claim of causality.
export function classifyReview(review) {
  const text = `${review.title} ${review.text}`;
  return {
    ...review,
    categories: Object.entries(TAXONOMY)
      .filter(([, re]) => re.test(text))
      .map(([name]) => name),
    method: "keyword-mentions-v1",
    classification: "Qualitative",
    needsReview: true,
  };
}

export function reviewSummary(reviews, asOf, minSample = 10) {
  const end = new Date(asOf).getTime();
  const windowMs = 30 * 86400000;
  const current = reviews.filter(
    (r) => Date.parse(r.date) <= end && Date.parse(r.date) > end - windowMs,
  );
  const previous = reviews.filter(
    (r) =>
      Date.parse(r.date) <= end - windowMs &&
      Date.parse(r.date) > end - 2 * windowMs,
  );
  const share = (rows, name) =>
    rows.length
      ? rows.filter((r) => r.rating <= 3 && r.categories.includes(name))
          .length / rows.length
      : null;
  return {
    total: reviews.length,
    currentCount: current.length,
    previousCount: previous.length,
    minSample,
    start: new Date(end - windowMs).toISOString(),
    end: new Date(end).toISOString(),
    categories: Object.keys(TAXONOMY).map((name) => {
      const a = share(current, name),
        b = share(previous, name);
      const sufficient =
        current.length >= minSample && previous.length >= minSample;
      return {
        name,
        count: current.filter(
          (r) => r.rating <= 3 && r.categories.includes(name),
        ).length,
        share: a,
        previousShare: b,
        direction: !sufficient
          ? "insufficient"
          : a - b > 0.05
            ? "up"
            : b - a > 0.05
              ? "down"
              : "flat",
      };
    }),
    caveat:
      "Only the latest public US review page is sampled. Categories are low-rating keyword mentions, can overlap, and require human review. No link to sales is inferred.",
  };
}
