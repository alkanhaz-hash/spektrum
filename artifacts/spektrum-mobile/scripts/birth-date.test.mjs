import assert from "node:assert/strict";
import test from "node:test";
import { formatBirthDateInput as formatMobile, parseBirthDateInput as parseMobile } from "../lib/birth-date.ts";
import { formatBirthDateInput as formatWeb, isBirthDateUnder13, parseBirthDateInput as parseWeb } from "../../spektrum/src/lib/birth-date.ts";

test("day-month-year entry formats consistently and stores ISO dates", () => {
  for (const [input, display, iso] of [
    ["06021998", "06.02.1998", "1998-02-06"],
    ["29.02.2000", "29.02.2000", "2000-02-29"],
  ]) {
    assert.equal(formatMobile(input), display);
    assert.equal(formatWeb(input), display);
    assert.equal(parseMobile(display), iso);
    assert.equal(parseWeb(display), iso);
  }
});

test("invalid and impossible dates are rejected", () => {
  for (const value of ["", "1.02.1998", "31.04.2000", "29.02.2001", "01.13.2000", "01.01.1899"]) {
    assert.equal(parseMobile(value), null);
    assert.equal(parseWeb(value), null);
  }
});

test("age check compares the parsed date with the thirteenth birthday", () => {
  assert.equal(isBirthDateUnder13("07.06.2013", new Date("2026-06-06T12:00:00Z")), true);
  assert.equal(isBirthDateUnder13("06.06.2013", new Date("2026-06-06T12:00:00Z")), false);
});
