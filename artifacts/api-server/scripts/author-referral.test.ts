import assert from "node:assert/strict";
import { test } from "node:test";
import { referralCommissionForEarnedAmount } from "../src/lib/monetization";

test("referral commission is five percent of the author's credited jetons", () => {
  assert.equal(referralCommissionForEarnedAmount(4), 0.2);
  assert.equal(referralCommissionForEarnedAmount(20), 1);
});

test("referral commission remains centesimal and ignores invalid amounts", () => {
  assert.equal(referralCommissionForEarnedAmount(1), 0.05);
  assert.equal(referralCommissionForEarnedAmount(0), 0);
  assert.equal(referralCommissionForEarnedAmount(-4), 0);
  assert.equal(referralCommissionForEarnedAmount(Number.NaN), 0);
});
