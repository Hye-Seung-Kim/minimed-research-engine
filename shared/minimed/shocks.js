// Diagnostic alternatives, fixed before inspecting any forecast error. These are
// assumptions about future shocks, not fitted process models or weighted scenarios.
export const SHOCK_SCENARIOS = [
  { id: "independent", label: "Independent Gaussian", description: "Reference shock assumption; independent standard-normal innovations." },
  { id: "persistent", label: "Persistent shocks", description: "Stationary Gaussian AR(1), correlation +0.5 between adjacent innovations; same marginal innovation variance." },
  { id: "reversing", label: "Reversing shocks", description: "Stationary Gaussian AR(1), correlation −0.3 between adjacent innovations; same marginal innovation variance." },
  { id: "mixed", label: "Occasional large shocks", description: "Independent Gaussian scale mixture: 10% use 2× scale, 90% use √(2/3)× scale; same marginal innovation variance. The 10% is an explicit stress assumption." },
];
const gaussian = (rng) => Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-12))) * Math.cos(2 * Math.PI * rng());

export function revenueShocks({ sigma, quarters, rng, regimeRng, scenario = "independent" }) {
  if (!SHOCK_SCENARIOS.some((s) => s.id === scenario)) throw new Error("Unknown revenue-shock diagnostic");
  const rho = scenario === "persistent" ? 0.5 : scenario === "reversing" ? -0.3 : 0;
  let level = 0, previous = 0;
  return Array.from({ length: quarters }, (_, i) => {
    const z = gaussian(rng);
    const innovation = rho && i ? rho * previous + Math.sqrt(1 - rho * rho) * z : z;
    previous = innovation;
    const scale = scenario === "mixed" ? (regimeRng() < 0.1 ? 2 : Math.sqrt(2 / 3)) : 1;
    level += sigma * innovation * scale;
    return Math.exp(level);
  });
}
