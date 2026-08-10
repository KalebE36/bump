import { describe, expect, it } from "vitest";
import {
  ProductSettingsError,
  validateProductSettingsPatch,
} from "../lib/product-settings";

describe("product settings validation", () => {
  it("trims text, accepts root-relative logos, and clears optional links", () => {
    expect(
      validateProductSettingsPatch({
        appName: "  Bump Cloud  ",
        companyLogoUrl: " /images/logo.svg ",
        docsUrl: "   ",
        githubUrl: null,
      }),
    ).toEqual({
      appName: "Bump Cloud",
      companyLogoUrl: "/images/logo.svg",
      docsUrl: null,
      githubUrl: null,
    });
  });

  it("returns the existing field-level validation messages", () => {
    expect.assertions(4);

    try {
      validateProductSettingsPatch({
        appName: " ",
        companyName: "x".repeat(101),
        companyLogoUrl: "//cdn.example.com/logo.svg",
        companyWebsiteUrl: "/relative",
      });
    } catch (error) {
      expect(error).toBeInstanceOf(ProductSettingsError);
      expect(error).toMatchObject({ code: "validation_failed" });
      expect((error as ProductSettingsError).fieldErrors).toEqual({
        appName: "App name is required.",
        companyName: "Company name must be 100 characters or fewer.",
        companyLogoUrl:
          "Enter an HTTP(S) URL or a root-relative path beginning with /.",
        companyWebsiteUrl:
          "Enter a complete URL beginning with http:// or https://.",
      });
      expect((error as Error).message).toBe(
        "Review the invalid product settings and try again.",
      );
    }
  });

  it("rejects missing, unknown, and empty patches", () => {
    expect(() =>
      validateProductSettingsPatch({ changelogTitle: undefined }),
    ).toThrow(
      expect.objectContaining({
        code: "validation_failed",
        fieldErrors: {
          changelogTitle: "Enter a valid changelog title.",
        },
      }),
    );
    expect(() => validateProductSettingsPatch({ theme: "dark" })).toThrow(
      expect.objectContaining({ code: "invalid_input" }),
    );
    expect(() => validateProductSettingsPatch({})).toThrow(
      expect.objectContaining({ code: "invalid_input" }),
    );
  });
});
