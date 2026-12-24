import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTopicName, splitTopicNames, topicKey, TOPIC_NAME_MAX } from "../src/utils/topics.ts";

test("duplicate topics: capitals and extra spaces give the same key", () => {
  assert.equal(topicKey("Fractions"), topicKey("fractions "));
  assert.equal(topicKey("  Adding   Fractions "), "adding fractions");
  assert.notEqual(topicKey("Fractions"), topicKey("Fraction"));
});

test("topic names are trimmed, single-spaced and at most 40 characters", () => {
  assert.equal(cleanTopicName("  Long   division\t"), "Long division");
  assert.equal(cleanTopicName("x".repeat(60)).length, TOPIC_NAME_MAX);
  assert.equal(cleanTopicName("   "), "");
  assert.equal(cleanTopicName(null), "");
});

test("a list of names drops repeats (first spelling wins) and blanks", () => {
  assert.deepEqual(splitTopicNames(["Fractions", "fractions ", "", "Decimals"]), ["Fractions", "Decimals"]);
  assert.deepEqual(splitTopicNames("Fractions; decimals,  FRACTIONS ;"), ["Fractions", "decimals"]);
  assert.deepEqual(splitTopicNames(undefined), []);
  assert.equal(splitTopicNames(Array.from({ length: 20 }, (_, i) => `Topic ${i}`)).length, 8);
});

test("upload: the optional Topic row is recognised; student rows and old files are not", async () => {
  const { isTopicRowLabel } = await import("../src/utils/bulkImport.ts");
  assert.equal(isTopicRowLabel("Topic"), true);
  assert.equal(isTopicRowLabel(" topics "), true);
  assert.equal(isTopicRowLabel("KIDSTU-000146"), false);
  assert.equal(isTopicRowLabel("Aisha Balogun"), false);
  assert.equal(isTopicRowLabel(""), false);
  assert.equal(isTopicRowLabel(undefined), false);
});
