import { test } from "node:test";
import assert from "node:assert/strict";
import { parseContractTerms } from "./employeeBalance";

test("salary plus commission is read as two numbers", () => {
  assert.deepEqual(parseContractTerms("۳۵,۰۰۰,۰۰۰ تومان + ۴۰٪"), { amount: 35_000_000, percent: 40 });
});

test("units, Persian separators and percent words", () => {
  assert.deepEqual(parseContractTerms("۱۰ میلیون تومان ثابت + ۴۰٪ درصد پورسانت"), { amount: 10_000_000, percent: 40 });
  assert.deepEqual(parseContractTerms("۱۲٬۵۰۰٬۰۰۰ تومان"), { amount: 12_500_000, percent: null });
  assert.deepEqual(parseContractTerms("۴۵ درصد"), { amount: 0, percent: 45 });
  assert.deepEqual(parseContractTerms("40"), { amount: 40, percent: null });
  assert.deepEqual(parseContractTerms(undefined), { amount: 0, percent: null });
});
