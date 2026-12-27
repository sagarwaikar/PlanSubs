const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0 && rem > 0) return `${ONES[h]} Hundred ${twoDigits(rem)}`;
  if (h > 0) return `${ONES[h]} Hundred`;
  return twoDigits(rem);
}

/**
 * Converts a non-negative INR amount into Indian numbering words (Crore / Lakh / Thousand).
 */
export function amountToIndianWords(amount: number): string {
  const paiseTotal = Math.round(Math.max(0, amount) * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;

  if (rupees === 0 && paise === 0) return "Rupees Zero Only";

  const parts: string[] = [];
  const crores = Math.floor(rupees / 10_000_000);
  const lakhs = Math.floor((rupees % 10_000_000) / 100_000);
  const thousands = Math.floor((rupees % 100_000) / 1000);
  const remainder = rupees % 1000;

  if (crores > 0) parts.push(`${twoDigits(crores)} Crore`);
  if (lakhs > 0) parts.push(`${twoDigits(lakhs)} Lakh`);
  if (thousands > 0) parts.push(`${twoDigits(thousands)} Thousand`);
  if (remainder > 0) parts.push(threeDigits(remainder));

  const rupeeText = parts.length > 0 ? `Rupees ${parts.join(" ")}` : "Rupees Zero";
  if (paise > 0) {
    return `${rupeeText} and ${twoDigits(paise)} Paise Only`;
  }
  return `${rupeeText} Only`;
}
