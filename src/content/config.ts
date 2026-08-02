import { defineCollection, z } from 'astro:content';

const people = z.enum(['Pam', 'Penny', 'Pippa', 'Patrick']);

const recipe = defineCollection({
  type: 'content',
  schema: ({ image }) => z.object({
    title: z.string(),
    date: z.coerce.date(),
    story: z.string().optional(),
    people: z.array(people).default([]),
    place: z.string().optional(),
    tags: z.array(z.string()).default([]),
    heroImage: image().optional(),
    images: z.array(image()).default([]),
    servings: z.number().optional(),
    prepTime: z.number().optional(),
    cookTime: z.number().optional(),
    ingredients: z.array(z.object({
      group: z.string().optional(),
      items: z.array(z.string()),
    })).default([]),
    method: z.array(z.string()).default([]),
    notes: z.string().optional(),
    tips: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
  }),
});

const story = defineCollection({
  type: 'content',
  schema: ({ image }) => z.object({
    title: z.string(),
    date: z.coerce.date(),
    people: z.array(people).default([]),
    place: z.string().optional(),
    tags: z.array(z.string()).default([]),
    heroImage: image().optional(),
    images: z.array(image()).default([]),
    draft: z.boolean().default(false),
  }),
});

const reflection = defineCollection({
  type: 'content',
  schema: ({ image }) => z.object({
    title: z.string(),
    date: z.coerce.date(),
    people: z.array(people).default([]),
    tags: z.array(z.string()).default([]),
    heroImage: image().optional(),
    draft: z.boolean().default(false),
  }),
});

const collection = defineCollection({
  type: 'content',
  schema: ({ image }) => z.object({
    title: z.string(),
    description: z.string(),
    coverImage: image().optional(),
    entries: z.array(z.object({
      type: z.enum(['recipe', 'story', 'reflection']),
      slug: z.string(),
    })).default([]),
  }),
});

export const collections = { recipe, story, reflection, collection };
