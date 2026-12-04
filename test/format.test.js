import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countLabel, formatAbsorbYears, formatKg, formatTreeMagnitude } from "../src/format.js";

describe("countLabel", () => {
  it("uses the singular for exactly one", () => {
    assert.equal(countLabel(1, "traveler"), "1 traveler");
  });
  it("uses the plural for more than one", () => {
    assert.equal(countLabel(3, "car"), "3 cars");
  });
  it("uses the plural for zero", () => {
    assert.equal(countLabel(0, "tree"), "0 trees");
  });
});

describe("formatKg", () => {
  it("rounds to whole kilograms below a tonne", () => {
    assert.equal(formatKg(0.4), "0 kg CO2e");
    assert.equal(formatKg(12.5), "13 kg CO2e");
    assert.equal(formatKg(999.4), "999 kg CO2e");
  });
  it("switches to tonnes with two decimals from 1000 kg", () => {
    assert.equal(formatKg(1000), "1.00 t CO2e");
    assert.equal(formatKg(15616), "15.62 t CO2e");
  });
});

describe("formatTreeMagnitude", () => {
  it("keeps one decimal below 10", () => {
    assert.equal(formatTreeMagnitude(9.79), "9.8");
    assert.equal(formatTreeMagnitude(0.04), "0.0");
  });
  it("rounds to a whole number from 10", () => {
    assert.equal(formatTreeMagnitude(10), "10");
    assert.equal(formatTreeMagnitude(65.08), "65");
  });
});

describe("formatAbsorbYears", () => {
  it("rounds to whole years up to the 30-year horizon", () => {
    assert.equal(formatAbsorbYears(13.99), "14");
    assert.equal(formatAbsorbYears(30), "30");
  });
  it('caps anything beyond the horizon at "30+"', () => {
    assert.equal(formatAbsorbYears(30.01), "30+");
    assert.equal(formatAbsorbYears(1000), "30+");
  });
});
