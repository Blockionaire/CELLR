import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { GROUPS } from "./guides";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** The wine guides: one Markdown file each, its file name is its address (docs/WEBSITE.md, "The wine guides"). */
const guides = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/guides" }),
  schema: z.object({
    title: z.string().max(75),
    /** The title in Google, when the one on the page is too long for it. */
    short: z.string().max(60).optional(),
    description: z.string().min(70).max(160),
    /** The answer in a few sentences, above everything else. */
    answer: z.string().max(420),
    group: z.enum(GROUPS.map(([id]) => id) as [string, ...string[]]),
    order: z.number(),
    /** A bottle of ours (src/scripts/wines.js), for the signup at the end. Without one: CELLR's glass. */
    picture: z.string().optional(),
    /** The signup at the end, in the words of this page. */
    offer: z.string(),
    /** The keeping times as a picture: years after the harvest, or calendar years. */
    bars: z
      .object({
        title: z.string(),
        unit: z.enum(["years", "calendar"]).default("years"),
        rows: z.array(z.tuple([z.string(), z.number(), z.number()])).min(1),
        note: z.string().optional(),
      })
      .optional(),
    tool: z.boolean().default(false),
    related: z.array(z.string()).min(2).max(5),
    sources: z.array(z.object({ name: z.string(), url: z.url() })),
    written: day,
    checked: day,
  }),
});

export const collections = { guides };
