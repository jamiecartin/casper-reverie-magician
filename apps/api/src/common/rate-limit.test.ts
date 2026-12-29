import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { RateLimit } from "./rate-limit.js";

it("allows a set number of requests per key, then starts again after the window", () => {
  mock.timers.enable({ apis: ["Date"], now: 0 });
  const limit = new RateLimit(2, 60_000);
  assert.deepEqual([limit.take("a"), limit.take("a"), limit.take("a")], [true, true, false]);
  assert.equal(limit.take("b"), true, "another visitor isn't affected");
  mock.timers.tick(60_000);
  assert.equal(limit.take("a"), true);
  mock.timers.reset();
});
