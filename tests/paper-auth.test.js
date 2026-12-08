import test from "node:test";
import assert from "node:assert/strict";
import { authorizePaperEngine } from "../lib/paper-auth.js";

function response() {
  return {
    code: null,
    body: null,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) {
      this.code = code;
      return { json: body => { this.body = body; return body; } };
    }
  };
}

const originalSecret = process.env.PAPER_ENGINE_SECRET;
test.after(() => {
  if (originalSecret === undefined) delete process.env.PAPER_ENGINE_SECRET;
  else process.env.PAPER_ENGINE_SECRET = originalSecret;
});

test("paper engine rejects requests when its secret is not configured", () => {
  delete process.env.PAPER_ENGINE_SECRET;
  const res = response();
  assert.equal(authorizePaperEngine({ headers: {} }, res), false);
  assert.equal(res.code, 503);
  assert.match(res.body.error, /PAPER_ENGINE_SECRET/);
});

test("paper engine rejects a weak configured secret", () => {
  process.env.PAPER_ENGINE_SECRET = "too-short";
  const res = response();
  assert.equal(authorizePaperEngine({ headers: { authorization: "Bearer too-short" } }, res), false);
  assert.equal(res.code, 503);
});

test("paper engine rejects missing or incorrect bearer credentials", () => {
  process.env.PAPER_ENGINE_SECRET = "a".repeat(40);
  for (const authorization of ["", "Bearer " + "b".repeat(40), "Basic " + "a".repeat(40)]) {
    const res = response();
    assert.equal(authorizePaperEngine({ headers: { authorization } }, res), false);
    assert.equal(res.code, 401);
  }
});

test("paper engine accepts the configured bearer secret", () => {
  const secret = "paper-engine-test-secret-1234567890";
  process.env.PAPER_ENGINE_SECRET = secret;
  const res = response();
  assert.equal(authorizePaperEngine({ headers: { authorization: `Bearer ${secret}` } }, res), true);
  assert.equal(res.code, null);
});
