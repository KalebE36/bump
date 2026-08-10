import { beforeEach, describe, expect, it, vi } from "vitest";

const { responsesCreate } = vi.hoisted(() => ({
  responsesCreate: vi.fn(),
}));

vi.mock("@/lib/openai", () => ({
  getOpenAIClient: () => ({
    responses: { create: responsesCreate },
  }),
  getOpenAIReleaseModel: () => "test-release-model",
}));

import {
  generateReleaseDraft,
  ReleaseGenerationError,
  type GenerateReleaseDraftInput,
} from "@/lib/release-generator";

const SOURCE_A = `repository:test:commit:${"a".repeat(40)}`;
const SOURCE_B = `repository:test:commit:${"b".repeat(40)}`;

const generationInput: GenerateReleaseDraftInput = {
  repositories: [
    {
      repositoryId: "repository-test",
      owner: "bump",
      name: "example",
      branch: "main",
      baseSha: "0".repeat(40),
      headSha: "f".repeat(40),
      sources: [
        {
          sourceId: SOURCE_A,
          kind: "commit",
          title: "Add customer-facing behavior",
          description: null,
          url: "https://example.test/commit/a",
          author: "A",
          occurredAt: "2026-08-09T00:00:00.000Z",
          labels: [],
          commitShas: ["a".repeat(40)],
        },
        {
          sourceId: SOURCE_B,
          kind: "commit",
          title: "Merge customer-facing behavior",
          description: null,
          url: "https://example.test/commit/b",
          author: "B",
          occurredAt: "2026-08-09T00:01:00.000Z",
          labels: [],
          commitShas: ["b".repeat(40)],
        },
      ],
      files: [],
    },
  ],
};

function candidate(
  sourceBDecision:
    | {
        disposition: "included" | "internal";
        reason: string;
        representativeSourceId: null;
      }
    | {
        disposition: "duplicate";
        reason: string;
        representativeSourceId: string;
      },
) {
  return {
    title: "A useful release",
    summary: "This release improves customer-facing behavior.",
    items: [
      {
        category: "changed",
        title: "Improved behavior",
        description: "Customers now get the improved behavior.",
        isBreaking: false,
        sourceIds: [SOURCE_A],
      },
    ],
    sourceDecisions: {
      [SOURCE_A]: {
        disposition: "included",
        reason: "Supports the release item.",
        representativeSourceId: null,
      },
      [SOURCE_B]: sourceBDecision,
    },
  };
}

function completedResponse(
  id: string,
  output: unknown,
  usage = { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
) {
  return {
    id,
    model: "test-response-model",
    status: "completed",
    error: null,
    incomplete_details: null,
    output: [],
    output_text: JSON.stringify(output),
    usage,
  };
}

beforeEach(() => {
  responsesCreate.mockReset();
});

describe("generateReleaseDraft", () => {
  it("uses exact source IDs as decision keys and returns the existing array shape", async () => {
    responsesCreate.mockResolvedValueOnce(
      completedResponse(
        "response-1",
        candidate({
          disposition: "duplicate",
          reason: "Represents the same merged change.",
          representativeSourceId: SOURCE_A,
        }),
      ),
    );

    const draft = await generateReleaseDraft(generationInput);
    const request = responsesCreate.mock.calls[0]?.[0] as {
      store: boolean;
      text: {
        format: {
          schema: {
            properties: {
              sourceDecisions: {
                type: string;
                required: string[];
                properties: Record<string, unknown>;
              };
            };
          };
        };
      };
    };
    const decisionSchema =
      request.text.format.schema.properties.sourceDecisions;

    expect(request.store).toBe(false);
    expect(decisionSchema.type).toBe("object");
    expect(decisionSchema.required).toEqual([SOURCE_A, SOURCE_B]);
    expect(Object.keys(decisionSchema.properties)).toEqual([
      SOURCE_A,
      SOURCE_B,
    ]);
    expect(decisionSchema.properties[SOURCE_A]).toEqual({
      $ref: "#/$defs/sourceDecision",
    });
    expect(draft.sourceDecisions.map((decision) => decision.sourceId)).toEqual([
      SOURCE_A,
      SOURCE_B,
    ]);
    expect(draft.generation).toMatchObject({
      promptVersion: "release-notes-v4",
      responseId: "response-1",
      responseIds: ["response-1"],
      attempts: 1,
      inputTokens: 100,
      outputTokens: 20,
      totalTokens: 120,
    });
  });

  it("repairs a relational validation failure once with exact feedback", async () => {
    const invalidCandidate = candidate({
      disposition: "included",
      reason: "Included in the release.",
      representativeSourceId: null,
    });
    const correctedCandidate = candidate({
      disposition: "duplicate",
      reason: "Represents the same merged change.",
      representativeSourceId: SOURCE_A,
    });

    responsesCreate
      .mockResolvedValueOnce(completedResponse("response-1", invalidCandidate))
      .mockResolvedValueOnce(
        completedResponse("response-2", correctedCandidate, {
          input_tokens: 110,
          output_tokens: 25,
          total_tokens: 135,
        }),
      );

    const draft = await generateReleaseDraft(generationInput);
    const retryRequest = responsesCreate.mock.calls[1]?.[0] as {
      input: Array<{ role: string; content: string }>;
    };

    expect(responsesCreate).toHaveBeenCalledTimes(2);
    expect(retryRequest.input).toHaveLength(3);
    expect(retryRequest.input[1]).toEqual({
      role: "assistant",
      content: JSON.stringify(invalidCandidate),
    });
    expect(retryRequest.input[2]?.content).toContain(
      `OpenAI marked source ${SOURCE_B} included but did not attach it to a release item`,
    );
    expect(draft.generation).toMatchObject({
      responseId: "response-2",
      responseIds: ["response-1", "response-2"],
      attempts: 2,
      inputTokens: 210,
      outputTokens: 45,
      totalTokens: 255,
    });
  });

  it("stops after one correction attempt and preserves the validator detail", async () => {
    const invalidCandidate = candidate({
      disposition: "included",
      reason: "Included in the release.",
      representativeSourceId: null,
    });
    const invalidCorrection = candidate({
      disposition: "duplicate",
      reason: "Points to itself.",
      representativeSourceId: SOURCE_B,
    });

    responsesCreate
      .mockResolvedValueOnce(completedResponse("response-1", invalidCandidate))
      .mockResolvedValueOnce(
        completedResponse("response-2", invalidCorrection),
      );

    const error = await generateReleaseDraft(generationInput).catch(
      (caught) => caught,
    );

    expect(responsesCreate).toHaveBeenCalledTimes(2);
    expect(error).toBeInstanceOf(ReleaseGenerationError);
    expect(error).toMatchObject({
      code: "invalid_response",
      message: `OpenAI returned an invalid representative for source ${SOURCE_B}`,
      attemptCount: 2,
      responseIds: ["response-1", "response-2"],
    });
  });

  it("does not use the semantic correction retry for incomplete responses", async () => {
    responsesCreate.mockResolvedValueOnce({
      ...completedResponse("response-1", {}),
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
      output_text: "",
    });

    await expect(generateReleaseDraft(generationInput)).rejects.toMatchObject({
      code: "incomplete_response",
      attemptCount: 1,
      responseIds: ["response-1"],
    });
    expect(responsesCreate).toHaveBeenCalledTimes(1);
  });
});
