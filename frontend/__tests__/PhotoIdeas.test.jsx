/**
 * MEH-4826 — what to photograph, by the kind of business, in the «תמונות» card.
 */
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import shared from "@/lib/server-constants.json";
import PhotoIdeas from "@/components/dashboard/PhotoIdeas";
import { photoIdeasGroup } from "@/lib/photo-ideas";

const images = he.dashboard.producer.images;
const withSlugs = (...slugs) => ({ categories: slugs.map((slug) => ({ slug })) });

function show(profile, count) {
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <PhotoIdeas profile={profile} count={count} />
    </NextIntlClientProvider>,
  );
}
const lines = (testId) => within(screen.getByTestId(testId)).getAllByRole("listitem").map((li) => li.textContent);

describe("photoIdeasGroup", () => {
  it("gives every site category a group", () => {
    const general = shared.category_taxonomy.map(([slug]) => slug).filter((slug) => photoIdeasGroup(withSlugs(slug)) === "general");
    expect(general).toEqual([]);
  });

  it.each([
    ["a farm", withSlugs("veg", "fruit", "oil"), "fresh"],
    ["a tie goes to the first category", withSlugs("oil", "fruit"), "shelf"],
    ["the same tie the other way round", withSlugs("fruit", "oil"), "fresh"],
    ["most categories win over the first one", withSlugs("honey", "cosmetics", "care", "veg"), "care"],
    ["no category yet", withSlugs(), "general"],
    ["a category this list does not know", withSlugs("new-one"), "general"],
    ["no profile", null, "general"],
    ["a market organizer, whatever its categories", { kind: "organizer", ...withSlugs("veg") }, "market"],
  ])("%s", (_name, profile, group) => {
    expect(photoIdeasGroup(profile)).toBe(group);
  });

  it("has three ideas for each group in both languages", () => {
    for (const messages of [he, en]) {
      const { title, ...groups } = messages.dashboard.producer.images.ideas;
      expect(title).toBeTruthy();
      expect(Object.keys(groups).sort()).toEqual(["baked", "care", "eggs", "fresh", "general", "kitchen", "market", "shelf"]);
      for (const group of Object.values(groups)) expect(Object.keys(group)).toEqual(["first", "second", "third"]);
    }
  });
});

describe("PhotoIdeas", () => {
  it.each([0, 1, 4])("with %i photos → the ideas for a bakery", (count) => {
    show(withSlugs("bread"), count);
    expect(screen.getByRole("list", { name: images.ideas.title })).toBeInTheDocument();
    expect(lines("photo-ideas")).toEqual(Object.values(images.ideas.baked));
  });

  it.each([5, 20])("with %i photos → the general tips", (count) => {
    show(withSlugs("bread"), count);
    expect(screen.queryByText(images.ideas.title)).toBeNull();
    expect(lines("photo-tips")).toEqual(Object.values(images.tips));
  });
});
