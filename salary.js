// Salary calculator: from CTC to in-hand pay, and the tax under the new and the old regime.
'use strict';

/* ---------- Tax rules: tax year 2026-27 (FY 2026-27) ----------
   Budget 2026 kept the slabs, standard deduction and rebate of 2025-26.
   The Income-tax Act, 2025 renumbered the sections; the old numbers (80C, 87A) are kept
   in the labels because people know them. */
const TAX = {
  new: {
    sd: 75000,                                  // standard deduction
    slabs: [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]],
    rebateUpTo: 1200000,                        // no tax up to this taxable income (rebate up to 60,000)
    relief: true,                               // just above it, the tax is at most the income above it
    surcharge: [[5e6, 0.10], [1e7, 0.15], [2e7, 0.25]],
    npsMax: 0.14,                               // employer NPS: tax-free up to 14% of basic
  },
  old: {
    sd: 50000,
    slabs: {
      below60: [[250000, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]],
      '60to80': [[300000, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]],
      '80plus': [[500000, 0], [1000000, 0.20], [Infinity, 0.30]],
    },
    rebateUpTo: 500000,                         // rebate up to 12,500
    relief: false,
    surcharge: [[5e6, 0.10], [1e7, 0.15], [2e7, 0.25], [5e7, 0.37]],
    npsMax: 0.10,
    c80: 150000, nps1b: 50000, homeLoan: 200000, d80: 100000,
  },
  cess: 0.04,
};
const GRATUITY = 0.0481;    // 15 days' basic for each year of 26 working days: 15/26/12
const PF_RATE = 0.12, PF_CAP = 1800 * 12;   // 12% of basic, or of the 15,000 wage ceiling

function slabTax(income, slabs) {
  let tax = 0, from = 0;
  for (const [to, rate] of slabs) {
    if (income > from) tax += (Math.min(income, to) - from) * rate;
    from = to;
  }
  return tax;
}

// The tax on a taxable income in one regime, step by step.
function taxFor(income, regime, age = 'below60') {
  const r = TAX[regime], slabs = regime === 'old' ? r.slabs[age] || r.slabs.below60 : r.slabs;
  income = Math.max(0, Math.round(income / 10) * 10);    // the law rounds income to the nearest 10
  const base = (x) => {
    const s = slabTax(x, slabs);
    if (x <= r.rebateUpTo) return 0;
    return r.relief ? Math.min(s, x - r.rebateUpTo) : s;
  };
  // surcharge on a high income, with relief: crossing a step may not cost more than the income above it
  const total = (x) => {
    const b = base(x);
    let i = r.surcharge.length - 1;
    while (i >= 0 && x <= r.surcharge[i][0]) i--;
    if (i < 0) return b;
    const [step, rate] = r.surcharge[i];
    return Math.min(b * (1 + rate), total(step) + (x - step));
  };
  const slab = slabTax(income, slabs), afterRebate = base(income), withSurcharge = total(income);
  const cess = withSurcharge * TAX.cess;
  return {
    income, slab,
    rebate: slab - afterRebate,                 // rebate and its marginal relief
    surcharge: withSurcharge - afterRebate,     // after its marginal relief
    cess, total: Math.round(withSurcharge + cess),
  };
}

// v: the inputs. Money is per year except rent (per month).
function salary(v) {
  const ctc = Math.max(0, +v.ctc || 0);
  const basic = ctc * Math.min(90, Math.max(10, +v.basicPct || 50)) / 100;
  const pfOf = b => v.pf === 'none' ? 0 : v.pf === 'cap' ? Math.min(b * PF_RATE, PF_CAP) : b * PF_RATE;
  const employerPF = pfOf(basic);
  const gratuity = v.gratuity === false ? 0 : basic * GRATUITY;
  const npsRate = Math.min(14, Math.max(0, +v.npsPct || 0)) / 100;
  const employerNPS = basic * npsRate;
  const gross = Math.max(0, ctc - employerPF - gratuity - employerNPS);
  const hra = Math.min(basic * (v.metro === false ? 0.4 : 0.5), Math.max(0, gross - basic));
  const special = Math.max(0, gross - basic - hra);
  const employeePF = employerPF;
  const pt = Math.min(gross, Math.max(0, +v.pt || 0));

  // New regime: standard deduction only (employer NPS within 14% of basic is not taxed).
  const nNps = Math.max(0, employerNPS - basic * TAX.new.npsMax);
  const nTaxable = Math.max(0, gross + nNps - TAX.new.sd);
  // Old regime: HRA, professional tax and the chapter VI-A deductions too.
  const rent = Math.max(0, +v.rent || 0) * 12;
  const hraExempt = Math.max(0, Math.min(hra, rent - basic * 0.1, basic * (v.metro === false ? 0.4 : 0.5)));
  const c80 = Math.min(TAX.old.c80, employeePF + Math.max(0, +v.c80 || 0));
  const d80 = Math.min(TAX.old.d80, Math.max(0, +v.d80 || 0));
  const nps1b = Math.min(TAX.old.nps1b, Math.max(0, +v.nps1b || 0));
  const homeLoan = Math.min(TAX.old.homeLoan, Math.max(0, +v.homeLoan || 0));
  const oNps = Math.max(0, employerNPS - basic * TAX.old.npsMax);
  const oTaxable = Math.max(0, gross + oNps - hraExempt - Math.min(TAX.old.sd, gross) - pt - c80 - d80 - nps1b - homeLoan);

  const regimes = {};
  for (const [name, taxable] of [['new', nTaxable], ['old', oTaxable]]) {
    const t = taxFor(taxable, name, v.age);
    regimes[name] = { ...t, taxable, inHand: gross - employeePF - pt - t.total };
  }
  return {
    ctc, basic, hra, special, gross, employerPF, gratuity, employerNPS, employeePF, pt,
    hraExempt, c80, d80, nps1b, homeLoan, nNps, oNps, regimes,
    best: regimes.old.total < regimes.new.total ? 'old' : 'new',
  };
}

/* ---------- Salary hike: the salary parts of a letter, every month ----------
   p: { basic, allow, bonus, perf, pf, gratuity, other }, o: { pt (a year), regime, age }.
   Your PF is taken as equal to the company's, as it is in most companies. */
const HIKE_PARTS = ['basic', 'allow', 'bonus', 'perf', 'pf', 'gratuity', 'other'];
function hikeSide(p, o) {
  const x = Object.fromEntries(HIKE_PARTS.map(k => [k, Math.max(0, +p[k] || 0)]));
  const fixed = x.basic + x.allow + x.bonus, gross = fixed + x.perf, ctc = gross + x.pf + x.gratuity + x.other;
  const year = gross * 12, employeePF = x.pf, pt = Math.min(year, Math.max(0, +o.pt || 0));
  const taxable = o.regime === 'old'
    ? Math.max(0, year - Math.min(TAX.old.sd, year) - pt - Math.min(TAX.old.c80, employeePF * 12))
    : Math.max(0, year - TAX.new.sd);
  const tax = taxFor(taxable, o.regime === 'old' ? 'old' : 'new', o.age).total;
  // the tax is spread over 12 months; the performance bonus is not in the monthly in-hand pay
  return { ...x, fixed, gross, ctc, employeePF, pt, taxable, tax, inHand: fixed - employeePF - pt / 12 - tax / 12 };
}

/* ---------- CTC for an in-hand pay: the smallest CTC that gives it ---------- */
function ctcFor(inHandMonth, v, regime) {
  const get = ctc => salary({ ...v, ctc }).regimes[regime].inHand / 12;
  if (!(inHandMonth > 0)) return 0;
  let lo = 0, hi = 1e6;
  while (get(hi) < inHandMonth && hi < 1e11) hi *= 2;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (get(mid) >= inHandMonth) hi = mid; else lo = mid; }
  return Math.ceil(hi);
}

/* ---------- Gratuity (Payment of Gratuity Act, kept by the Code on Social Security, 2020) ----------
   g: { basic (a month, with DA), gross (a month, optional), years, months, type: 'permanent'|'fixed', act: 'yes'|'no' } */
const GRATUITY_CAP = 2000000;          // the most the law gives, and the most that is tax-free in a private job
function gratuityOf(g) {
  const basic = Math.max(0, +g.basic || 0), gross = Math.max(0, +g.gross || 0);
  const years = Math.max(0, Math.floor(+g.years || 0)), months = Math.min(11, Math.max(0, Math.floor(+g.months || 0)));
  const service = years + months / 12, fixed = g.type === 'fixed', act = g.act !== 'no';
  const need = fixed ? 1 : 5;
  // the labour codes count at least half of the pay as wages
  const wages = Math.max(basic, gross / 2);
  // under the Act a part year over 6 months counts as a full year (pro rata on a fixed-term contract);
  // a company outside the Act gives half a month for each completed year
  const counted = !act ? years : fixed ? service : years + (months > 6 ? 1 : 0);
  const factor = act ? 15 / 26 : 15 / 30;
  const full = wages * factor * counted, eligible = service >= need;
  const amount = eligible ? Math.min(full, GRATUITY_CAP) : 0;
  // the tax-free part still uses basic and DA only
  const taxFree = Math.min(amount, GRATUITY_CAP, basic * factor * counted);
  return { service, years, months, need, wages, counted, factor, eligible, amount, overCap: eligible && full > GRATUITY_CAP, taxFree, taxable: amount - taxFree };
}

/* ---------- Leaving a job: the full and final settlement, before income tax ----------
   f: { gross, basic (a month), days (worked, not paid), leave (days), leaveBase: 'basic26'|'basic30'|'gross30',
        notice, served (days), recover: 'gross'|'basic'|'none', bonus, otherIn, otherOut, years, months, type } */
function settlementOf(f) {
  const gross = Math.max(0, +f.gross || 0), basic = Math.max(0, +f.basic || 0);
  const pay = gross / 30 * Math.max(0, +f.days || 0);
  const leaveRate = f.leaveBase === 'gross30' ? gross / 30 : f.leaveBase === 'basic30' ? basic / 30 : basic / 26;
  const leave = leaveRate * Math.max(0, +f.leave || 0);
  const short = Math.max(0, (+f.notice || 0) - (+f.served || 0));
  const recover = f.recover === 'none' ? 0 : (f.recover === 'basic' ? basic : gross) / 30 * short;
  const grat = gratuityOf({ basic, gross, years: f.years, months: f.months, type: f.type, act: 'yes' });
  const bonus = Math.max(0, +f.bonus || 0), otherIn = Math.max(0, +f.otherIn || 0), otherOut = Math.max(0, +f.otherOut || 0);
  return { pay, leaveRate, leave, short, recover, grat, bonus, otherIn, otherOut, total: pay + leave + grat.amount + bonus + otherIn - recover - otherOut };
}

/* ---------- PF at retirement ----------
   p: { age, retire, balance, basic (a month), pf: '12'|'cap', growth (% a year), rate (% a year), vpf (% of basic), past (years in PF so far) }
   The company's 12% splits: 8.33% of basic up to ₹15,000 (at most ₹1,250) goes to the pension (EPS), the rest to your PF. */
const PF_WAGE_CAP = 15000, EPS_MAX = 1250;
function pfAt(p) {
  const age = Math.max(15, Math.floor(+p.age || 0)), retire = Math.max(age, Math.floor(+p.retire || 58));
  const rate = Math.max(0, +p.rate || 0) / 100, growth = Math.max(0, +p.growth || 0) / 100, vpf = Math.max(0, +p.vpf || 0) / 100;
  let balance = Math.max(0, +p.balance || 0), basic = Math.max(0, +p.basic || 0), yours = 0, company = 0, interest = 0;
  const years = [];
  for (let a = age; a < retire; a++) {
    const wage = p.pf === 'cap' ? Math.min(basic, PF_WAGE_CAP) : basic;
    const eps = Math.min(EPS_MAX, Math.min(basic, PF_WAGE_CAP) * 0.0833);
    const mine = wage * 0.12 + basic * vpf, theirs = Math.max(0, wage * 0.12 - eps);
    let gained = 0;
    // interest on the balance of each month, added at the end of the year (as EPFO does)
    for (let m = 0; m < 12; m++) { balance += mine + theirs; gained += balance * rate / 12; }
    balance += gained; yours += mine * 12; company += theirs * 12; interest += gained;
    years.push({ age: a + 1, basic, yours: mine * 12, company: theirs * 12, interest: gained, balance });
    basic *= 1 + growth;
  }
  // EPS pension at 58: pensionable salary (at most ₹15,000) x service / 70, from 10 years of service; 2 years more from 20
  const service = Math.max(0, +p.past || 0) + (retire - age);
  const pension = service >= 10 && retire >= 58 ? PF_WAGE_CAP * (Math.min(35, service) + (service >= 20 ? 2 : 0)) / 70 : 0;
  return { years, corpus: balance, start: Math.max(0, +p.balance || 0), yours, company, interest, service, pension };
}

/* ---------- A day's pay, leave without pay and overtime ----------
   d: { gross, basic (a month), div (days a month: 30, 26, 31 or 28), lop (days), hours (a day), ot (hours), otBase: 'law'|'gross' } */
function dayPayOf(d) {
  const gross = Math.max(0, +d.gross || 0), basic = Math.max(0, +d.basic || 0), div = +d.div || 30, hours = Math.max(1, +d.hours || 8);
  const perDay = gross / div, lop = perDay * Math.max(0, +d.lop || 0);
  // overtime is paid at twice the ordinary wages: basic and DA, at least half of the pay under the labour codes
  const otWage = d.otBase === 'gross' ? gross : Math.max(basic, gross / 2);
  const otHour = otWage / div / hours * 2, ot = otHour * Math.max(0, +d.ot || 0);
  return { perDay, perHour: perDay / hours, lop, otWage, otHour, ot, net: gross - lop + ot };
}

if (typeof module !== 'undefined') module.exports = { TAX, taxFor, salary, slabTax, hikeSide, ctcFor, gratuityOf, settlementOf, pfAt, dayPayOf };

/* ---------- The page ---------- */

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const money = x => (x < 0 ? '−₹' : '₹') + inr.format(Math.abs(Math.round(x)));
  const trim = x => String(+x.toFixed(2));
  const words = x => { x = Math.round(x); return x >= 1e7 ? trim(x / 1e7) + ' Crore' : x >= 1e5 ? trim(x / 1e5) + ' Lakh' : x >= 1e3 ? trim(x / 1e3) + ' Thousand' : ''; };

  const DEFAULTS = { ctc: 1200000, basicPct: 50, pf: '12', gratuity: 'yes', metro: 'yes', pt: '2500', age: 'below60', rent: 0, c80: 0, d80: 0, nps1b: 0, homeLoan: 0, npsPct: 0, view: '',
    tab: 'pay', hikeMode: 'ctc', hikeCtc0: 1200000, hikeCtc1: 1320000, hikePct: 10, hikePer: 'month', hikeRegime: 'new', h0: null, h1: null, sets: {},
    rv_inHand: 80000,
    g_basic: null, g_gross: 0, g_years: 5, g_months: 0, g_type: 'permanent', g_act: 'yes',
    f_gross: null, f_basic: null, f_days: 15, f_leave: 15, f_leaveBase: 'basic26', f_notice: 60, f_served: 60, f_recover: 'gross', f_bonus: 0, f_otherIn: 0, f_otherOut: 0, f_years: 3, f_months: 0, f_type: 'permanent',
    p_age: 30, p_retire: 58, p_balance: 200000, p_basic: null, p_pf: '12', p_growth: 5, p_rate: 8.25, p_vpf: 0, p_past: 5,
    d_gross: null, d_basic: null, d_div: '30', d_lop: 1, d_hours: 8, d_ot: 0, d_otBase: 'law' };
  // the second set of the hike view, for comparing two offers
  const OFFERS = { hikeMode: 'ctc', hikeCtc0: 1200000, hikeCtc1: 1400000, hikePct: 16.67, hikePer: 'month', hikeRegime: 'new', h0: null, h1: null };
  const SET_KEYS = Object.keys(OFFERS);
  // [key, label, hint, kind, slider min, slider max, step]; typed values may go past the slider
  const FIELDS = {
    mainFields: [['ctc', 'CTC', 'Cost to company, every year', 'money', 100000, 10000000, 10000], ['basicPct', 'Basic pay', 'Part of the CTC', 'pct', 30, 70, 1]],
    oldFields: [['rent', 'House rent', 'Every month, for the HRA exemption', 'money', 0, 150000, 500],
      ['c80', 'PPF, ELSS, LIC, tuition fees, home loan principal', 'Every year (80C). Your PF is already counted', 'money', 0, 150000, 1000],
      ['d80', 'Health insurance', 'Every year (80D)', 'money', 0, 100000, 1000],
      ['nps1b', 'Your own NPS', 'Every year, extra (80CCD(1B))', 'money', 0, 50000, 1000],
      ['homeLoan', 'Home loan interest', 'Every year, own house', 'money', 0, 200000, 1000]],
    npsFields: [['npsPct', 'Employer NPS', 'Part of basic', 'pct', 0, 14, 1]],
    hikeCtcFields: [['hikeCtc0', 'Current CTC', 'Every year', 'money', 100000, 10000000, 10000],
      ['hikePct', 'Hike', 'More than the current CTC', 'hike', 0, 50, 0.5],
      ['hikeCtc1', 'Revised CTC', 'Every year', 'money', 100000, 10000000, 10000]],
    ctcFields: [['rv_inHand', 'In-hand pay you want', 'Every month, after PF and tax', 'money', 10000, 500000, 1000]],
    gratFields: [['g_basic', 'Basic pay', 'Every month, with DA if you get it', 'money', 5000, 300000, 500],
      ['g_gross', 'Gross salary (optional)', 'Every month. If basic is less than half of it, half counts', 'money', 0, 600000, 500],
      ['g_years', 'Years of service', 'Completed years', 'num', 0, 40, 1, 'years'],
      ['g_months', 'And months', 'Past the completed years', 'num', 0, 11, 1, 'months']],
    ffPay: [['f_gross', 'Gross salary', 'Every month', 'money', 5000, 600000, 500], ['f_basic', 'Basic pay', 'Every month', 'money', 2500, 300000, 500],
      ['f_days', 'Days worked, not yet paid', 'In your last month', 'num', 0, 31, 1, 'days']],
    ffLeave: [['f_leave', 'Earned leave left', 'Leave your company pays out', 'num', 0, 300, 1, 'days']],
    ffNotice: [['f_notice', 'Days in your letter', 'The full notice period', 'num', 0, 180, 1, 'days'], ['f_served', 'Days you serve', 'Of the notice period', 'num', 0, 180, 1, 'days']],
    ffGrat: [['f_years', 'Years of service', 'Completed years', 'num', 0, 40, 1, 'years'], ['f_months', 'And months', 'Past the completed years', 'num', 0, 11, 1, 'months']],
    ffOther: [['f_bonus', 'Bonus still due', 'Variable pay, incentive', 'money', 0, 1000000, 1000],
      ['f_otherIn', 'Other money due', 'Expense claims, reimbursements', 'money', 0, 500000, 500],
      ['f_otherOut', 'Other money taken back', 'Advance, joining bonus to return, assets', 'money', 0, 1000000, 500]],
    pfFields: [['p_age', 'Your age', 'Today', 'num', 18, 60, 1, 'years'], ['p_retire', 'Retirement age', 'PF is paid at 58 in most jobs', 'num', 40, 70, 1, 'years'],
      ['p_balance', 'PF balance today', 'In your EPFO passbook', 'money', 0, 5000000, 5000], ['p_basic', 'Basic pay', 'Every month, with DA', 'money', 5000, 300000, 500]],
    pfMoreFields: [['p_growth', 'Salary growth', 'Every year', 'pct', 0, 20, 0.5], ['p_rate', 'PF interest', 'Every year (8.25% for 2025-26)', 'pct', 5, 12, 0.05],
      ['p_vpf', 'Extra PF from you (VPF)', 'Part of basic, optional', 'pct', 0, 88, 1], ['p_past', 'Years in PF so far', 'For the pension', 'num', 0, 40, 1, 'years']],
    leaveFields: [['d_gross', 'Gross salary', 'Every month', 'money', 5000, 600000, 500], ['d_basic', 'Basic pay', 'Every month, with DA', 'money', 2500, 300000, 500],
      ['d_lop', 'Leave without pay', 'This month', 'num', 0, 31, 0.5, 'days'], ['d_hours', 'Working hours', 'In a day', 'num', 4, 12, 0.5, 'hours'],
      ['d_ot', 'Overtime', 'Hours this month', 'num', 0, 200, 0.5, 'hours']],
  };
  const HARD = { money: 1e10, pct: 100, hike: 1000, num: 1e4 };
  const refresh = {};    // key -> shows v[key] in its field again

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('salary')) || {}; } catch {}
  const v = { ...DEFAULTS, ...saved };
  // the money boxes of the other tabs start from the CTC split of the first tab
  {
    const s = salary({ ...v, gratuity: v.gratuity !== 'no', metro: v.metro !== 'no', pt: +v.pt });
    const basic = Math.round(s.basic / 12 / 100) * 100, gross = Math.round(s.gross / 12 / 100) * 100;
    for (const [k, x] of [['g_basic', basic], ['f_basic', basic], ['p_basic', basic], ['d_basic', basic], ['f_gross', gross], ['d_gross', gross]]) if (v[k] == null) v[k] = x;
  }
  const store = () => { try { localStorage.setItem('salary', JSON.stringify(v)); } catch {} };

  for (const [box, list] of Object.entries(FIELDS)) for (const [key, label, hint, kind, min, max, step, unit] of list) {
    const field = document.createElement('div');
    field.className = 'field';
    field.innerHTML = `<div class="line"><label for="f-${key}">${label}${hint ? `<small>${hint}</small>` : ''}</label><div class="box">${kind === 'money' ? '<span>₹</span>' : ''}<input id="f-${key}" type="number" inputmode="decimal" min="0">${kind === 'num' ? `<span>${unit}</span>` : kind !== 'money' ? '<span>%</span>' : ''}</div></div>
      <input type="range" aria-label="${label}" min="${min}" max="${max}" step="${step}"><small class="words"></small>`;
    const [number, range] = field.querySelectorAll('input');
    const showWords = () => { field.querySelector('.words').textContent = kind === 'money' ? words(v[key] || 0) : ''; };
    if (kind !== 'money') field.querySelector('.words').hidden = true;
    (refresh[key] = () => { number.value = v[key]; range.value = v[key]; showWords(); })();
    number.oninput = () => { v[key] = number.value === '' ? 0 : Math.min(+number.value, HARD[kind]); range.value = v[key]; showWords(); linked(key); update(); };
    number.onblur = () => { if (+number.value !== v[key]) number.value = v[key]; };
    range.oninput = () => { v[key] = +range.value; number.value = range.value; showWords(); linked(key); update(); };
    $(box).append(field);
  }
  // the old regime and NPS boxes start open when something is filled in
  if (FIELDS.oldFields.some(f => v[f[0]] > 0) || v.age !== 'below60') $('oldBox').open = true;
  if (v.npsPct > 0) $('npsBox').open = true;

  const marks = {};      // key -> marks the chosen chip again
  for (const group of document.querySelectorAll('.chips[data-key]')) {
    const key = group.dataset.key;
    const mark = marks[key] = () => { for (const b of group.children) b.setAttribute('aria-pressed', String(b.dataset.value === String(v[key]))); };
    group.onclick = e => { const b = e.target.closest('button'); if (!b) return; v[key] = b.dataset.value; mark(); update(); };
    mark();
  }
  $('regimes').onclick = e => { const b = e.target.closest('button'); if (!b) return; v.view = b.dataset.regime; update(); };

  const row = (cells, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
  const NAME = { new: 'New regime', old: 'Old regime' };

  function updatePay() {
    const s = salary({ ...v, gratuity: v.gratuity !== 'no', metro: v.metro !== 'no', pt: +v.pt });
    const view = s.regimes[v.view] ? v.view : s.best, r = s.regimes[view], other = s.regimes[view === 'new' ? 'old' : 'new'];
    const save = Math.abs(s.regimes.new.total - s.regimes.old.total);

    $('hero').textContent = money(r.inHand / 12);
    $('heroSub').textContent = `With the ${view} tax regime · ${money(r.inHand)} a year in hand`;
    for (const b of $('regimes').children) {
      const k = b.dataset.regime, x = s.regimes[k];
      const tag = !save ? 'Same tax in both' : k === s.best ? `Better: saves ${money(save)} a year` : `${money(save)} more tax a year`;
      b.setAttribute('aria-pressed', String(k === view));
      b.innerHTML = `<b>${NAME[k]}</b><span class="num">${money(x.inHand / 12)}</span><small>in hand a month · tax ${money(x.total)} a year</small><small class="${save && k === s.best ? 'best' : ''}">${tag}</small>`;
    }

    // where the CTC goes, every year
    const keep = s.employerPF + s.employeePF + s.gratuity + s.employerNPS;
    const parts = [[r.inHand, 'In-hand salary', ''], [r.total, 'Income tax', ''], [keep, ['PF', s.gratuity > 0.5 && 'gratuity', s.employerNPS > 0.5 && 'NPS'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1'), 'savings you get later'], [s.pt, 'Professional tax', '']];
    const sum = parts.reduce((a, p) => a + p[0], 0) || 1;
    parts.forEach(([x], i) => { $('bar' + (i + 1)).style.flex = String(Math.max(0, x) / sum); });
    $('rows').innerHTML = parts.map(([x, label, hint], i) => x > 0.5 || i < 2 ? `<div><span class="sw s${i + 1}"></span>${label}${hint ? ` <small>${hint}</small>` : ''}<b>${money(x)}</b></div>` : '').join('')
      + `<div class="total">Your CTC, every year<b>${money(s.ctc)}</b></div>`;

    // salary structure: what makes up the CTC, and what is taken from the salary
    const line = (label, x, cls = '', hint = '') => x > 0.5 || cls || label === 'Income tax' ? row([label + (hint ? `<small>${hint}</small>` : ''), money(x / 12), money(x)], cls) : '';
    $('structTitle').textContent = `Salary structure (${NAME[view].toLowerCase()})`;
    $('struct').innerHTML = line('Basic pay', s.basic) + line('House rent allowance (HRA)', s.hra) + line('Special allowance', s.special, '', 'The rest of the salary')
      + line('Gross salary', s.gross, 'sum')
      + line('Company\'s PF', s.employerPF) + line('Gratuity', s.gratuity, '', 'Kept for when you leave') + line('Company\'s NPS', s.employerNPS)
      + line('CTC', s.ctc, 'sum')
      + row(['Taken from the gross salary', '', ''], 'head')
      + line('Your PF', s.employeePF) + line('Professional tax', s.pt) + line('Income tax', r.total, '', NAME[view])
      + line('In-hand salary', r.inHand, 'sum');

    // the tax, side by side
    const n = s.regimes.new, o = s.regimes.old, dash = '—';
    const both = (label, a, b, hint = '', cls = '') => row([label + (hint ? `<small>${hint}</small>` : ''), a, b], cls);
    const minus = x => x > 0.5 ? money(-x) : dash;
    $('taxTable').innerHTML = both('Gross salary', money(s.gross), money(s.gross))
      + (s.nNps + s.oNps > 0.5 ? both('Company\'s NPS above the tax-free part', s.nNps > 0.5 ? money(s.nNps) : dash, s.oNps > 0.5 ? money(s.oNps) : dash) : '')
      + both('Standard deduction', minus(TAX.new.sd), minus(Math.min(TAX.old.sd, s.gross)))
      + both('HRA exemption', dash, minus(s.hraExempt), s.hraExempt > 0.5 ? '' : 'Add your rent above')
      + (s.pt ? both('Professional tax', dash, minus(s.pt)) : '')
      + both('80C: your PF and investments', dash, minus(s.c80), 'Up to ₹1,50,000')
      + (s.d80 ? both('80D: health insurance', dash, minus(s.d80)) : '')
      + (s.nps1b ? both('Your own NPS', dash, minus(s.nps1b)) : '')
      + (s.homeLoan ? both('Home loan interest', dash, minus(s.homeLoan)) : '')
      + both('Taxable income', money(n.taxable), money(o.taxable), '', 'sum')
      + both('Tax on the slabs', money(n.slab), money(o.slab))
      + (n.rebate + o.rebate > 0.5 ? both('Rebate', minus(n.rebate), minus(o.rebate), `No tax up to ₹${inr.format(TAX.new.rebateUpTo)} (new) or ₹${inr.format(TAX.old.rebateUpTo)} (old)`) : '')
      + (n.surcharge + o.surcharge > 0.5 ? both('Surcharge', money(n.surcharge), money(o.surcharge), 'On income over ₹50 lakh') : '')
      + both('Cess (4%)', money(n.cess), money(o.cess))
      + row(['Income tax', `<span class="${s.best === 'new' && save ? 'win' : ''}">${money(n.total)}</span>`, `<span class="${s.best === 'old' && save ? 'win' : ''}">${money(o.total)}</span>`], 'sum')
      + both('In-hand salary every month', money(n.inHand / 12), money(o.inHand / 12));
  }

  /* ---------- Salary hike ---------- */

  // the hike % and the revised CTC follow each other
  function linked(key) {
    if (key === 'hikePct') { v.hikeCtc1 = Math.round(v.hikeCtc0 * (1 + v.hikePct / 100)); refresh.hikeCtc1(); }
    else if (key === 'hikeCtc0' || key === 'hikeCtc1') { v.hikePct = v.hikeCtc0 > 0 ? +((v.hikeCtc1 / v.hikeCtc0 - 1) * 100).toFixed(2) : 0; refresh.hikePct(); }
  }

  const ROWS = [ // [part, label, hint]; sums come after the part named
    ['basic', 'Basic pay', ''], ['allow', 'Allowances', 'HRA, special and others'], ['bonus', 'Fixed bonus', 'Ex-gratia, statutory bonus'],
    ['=fixed', 'Fixed salary'], ['perf', 'Performance bonus', 'Variable pay'], ['=gross', 'Gross salary'],
    ['pf', 'Company\'s PF', ''], ['gratuity', 'Gratuity', ''], ['other', 'Other benefits', 'Insurance, NPS, meal card'], ['=ctc', 'CTC'],
  ];
  const payOpts = ctc => salary({ ...v, ctc, gratuity: v.gratuity !== 'no', metro: v.metro !== 'no', pt: +v.pt });
  // the parts of a CTC as the In-hand tab splits it, every month
  const partsOf = ctc => { const s = payOpts(ctc); return { basic: s.basic / 12, allow: (s.hra + s.special) / 12, bonus: 0, perf: 0, pf: s.employerPF / 12, gratuity: s.gratuity / 12, other: s.employerNPS / 12 }; };
  const empty = p => !p || HIKE_PARTS.every(k => !(+p[k] > 0));
  const round = p => Object.fromEntries(HIKE_PARTS.map(k => [k, Math.round(+p[k] || 0)]));

  // the grid of inputs: one row per part, current and revised
  const per = () => v.hikePer === 'year' ? 12 : 1;
  const cells = {};
  $('hikeGrid').innerHTML = ROWS.map(([k, label, hint]) => k[0] === '='
    ? `<tr class="sum"><td>${label}</td><td data-sum="${k.slice(1)}0"></td><td data-sum="${k.slice(1)}1"></td></tr>`
    : `<tr><td>${label}${hint ? `<small>${hint}</small>` : ''}</td>${[0, 1].map(i => `<td><input type="number" inputmode="decimal" min="0" data-part="${k}" data-side="${i}" aria-label="${label}, ${i ? 'revised' : 'current'}"></td>`).join('')}</tr>`).join('');
  for (const input of $('hikeGrid').querySelectorAll('input')) {
    const side = 'h' + input.dataset.side, k = input.dataset.part;
    (cells[side + k] = input).oninput = () => { v[side] = { ...v[side] }; v[side][k] = input.value === '' ? 0 : Math.min(+input.value, 1e9) / per(); update(); };
  }
  const fillGrid = () => { for (const i of [0, 1]) for (const k of HIKE_PARTS) { const x = (v['h' + i] || {})[k] || 0; cells[`h${i}${k}`].value = x ? Math.round(x * per()) : ''; } };
  const startFull = () => {
    if (empty(v.h0)) v.h0 = round(partsOf(v.hikeCtc0));
    if (empty(v.h1)) v.h1 = round(partsOf(v.hikeCtc1));
    shown = '';
  };

  $('swapBtn').onclick = () => { [v.h0, v.h1] = [v.h1, v.h0]; fillGrid(); update(); };
  $('clearBtn').onclick = () => { v.h0 = round({}); v.h1 = round({}); fillGrid(); update(); cells.h0basic.focus(); };

  // both sides in one shape, every month
  function sides() {
    const o = { pt: +v.pt, regime: v.hikeRegime, age: v.age };
    if (v.hikeMode === 'full') return [hikeSide(v.h0 || {}, o), hikeSide(v.h1 || {}, o)];
    return [v.hikeCtc0, v.hikeCtc1].map(ctc => {
      const s = payOpts(ctc), r = s.regimes[v.hikeRegime === 'old' ? 'old' : 'new'], p = partsOf(ctc);
      return { ...p, fixed: s.gross / 12, gross: s.gross / 12, ctc: ctc / 12, employeePF: s.employeePF / 12, pt: s.pt, tax: r.total, inHand: r.inHand / 12 };
    });
  }

  const pct = (a, b) => a > 0 ? (b / a - 1) * 100 : 0;
  const pctText = x => (x < 0 ? '−' : '+') + trim(Math.abs(x)).replace(/(\.\d)$/, '$1') + '%';
  const plus = x => Math.abs(x) < 0.5 ? '₹0' : (x < 0 ? '−₹' : '+₹') + inr.format(Math.abs(Math.round(x)));
  const change = (a, b, show = true) => `${plus(b - a)}${show && a > 0 && Math.abs(b - a) >= 0.5 ? `<small>${pctText(pct(a, b))}</small>` : ''}`;
  const list = names => names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || '';

  const offers = () => v.tab === 'offers';
  const sideNames = () => offers() ? ['offer A', 'offer B'] : ['current', 'revised'];
  const cap = t => t[0].toUpperCase() + t.slice(1);
  const setLabel = (key, text) => { $('f-' + key).closest('.field').querySelector('label').firstChild.nodeValue = text; };
  function labelHike() {
    const [A, B] = sideNames().map(cap), o = offers();
    for (const el of document.querySelectorAll('.colA')) el.textContent = A;
    for (const el of document.querySelectorAll('.colB')) el.textContent = B;
    for (const el of document.querySelectorAll('.colC')) el.textContent = o ? 'Difference' : 'Change';
    setLabel('hikeCtc0', o ? 'CTC of offer A' : 'Current CTC'); setLabel('hikeCtc1', o ? 'CTC of offer B' : 'Revised CTC');
    $('f-hikePct').closest('.field').hidden = o;
    $('picNote').firstChild.nodeValue = o ? 'Photos or screenshots of the salary tables in both offer letters: pick both together, or one after the other. They are read on this device and not sent anywhere.'
      : 'A photo or screenshot of the salary table in your letter, with the current and revised salary. It is read on this device and not sent anywhere.';
    $('raiseLabel').textContent = o ? 'Where the difference goes, every year' : 'Where the raise goes, every year';
    for (const input of $('hikeGrid').querySelectorAll('input')) input.setAttribute('aria-label', input.closest('tr').firstChild.firstChild.nodeValue + ', ' + sideNames()[input.dataset.side]);
    $('picStatus').hidden = true;
  }

  function updateHike() {
    const full = v.hikeMode === 'full', o = offers();
    $('hikeCtc').hidden = full; $('hikeFull').hidden = !full;
    const [a, b] = sides();
    for (const i of [0, 1]) for (const k of ['fixed', 'gross', 'ctc']) $('hikeGrid').querySelector(`[data-sum="${k}${i}"]`).textContent = money([a, b][i][k] * per());
    $('hikeGrid').querySelector('tr:last-child td').textContent = v.hikePer === 'year' ? 'CTC, every year' : 'CTC, every month';

    const up = (b.ctc - a.ctc) * 12, hikePct = pct(a.ctc, b.ctc);
    const none = !(a.ctc > 0) || !(b.ctc > 0);
    const hand = b.inHand - a.inHand;
    if (o) {
      $('hikeHero').textContent = !none ? plus(hand) : '—';
      $('hikeHeroWord').textContent = 'In hand every month with offer B';
      $('hikeSub').textContent = !none ? `Compared with offer A · CTC ${Math.abs(up) < 1 ? 'the same' : `${pctText(hikePct)} (${plus(up)} a year)`}` : `Fill in offer ${a.ctc > 0 ? 'B' : 'A'}`;
    } else {
      $('hikeHero').textContent = !none ? pctText(hikePct).replace('+', '') : '—';
      $('hikeHeroWord').textContent = hikePct < -0.004 ? 'Your salary goes down' : 'Your hike';
      $('hikeSub').textContent = !none ? `${up < 0 ? money(-up / 12) + ' less' : money(up / 12) + ' more'} a month · ${up < 0 ? money(-up) + ' less' : money(up) + ' more'} a year (CTC)` : `Fill in the ${a.ctc > 0 ? 'revised' : 'current'} salary`;
    }
    const salaryName = full ? 'Fixed salary' : 'Gross salary';
    $('hikeSum').innerHTML = row(['CTC, every year', money(a.ctc * 12), money(b.ctc * 12), change(a.ctc * 12, b.ctc * 12)])
      + row(['CTC, every month', money(a.ctc), money(b.ctc), plus(b.ctc - a.ctc)])
      + row([`${salaryName}, every month`, money(a.fixed), money(b.fixed), change(a.fixed, b.fixed)])
      + row(['In-hand, every month', money(a.inHand), money(b.inHand), change(a.inHand, b.inHand)], 'sum');

    // where the raise goes, every year
    const parts = [[(b.inHand - a.inHand) * 12, 'In-hand salary'], [b.tax - a.tax, 'Income tax'],
      [(b.pf + b.employeePF + b.gratuity + b.other - a.pf - a.employeePF - a.gratuity - a.other) * 12, a.other + b.other >= 0.5 ? 'PF, gratuity and benefits' : 'PF and gratuity', 'savings you get later'],
      [(b.perf - a.perf) * 12, 'Performance bonus', 'only if it is paid']];
    const say = [[], ['income tax'], a.other + b.other >= 0.5 ? ['PF', 'gratuity', 'other benefits'] : ['PF', 'gratuity'], ['the performance bonus']];
    const pos = parts.reduce((s, p) => s + Math.max(0, p[0]), 0) || 1;
    parts.forEach(([x], i) => { $('hb' + (i + 1)).style.flex = String(Math.max(0, x) / pos); });
    $('hikeRows').innerHTML = parts.map(([x, label, hint], i) => Math.abs(x) >= 0.5 || i === 0 ? `<div><span class="sw s${i + 1}"></span>${label}${hint ? ` <small>${hint}</small>` : ''}<b>${plus(x)}</b></div>` : '').join('')
      + `<div class="total">${o ? 'Difference in CTC' : 'More CTC'}, every year<b>${plus(up)}</b></div>`;

    // the one thing to know
    const rest = parts.flatMap((p, i) => i && p[0] >= 0.5 ? say[i] : []);
    $('hikeSay').textContent = none ? '' : o ? (Math.abs(hand) < 0.5 ? 'Both offers leave the same pay in hand every month.'
        : `Offer ${hand > 0 ? 'B' : 'A'} leaves ${money(Math.abs(hand))} more in hand every month (${money(Math.abs(hand) * 12)} a year)${(hand > 0) !== (up > 0) && Math.abs(up) >= 1 ? `, though offer ${up > 0 ? 'B' : 'A'} has the bigger CTC` : ''}.`)
      : Math.abs(up) < 1 ? 'The CTC stays the same.'
      : up < 0 ? `The revised CTC is ${money(-up)} a year lower.`
      : Math.abs(hand) < 0.5 ? `Your in-hand pay every month stays the same: the raise goes to ${list(rest)}.`
      : hand < 0 ? `Your in-hand pay every month goes down by ${money(-hand)}, though the CTC goes up.`
      : `${money(hand)} more in hand every month, ${Math.round(hand * 12 / up * 100)}% of the raise.${rest.length ? ` The rest goes to ${list(rest)}.` : ''}`;

    // every part, side by side
    const line = (label, x, y, cls = '', hint = '') => (x >= 0.5 || y >= 0.5 || cls) ? row([label + (hint ? `<small>${hint}</small>` : ''), money(x), money(y), change(x, y)], cls) : '';
    $('hikeTable').innerHTML = (full ? line('Basic pay', a.basic, b.basic) + line('Allowances', a.allow, b.allow) + line('Fixed bonus', a.bonus, b.bonus) + line('Fixed salary', a.fixed, b.fixed, 'sum')
      + line('Performance bonus', a.perf, b.perf, '', 'If it is paid in full') + line('Gross salary', a.gross, b.gross, 'sum')
      : line('Basic pay', a.basic, b.basic) + line('HRA and other allowances', a.allow, b.allow) + line('Gross salary', a.gross, b.gross, 'sum'))
      + line('Company\'s PF', a.pf, b.pf) + line('Gratuity', a.gratuity, b.gratuity) + line(full ? 'Other benefits' : 'Company\'s NPS', a.other, b.other)
      + line('CTC', a.ctc, b.ctc, 'sum')
      + row(['Taken from the salary', '', '', ''], 'head')
      + line('Your PF', a.employeePF, b.employeePF) + line('Professional tax', a.pt / 12, b.pt / 12) + line('Income tax', a.tax / 12, b.tax / 12, 'tax', `${NAME[v.hikeRegime === 'old' ? 'old' : 'new']}, a 12th of the year's tax`)
      + line('In-hand salary', a.inHand, b.inHand, 'sum');
    $('hikeTaxNote').textContent = full
      ? (v.hikeRegime === 'old' ? 'Old regime with the standard deduction, professional tax and your PF only. For rent and other savings, use the In-hand and tax tab.' : 'New regime: no tax up to ₹12 lakh of taxable income, with the ₹75,000 standard deduction.')
      : 'The CTC is split as in the In-hand and tax tab (basic pay, PF, gratuity, city and savings there).';
  }

  /* reading a salary letter from a picture */
  const status = (text, kind = '') => { const p = $('picStatus'); p.hidden = !text; p.textContent = text; p.className = 'status ' + kind; };
  let reading = false, lastOne = null;
  async function readPictures(files) {
    files = [...files].filter(f => /^image\//.test(f.type));
    if (!files.length || reading) return;
    reading = true; $('picBtn').disabled = $('camBtn').disabled = true;
    try {
      if (!window.readSalary) await new Promise((ok, fail) => { const s = document.createElement('script'); s.src = 'read.js?v=2'; s.onload = ok; s.onerror = () => fail(new Error('load')); document.head.append(s); });
      const found = [];
      let period = 'month';
      for (const [n, file] of files.entries()) {
        const r = await readSalary(file, m => status(m.step === 'load'
          ? `Getting the reader ready (about 7 MB, only the first time)… ${Math.round((m.progress || 0) * 100)}%`
          : `Reading${files.length > 1 ? ` picture ${n + 1} of ${files.length}` : ' the table'}… ${Math.round(m.done / m.total * 100)}%`));
        found.push(...r.sides); if (r.sides.length) period = r.period;
      }
      if (!found.length) { status('No salary table found in the picture. Try a sharper screenshot of the table, or type the numbers.', 'bad'); return; }
      const withParts = found.filter(s => s.found);
      const msgs = [];
      if (!withParts.length) {
        // only the CTC lines were found
        const ctcOf = s => s.totals.ctcYear || (s.totals.ctcMonth || 0) * 12;
        const ctcs = found.map(ctcOf).filter(x => x > 0);
        if (!ctcs.length) { status('No salary numbers found in the picture. Try a sharper screenshot, or type the numbers.', 'bad'); return; }
        v.hikeMode = 'ctc';
        if (ctcs.length > 1) { v.hikeCtc0 = ctcs[0]; v.hikeCtc1 = ctcs[1]; } else if (v.hikeCtc0 > 0 && ctcs[0] !== v.hikeCtc0) v.hikeCtc1 = ctcs[0]; else v.hikeCtc0 = ctcs[0];
        linked('hikeCtc1'); refresh.hikeCtc0(); refresh.hikeCtc1();
        msgs.push('Only the CTC was found, so the CTC boxes are filled.');
      } else {
        v.hikeMode = 'full'; v.hikePer = period;
        const toMonth = p => Object.fromEntries(HIKE_PARTS.map(k => [k, p[k] / (period === 'year' ? 12 : 1)]));
        let which;
        if (withParts.length >= 2) { v.h0 = toMonth(withParts[0].parts); v.h1 = toMonth(withParts[1].parts); which = `${sideNames()[0]} and ${sideNames()[1]}`; }
        else {
          // one salary: Current first, Revised when the last picture filled Current
          const i = lastOne === 0 ? 1 : 0; lastOne = i;
          v['h' + i] = toMonth(withParts[0].parts);
          if (!i) v.h1 = round({});
          which = `one salary and put it in ${cap(sideNames()[i])} (Swap moves it)${i ? '' : `. Add ${offers() ? 'offer B' : 'the revised one'} the same way, or type it`}`;
        }
        if (withParts.length >= 2) lastOne = null;
        msgs.push(`Read ${which}. Please check the numbers against your letter.`);
        // check against the totals in the picture
        withParts.slice(0, 2).forEach((s, i) => {
          const sum = HIKE_PARTS.reduce((t, k) => t + s.parts[k], 0);
          const ctc = s.totals.ctcMonth && period === 'month' ? s.totals.ctcMonth : s.totals.ctcYear ? s.totals.ctcYear / (period === 'year' ? 1 : 12) : 0;
          if (ctc && Math.abs(sum - ctc) > Math.max(2, ctc * 0.005)) msgs.push(`The ${withParts.length > 1 ? sideNames()[i] : ''} parts add up to ${money(sum)}, but the picture says CTC ${money(ctc)}: one number may be read wrong.`.replace('The  parts', 'The parts'));
        });
      }
      for (const k of ['hikeMode', 'hikePer']) marks[k]();
      shown = 'full-picture'; update();
      status(msgs.join(' '), msgs.length > 1 ? 'warn' : 'ok');
    } catch (e) {
      status(e.message === 'load' || /load/i.test(e.message) ? 'The reader could not be loaded. Check the internet and try again.' : 'The picture could not be read. Try another screenshot, or type the numbers.', 'bad');
    } finally { reading = false; $('picBtn').disabled = $('camBtn').disabled = false; $('picFile').value = $('camFile').value = ''; }
  }
  $('picBtn').onclick = () => $('picFile').click();
  $('picFile').onchange = () => readPictures($('picFile').files);
  // the phone's own camera app: tap to focus, its lenses and zoom, flash
  $('camBtn').onclick = () => $('camFile').click();
  $('camFile').onchange = () => readPictures($('camFile').files);
  const drop = $('hikeIn');
  drop.ondragover = e => { if ([...e.dataTransfer.items].some(i => i.kind === 'file')) { e.preventDefault(); drop.classList.add('drop'); } };
  drop.ondragleave = e => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('drop'); };
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('drop'); readPictures(e.dataTransfer.files); };
  document.addEventListener('paste', e => { if (v.tab !== 'hike' && v.tab !== 'offers') return; const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); readPictures(f); } });

  /* ---------- The smaller tabs: a result card and a table card each ---------- */
  const item = (label, value, hint = '', cls = '') => `<div${cls ? ` class="${cls}"` : ''}>${label}${hint ? ` <small>${hint}</small>` : ''}<b>${value}</b></div>`;
  const swatch = (i, label, value, hint = '') => `<div><span class="sw s${i}"></span>${label}${hint ? ` <small>${hint}</small>` : ''}<b>${value}</b></div>`;
  const bar = list => { const sum = list.reduce((a, x) => a + Math.max(0, x), 0) || 1; return `<div class="split" aria-hidden="true">${list.map((x, i) => `<span class="s${i + 1}" style="flex:${Math.max(0, x) / sum}"></span>`).join('')}</div>`; };
  const card = (id, { label, hero, sub = '', say = '', body = '' }) => { $(id).innerHTML = `<div class="label">${label}</div><div class="big">${hero}</div><p class="subline">${sub}</p>${say ? `<p class="say">${say}</p>` : ''}${body}`; };
  const table = (id, title, heads, rows, note = '') => { $(id).innerHTML = `<h2>${title}</h2><div class="scroll"><table${heads.some(Boolean) ? '' : ' class="info"'}>${heads.some(Boolean) ? `<thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows}</tbody></table></div>${note ? `<p class="note">${note}</p>` : ''}`; };
  const yrs = (y, m = 0) => [y ? `${y} year${y === 1 ? '' : 's'}` : '', m ? `${m} month${m === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ') || '0 years';
  const num = x => trim(x);
  const many = (n, word) => `${num(+n)} ${word}${+n === 1 ? '' : 's'}`;

  function updateCtc() {
    const opts = { ...v, gratuity: v.gratuity !== 'no', metro: v.metro !== 'no', pt: +v.pt };
    const need = { new: ctcFor(v.rv_inHand, opts, 'new'), old: ctcFor(v.rv_inHand, opts, 'old') };
    const best = need.old < need.new ? 'old' : 'new', ctc = need[best], s = salary({ ...opts, ctc }), r = s.regimes[best];
    card('ctcRes', {
      label: 'CTC to ask for, every year', hero: ctc ? money(ctc) : '—',
      sub: ctc ? `${money(ctc / 12)} a month · with the ${best} tax regime` : 'Fill in the in-hand pay you want',
      say: ctc ? `Ask for at least ${money(Math.ceil(ctc / 10000) * 10000)}. That leaves ${money(v.rv_inHand)} in hand every month after PF, professional tax and income tax.` : '',
      body: `<div class="rows">${item('With the new regime', money(need.new), '', best === 'new' ? 'win' : '')}${item('With the old regime', money(need.old), 'with your savings in the first tab', best === 'old' ? 'win' : '')}</div>
        <div class="actions"><button type="button" id="toPay">See this CTC in In-hand and tax</button></div>`,
    });
    $('toPay').onclick = () => { v.ctc = Math.ceil(ctc / 100) * 100; refresh.ctc(); showTab('pay'); scrollTo(0, 0); };
    const line = (label, x, cls = '') => row([label, money(x / 12), money(x)], cls);
    table('ctcMore', `Salary structure at this CTC (${NAME[best].toLowerCase()})`, ['', 'Every month', 'Every year'],
      line('Basic pay', s.basic) + line('House rent allowance (HRA)', s.hra) + (s.special > 0.5 ? line('Special allowance', s.special) : '') + line('Gross salary', s.gross, 'sum')
      + (s.employerPF > 0.5 ? line('Company\'s PF', s.employerPF) : '') + (s.gratuity > 0.5 ? line('Gratuity', s.gratuity) : '') + (s.employerNPS > 0.5 ? line('Company\'s NPS', s.employerNPS) : '') + line('CTC', s.ctc, 'sum')
      + row(['Taken from the gross salary', '', ''], 'head') + (s.employeePF > 0.5 ? line('Your PF', s.employeePF) : '') + (s.pt ? line('Professional tax', s.pt) : '') + line('Income tax', r.total) + line('In-hand salary', r.inHand, 'sum'),
      'Uses the basic pay, PF, gratuity, city and savings of the In-hand and tax tab.');
  }

  function updateGratuity() {
    const g = gratuityOf({ basic: v.g_basic, gross: v.g_gross, years: v.g_years, months: v.g_months, type: v.g_type, act: v.g_act });
    const at = gratuityOf({ basic: v.g_basic, gross: v.g_gross, years: g.need, months: 0, type: v.g_type, act: v.g_act });
    const formula = `${money(g.wages)} × 15 ÷ ${v.g_act === 'no' ? 30 : 26} × ${num(+g.counted.toFixed(2))}`;
    card('gratuityRes', {
      label: 'Your gratuity', hero: g.eligible ? money(g.amount) : 'Not yet',
      sub: g.eligible ? `For ${yrs(g.years, g.months)} of service · paid when you leave` : `Gratuity starts after ${g.need} year${g.need > 1 ? 's' : ''} of service; you have ${yrs(g.years, g.months)}`,
      say: !g.eligible ? `At ${g.need} year${g.need > 1 ? 's' : ''} you would get about ${money(at.amount)}.`
        : g.overCap ? 'The law caps gratuity at ₹20 lakh; anything above is up to your company.'
        : g.taxable > 0.5 ? `${money(g.taxable)} of it is taxed: the tax-free part still counts only basic and DA.` : 'All of it is tax-free.',
      body: `<div class="rows">${item('Wages counted', money(g.wages), 'a month')}${item('Years counted', num(+g.counted.toFixed(2)))}${item('Worked out as', formula)}
        ${g.eligible ? item('Tax-free', money(g.taxFree), '', 'total') + (g.taxable > 0.5 ? item('Taxed with your salary', money(g.taxable)) : '') : ''}</div>`,
    });
    const rows = [1, 3, 5, 10, 15, 20, 25, 30].filter(y => y >= g.need).map(y => { const x = gratuityOf({ basic: v.g_basic, gross: v.g_gross, years: y, type: v.g_type, act: v.g_act }); return row([yrs(y), money(x.amount), money(x.taxFree)]); }).join('');
    table('gratuityMore', 'Gratuity as you stay longer', ['Service', 'Gratuity', 'Tax-free'], rows, 'At today\'s basic pay. Your last basic pay when you leave is what counts, so a raise makes all of it bigger.');
  }

  function updateExit() {
    const f = settlementOf({ gross: v.f_gross, basic: v.f_basic, days: v.f_days, leave: v.f_leave, leaveBase: v.f_leaveBase, notice: v.f_notice, served: v.f_served, recover: v.f_recover, bonus: v.f_bonus, otherIn: v.f_otherIn, otherOut: v.f_otherOut, years: v.f_years, months: v.f_months, type: v.f_type });
    const base = { basic26: 'basic ÷ 26', basic30: 'basic ÷ 30', gross30: 'gross ÷ 30' }[v.f_leaveBase] || 'basic ÷ 26';
    const lines = [
      [f.pay, `Salary for ${many(v.f_days, 'day')}`, 'gross ÷ 30 a day'],
      [f.leave, `Leave encashment, ${many(v.f_leave, 'day')}`, `${money(f.leaveRate)} a day (${base})`],
      [f.grat.amount, 'Gratuity', f.grat.eligible ? `${yrs(f.grat.years, f.grat.months)} of service` : `starts after ${f.grat.need} year${f.grat.need > 1 ? 's' : ''}`],
      [f.bonus, 'Bonus still due', ''], [f.otherIn, 'Other money due', ''],
      [-f.recover, `Notice not served, ${many(f.short, 'day')}`, v.f_recover === 'none' ? '' : `${v.f_recover} ÷ 30 a day`],
      [-f.otherOut, 'Other money taken back', ''],
    ];
    const say = [];
    if (f.short > 0 && f.recover > 0.5) say.push(`${many(f.short, 'day')} of notice ${f.short === 1 ? 'is' : 'are'} not served, so ${money(f.recover)} is taken back. Your new company may pay it (notice buyout), or your manager may let it go.`);
    if (!f.grat.eligible && (+v.f_years || +v.f_months)) say.push(`No gratuity yet: it starts after ${f.grat.need} year${f.grat.need > 1 ? 's' : ''} of service.`);
    card('exitRes', {
      label: 'Full and final settlement', hero: money(f.total), sub: 'What you get at the end, before income tax',
      say: say.join(' '),
      body: `<div class="rows">${lines.map(([x, label, hint]) => Math.abs(x) >= 0.5 || label === 'Gratuity' ? item(label, plus(x), hint) : '').join('')}${item('You get', money(f.total), '', 'total')}</div>`,
    });
    table('exitMore', 'Good to know', ['', ''],
      row(['When', 'The Code on Wages asks for your dues within 2 working days of your last day; gratuity within 30 days. Many companies still take 30 to 45 days.'])
      + row(['Tax', 'The salary, bonus and notice recovery count in your income as usual. Leave encashment when you leave a private job is tax-free up to ₹25 lakh in your whole career, and gratuity up to ₹20 lakh, in both regimes.'])
      + row(['PF', 'PF is not part of this: you withdraw it or move it to the new job on the EPFO site (moving it is better).'])
      + row(['Leave', 'Most companies pay out earned (privilege) leave only; casual and sick leave usually lapse. Your leave policy says which, and how a day is counted.']));
  }

  function updatePf() {
    const p = pfAt({ age: v.p_age, retire: v.p_retire, balance: v.p_balance, basic: v.p_basic, pf: v.p_pf, growth: v.p_growth, rate: v.p_rate, vpf: v.p_vpf, past: v.p_past });
    const left = p.years.length;
    card('pfRes', {
      label: `Your PF at ${Math.max(+v.p_retire, +v.p_age)}`, hero: money(p.corpus),
      sub: `About ₹${words(p.corpus)} · in ${yrs(left)} · at ${num(+v.p_rate)}% a year`.replace('About ₹ · ', ''),
      say: p.pension > 0 ? `And a pension (EPS) from 58 of about ${money(p.pension)} a month, for ${many(p.service, 'year')} of service.`
        : `No pension (EPS) yet: it needs 10 years of service and starts at 58. Before that, the pension money is paid back when you leave.`,
      body: bar([p.start, p.yours, p.company, p.interest]) + `<div class="rows">${swatch(1, 'PF balance today', money(p.start))}${swatch(2, 'You put in', money(p.yours))}${swatch(3, 'Company puts in', money(p.company), 'after the pension part')}${swatch(4, 'Interest', money(p.interest))}${item('PF at retirement', money(p.corpus), '', 'total')}</div>`,
    });
    table('pfMore', 'Year by year', ['Age', 'Basic a month', 'You put in', 'Company', 'Interest', 'Balance'],
      p.years.map(y => row([String(y.age), money(y.basic), money(y.yours), money(y.company), money(y.interest), money(y.balance)])).join(''),
      'Of the company\'s 12%, 8.33% of basic up to ₹15,000 (at most ₹1,250 a month) goes to the pension (EPS); the rest goes to your PF. The interest rate is fixed each year; 8.25% is the rate for 2025-26.');
  }

  function updateLeave() {
    const d = dayPayOf({ gross: v.d_gross, basic: v.d_basic, div: v.d_div, lop: v.d_lop, hours: v.d_hours, ot: v.d_ot, otBase: v.d_otBase });
    card('leaveRes', {
      label: 'One day\'s pay', hero: money(d.perDay), sub: `${money(d.perHour)} an hour · gross salary ÷ ${v.d_div} days`,
      say: +v.d_ot > 0 ? `Overtime pays ${money(d.otHour)} an hour: twice the ordinary wages.` : '',
      body: `<div class="rows">${item('Gross salary', money(+v.d_gross))}${+v.d_lop ? item(`Leave without pay, ${many(v.d_lop, 'day')}`, plus(-d.lop)) : ''}${+v.d_ot ? item(`Overtime, ${many(v.d_ot, 'hour')}`, plus(d.ot), `${money(d.otHour)} an hour`) : ''}${item('Salary this month', money(d.net), 'before PF and tax', 'total')}</div>`,
    });
    table('leaveMore', 'Good to know', ['', ''],
      row(['Days in a month', 'Most companies divide the monthly salary by 30, some by 26 working days or the days in that month. Your payslip or HR policy says which.'])
      + row(['Overtime', 'Work beyond 8 hours a day or 48 a week is paid at twice the ordinary wages (basic and DA, at least half of the pay under the labour codes). It is a right for workers in factories, shops and similar jobs; managers and most office jobs do not get it.'])
      + row(['Paid leave', 'Earned leave, holidays and weekly offs are paid: only leave without pay (LOP) is cut.']));
  }


  /* tabs */
  let shown = '';
  const TABS = { pay: updatePay, hike: updateHike, offers: updateHike, ctc: updateCtc, gratuity: updateGratuity, exit: updateExit, pf: updatePf, leave: updateLeave };
  const isHike = t => t === 'hike' || t === 'offers';
  function update() {
    if (isHike(v.tab)) {
      // entering the breakup: start from the CTC split; the grid is drawn again only when its shape changes
      if (v.hikeMode === 'full' && shown && !shown.startsWith('full')) startFull();
      if (shown !== v.hikeMode + v.hikePer) { fillGrid(); shown = v.hikeMode + v.hikePer; }
      updateHike();
    } else TABS[v.tab]();
    store();
  }
  function showTab(name, first) {
    if (!TABS[name]) name = 'pay';
    const old = v.tab;
    // the hike and offers tabs share one view: each keeps its own numbers
    if (!first && old !== name) {
      if (isHike(old)) v.sets[old] = Object.fromEntries(SET_KEYS.map(k => [k, v[k]]));
      if (isHike(name)) {
        Object.assign(v, name === 'offers' ? OFFERS : {}, v.sets[name] || (name === 'hike' ? { hikeMode: 'ctc', hikeCtc0: 1200000, hikeCtc1: 1320000, hikePct: 10, hikePer: 'month', hikeRegime: 'new', h0: null, h1: null } : {}));
        for (const k of ['hikeCtc0', 'hikeCtc1', 'hikePct']) refresh[k]();
        for (const k of ['hikeMode', 'hikePer', 'hikeRegime']) marks[k]();
        shown = ''; lastOne = null;
        if (v.hikeMode === 'full' && empty(v.h0) && empty(v.h1)) startFull();
      }
    }
    v.tab = name;
    for (const b of $('tabs').children) b.setAttribute('aria-pressed', String(b.dataset.tab === v.tab));
    for (const t in TABS) if (t !== 'offers') $(t + 'View').hidden = isHike(t) ? !isHike(v.tab) : t !== v.tab;
    if (isHike(name)) labelHike();
    update();
  }
  $('tabs').onclick = e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab); };
  if (v.hikeMode === 'full' && empty(v.h0) && empty(v.h1)) startFull();
  showTab(v.tab, true);
  const asked = new URLSearchParams(location.search).get('tab');
  if (asked && asked !== v.tab) showTab(asked);
}
