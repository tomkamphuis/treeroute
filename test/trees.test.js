import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatAbsorbYears, formatTreeMagnitude } from "../src/format.js";
import { COMPENSATION_MIN_KG, TREE_HORIZON_YEARS, computeTreeCompensation, yearsToAbsorb } from "../src/trees.js";

describe("yearsToAbsorb", () => {
  it("divides the emission over trees × uptake × survival", () => {
    assert.equal(yearsToAbsorb(240, 1, 24, 0.5), 20);
    assert.equal(yearsToAbsorb(240, 10, 24, 0.5), 2);
  });
  it("is zero for zero emission", () => {
    assert.equal(yearsToAbsorb(0, 1, 24, 0.7), 0);
  });
  it("rejects a negative emission", () => {
    assert.throws(() => yearsToAbsorb(-1, 1, 24, 0.7), RangeError);
  });
  it("rejects a non-integer or zero tree count", () => {
    assert.throws(() => yearsToAbsorb(100, 0, 24, 0.7), RangeError);
    assert.throws(() => yearsToAbsorb(100, 1.5, 24, 0.7), RangeError);
  });
  it("rejects zero uptake or survival (would divide by zero)", () => {
    assert.throws(() => yearsToAbsorb(100, 1, 0, 0.7), RangeError);
    assert.throws(() => yearsToAbsorb(100, 1, 24, 0), RangeError);
  });
});

describe("computeTreeCompensation", () => {
  it("returns null below one tree-year", () => {
    for (const kg of [0, 1.3, 13, COMPENSATION_MIN_KG - 0.1]) assert.equal(computeTreeCompensation(kg), null);
  });

  it("starts showing at exactly one tree-year", () => {
    assert.notEqual(computeTreeCompensation(COMPENSATION_MIN_KG), null);
  });

  it("uses the 1-tree case for a 235 kg trip (worked example)", () => {
    const result = computeTreeCompensation(235);
    assert.equal(result.mode, "fixed");
    assert.equal(result.trees, 1);
    assert.equal(formatTreeMagnitude(result.treeYears.mid), "9.8");
    assert.equal(formatTreeMagnitude(result.treeYears.favourable), "5.9");
    assert.equal(formatTreeMagnitude(result.treeYears.unfavourable), "24"); // 23.5 → whole number from 10
    assert.deepEqual([result.years.mid, result.years.favourable, result.years.unfavourable].map(formatAbsorbYears), [
      "14",
      "7",
      "30+",
    ]);
  });

  it("uses the 10-tree case for 1,562 kg (worked example)", () => {
    const result = computeTreeCompensation(1562);
    assert.equal(result.mode, "fixed");
    assert.equal(result.trees, 10);
    assert.equal(formatTreeMagnitude(result.treeYears.mid), "65");
    assert.deepEqual([result.years.mid, result.years.favourable, result.years.unfavourable].map(formatAbsorbYears), [
      "9",
      "5",
      "30+",
    ]);
  });

  it("falls back to trees-for-the-horizon for 15,616 kg (worked example)", () => {
    const result = computeTreeCompensation(15616);
    assert.equal(result.mode, "horizon");
    assert.deepEqual(result.trees, { mid: 31, favourable: 17, unfavourable: 105 });
    assert.equal(result.years, undefined);
  });

  it("switches from 1 to 10 trees exactly past the horizon", () => {
    const oneTreeMax = TREE_HORIZON_YEARS * 24 * 0.7; // 504 kg absorbed by 1 tree in 30 years
    assert.equal(computeTreeCompensation(oneTreeMax).trees, 1);
    assert.equal(computeTreeCompensation(oneTreeMax + 1).trees, 10);
  });

  it("rejects negative and non-numeric input", () => {
    assert.throws(() => computeTreeCompensation(-5), RangeError);
    assert.throws(() => computeTreeCompensation(NaN), RangeError);
    assert.throws(() => computeTreeCompensation("100"), RangeError);
  });
});
