import { describe, expect, it } from "vitest";
import { ACCOUNT_CREDIT_MODELS, completedCreditReply } from "../../supabase/functions/_shared/account-credit-models";
describe("account-credit chat rules", () => {
  it("charges Sonnet one credit and Opus two using verified provider IDs", () => {
    expect(ACCOUNT_CREDIT_MODELS["sonnet-5.5"]).toMatchObject({ credits: 1, id: "anthropic/claude-sonnet-5.5" });
    expect(ACCOUNT_CREDIT_MODELS["opus-5.5"]).toMatchObject({ credits: 2, id: "anthropic/claude-opus-5.5" });
  });
  it("never bills an empty or unterminated provider reply", () => {
    expect(completedCreditReply({ choices: [{ message: { content: "partial" }, finish_reason: null }] })).toBeNull();
    expect(completedCreditReply({ choices: [{ message: { content: " " }, finish_reason: "stop" }] })).toBeNull();
    expect(completedCreditReply({ choices: [{ message: { content: "Completed reply" }, finish_reason: "stop" }] })).toBe("Completed reply");
  });
});