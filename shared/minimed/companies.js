// Source identity and fiscal calendar are explicit adapter inputs. Product parsers
// remain MiniMed-specific; a new company also needs reviewed mappings and tests.
export const COMPANY_ADAPTERS = [
  {
    id: "minimed", name: "MiniMed", ticker: "MMED", cik: "0002062583",
    entityNameIncludes: "minimed", role: "subject",
    scope: "Company revenue · insulin delivery and CGM",
    fiscalCalendar: { type: "last-weekday", month: 4, weekday: 5, extraWeekQuarter: 1, label: "Last Friday of April; extra week in Q1" },
    supportsProductForecast: true,
    source: "https://www.sec.gov/Archives/edgar/data/2062583/000162828026060926/mdt-20260731.htm",
  },
  {
    id: "insulet", name: "Insulet", ticker: "PODD", cik: "0001145197",
    entityNameIncludes: "insulet", role: "peer",
    scope: "Company revenue · primarily Omnipod",
    fiscalCalendar: { type: "calendar-year", yearEnd: "12-31", label: "Calendar year ending December 31" },
    supportsProductForecast: false,
    source: "https://investors.insulet.com/news/news-details/2026/Insulet-Reports-Fourth-Quarter-and-Full-Year-2025-Results/default.aspx",
  },
  {
    id: "dexcom", name: "Dexcom", ticker: "DXCM", cik: "0001093557",
    entityNameIncludes: "dexcom", role: "peer",
    scope: "Company revenue · CGM",
    fiscalCalendar: { type: "calendar-year", yearEnd: "12-31", label: "Calendar year ending December 31" },
    supportsProductForecast: false,
    source: "https://investors.dexcom.com/news/news-details/2026/Dexcom-Reports-Fourth-Quarter-and-Fiscal-Year-2025-Financial-Results/",
  },
];
export function companyAdapter(id) {
  const company = COMPANY_ADAPTERS.find((entry) => entry.id === id);
  if (!company) throw new Error(`Unknown company adapter: ${id}`);
  return company;
}
export function secCompanyFactsUrl(id) {
  return `https://data.sec.gov/api/xbrl/companyfacts/CIK${companyAdapter(id).cik}.json`;
}
export function secSubmissionsUrl(id) {
  return `https://data.sec.gov/submissions/CIK${companyAdapter(id).cik}.json`;
}
export function companyIdentityMatches(id, facts) {
  const company = companyAdapter(id);
  return Number(facts?.cik) === Number(company.cik) &&
    typeof facts?.entityName === "string" &&
    facts.entityName.toLowerCase().includes(company.entityNameIncludes);
}
