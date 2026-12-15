import assert from "node:assert/strict";
import { test } from "node:test";
import { deriveClaimStatus } from "./status.js";

const src = (relation: "supports" | "contradicts", domain: string, passed: boolean | null = true) => ({ relation, domain, passed });

test("unreviewed until a check completes", () => {
  assert.equal(deriveClaimStatus([], "low"), "unreviewed");
  assert.equal(deriveClaimStatus([src("supports", "a.com", null)], "low"), "unreviewed");
});
test("low severity needs one passing source", () => {
  assert.equal(deriveClaimStatus([src("supports", "a.com")], "low"), "supported");
});
test("medium severity needs two different domains", () => {
  assert.equal(deriveClaimStatus([src("supports", "a.com"), src("supports", "a.com")], "medium"), "weak");
  assert.equal(deriveClaimStatus([src("supports", "a.com"), src("supports", "b.com")], "medium"), "supported");
});
test("contradicting sources make a claim contradicted", () => {
  assert.equal(deriveClaimStatus([src("contradicts", "a.com")], "low"), "contradicted");
});
test("failed checks do not count", () => {
  assert.equal(deriveClaimStatus([src("supports", "a.com", false)], "low"), "weak");
});
