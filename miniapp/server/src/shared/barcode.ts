// GTIN-8, UPC-A, EAN-13, GTIN-14. Keep leading zeroes.
export function validBarcode(code: string) {
  if (!/^(?:\d{8}|\d{12,14})$/.test(code) || /^0+$/.test(code)) return false;
  return [...code].reverse().reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}
