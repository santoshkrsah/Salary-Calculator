# Salary Calculator

**Live (test site):** <https://tools.infy.click/Salary-Calculator/> · [How to use it](https://tools.infy.click/help.html#Salary-Calculator)

Everything about a salary in one place, for salaried people in India (tax year 2026-27). Eight tabs:

- **In-hand and tax:** from CTC to in-hand pay every month, and whether the new or the old tax regime takes less tax.
- **Salary hike:** the hike in percent, how much more a month and a year, and how much of it reaches your hand.
  It can read the salary table of a letter from a photo or screenshot; phones get a camera button too.
- **Compare offers:** two job offers side by side, by the pay left in hand.
- **CTC for an in-hand:** the CTC to ask for, for the in-hand pay you want.
- **Gratuity**, **Leaving a job** (full and final settlement), **PF at retirement** (with the EPS pension) and
  **Leave and overtime** (a day's pay, leave without pay, overtime).

Runs in the browser; nothing is sent anywhere, the pictures included. Part of
[Jugaad Box](https://github.com/santoshkrsah/Jugaad-Box).

## Screenshots

With a sample CTC of ₹12 lakh.

**Light mode**

![Salary Calculator in light mode](screenshots/light.png)

**Dark mode**

![Salary Calculator in dark mode](screenshots/dark.png)

## Notes

- `index.html` holds the page and styles, `salary.js` the tax rules (`TAX`), the
  maths (`taxFor`, `salary`, `hikeSide`, `ctcFor`, `gratuityOf`, `settlementOf`, `pfAt`, `dayPayOf`) and the page.
  The maths runs in Node too (`require('./salary.js')`).
- `read.js` reads a salary table from a picture with [Tesseract.js](https://github.com/naptha/tesseract.js)
  (Apache-2.0, files in `lib/`, licence in `LICENSE-tesseract.txt`), loaded only when a picture is chosen
  (about 7 MB, once). It finds the ruled cells of the table and reads each one, then checks the parts against the CTC.
- Gratuity: basic × 15 ÷ 26 × years (a part year over 6 months counts), after 5 years, or 1 on a fixed-term contract;
  wages at least half the gross under the labour codes; at most ₹20 lakh. PF: the company's 12% less the pension
  part (8.33% of basic up to ₹15,000, at most ₹1,250 a month), interest 8.25% for 2025-26.
- CTC = gross salary + company's PF + gratuity (4.81% of basic) + company's NPS. Basic is a
  part of the CTC (50% to start with, as the labour codes of November 2025 count at least half
  of the pay for PF and gratuity); HRA is 50% of basic in a metro city, 40% elsewhere; the rest
  is the special allowance.
- New regime: slabs from ₹4 lakh, ₹75,000 standard deduction, no tax up to ₹12 lakh taxable
  (with marginal relief just above), surcharge up to 25%.
- Old regime: ₹2.5 lakh free (₹3 lakh from 60, ₹5 lakh from 80), ₹50,000 standard deduction,
  HRA exemption (8 metro cities from 2026-27), professional tax, 80C (with the employee PF),
  80D, 80CCD(1B) and home loan interest; no tax up to ₹5 lakh taxable; surcharge up to 37%.
- Both: 4% cess, surcharge relief, employer NPS tax-free up to 14% (new) or 10% (old) of basic.
  The maths was checked against known answers, such as ₹1,24,800 at ₹16 lakh taxable (new) and
  ₹1,17,000 at ₹10 lakh (old).
- The values stay in the browser (`localStorage` key `salary`); nothing is sent anywhere.
- The dark/light button and footer come from `../theme.js` in the Jugaad Box repo.

An estimate for planning, not tax advice.
