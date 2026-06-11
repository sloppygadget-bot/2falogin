import test from "node:test";
import assert from "node:assert/strict";
import { analyzeLoginDom } from "../src/probe.js";

test("analyzeLoginDom finds a high-confidence login form", () => {
  const result = analyzeLoginDom([
    {
      tag: "INPUT",
      type: "text",
      name: "username",
      autocomplete: "username",
      selector: "input[name=\"username\"]",
      visible: true,
      disabled: false,
      formId: "form-1"
    },
    {
      tag: "INPUT",
      type: "password",
      name: "password",
      selector: "input[name=\"password\"]",
      visible: true,
      disabled: false,
      formId: "form-1"
    },
    {
      tag: "BUTTON",
      type: "submit",
      selector: "button[type=\"submit\"]",
      visible: true,
      disabled: false,
      formId: "form-1"
    }
  ]);

  assert.equal(result.confidence, "high");
  assert.equal(result.usernameSelector, "input[name=\"username\"]");
  assert.equal(result.passwordSelector, "input[name=\"password\"]");
  assert.equal(result.submitSelector, "button[type=\"submit\"]");
});

test("analyzeLoginDom refuses ambiguous username fields", () => {
  const result = analyzeLoginDom([
    {
      tag: "INPUT",
      type: "text",
      name: "login",
      selector: "input[name=\"login\"]",
      visible: true,
      disabled: false,
      formId: "form-1"
    },
    {
      tag: "INPUT",
      type: "text",
      name: "account",
      selector: "input[name=\"account\"]",
      visible: true,
      disabled: false,
      formId: "form-1"
    },
    {
      tag: "INPUT",
      type: "password",
      name: "password",
      selector: "input[name=\"password\"]",
      visible: true,
      disabled: false,
      formId: "form-1"
    },
    {
      tag: "BUTTON",
      type: "submit",
      selector: "button",
      visible: true,
      disabled: false,
      formId: "form-1"
    }
  ]);

  assert.equal(result.confidence, "low");
  assert.equal(result.usernameSelector, null);
});
