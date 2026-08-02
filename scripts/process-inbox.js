#!/usr/bin/env node
import Anthropic from '@anthropic-ai/sdk';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.join(__dirname, '..');
const INBOX = path.join(PROJECT_ROOT, '_inbox');
const CONTENT = path.join(PROJECT_ROOT, 'src', 'content');

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

function toKebabCase(str) {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function findMatchingImages(txtBasename, allFiles) {
  const imageFiles = allFiles.filter(f => IMAGE_EXTS.has(path.extname(f).toLowerCase()));

  // If there's only one txt file being processed, all images belong to it
  const txtFiles = allFiles.filter(f => f.endsWith('.txt') && !f.startsWith('.'));
  if (txtFiles.length === 1) return imageFiles;

  // Multiple txt files — match by shared significant words (4+ chars)
  const baseWords = new Set(
    toKebabCase(txtBasename).split('-').filter(w => w.length >= 4)
  );
  return imageFiles.filter(f => {
    const imgWords = toKebabCase(path.basename(f, path.extname(f))).split('-').filter(w => w.length >= 4);
    return imgWords.some(w => baseWords.has(w));
  });
}

async function processFile(txtPath) {
  const rawText = fs.readFileSync(txtPath, 'utf-8');
  const txtBasename = path.basename(txtPath, '.txt');
  const allInbox = fs.readdirSync(INBOX);
  const matchingImages = findMatchingImages(txtBasename, allInbox);
  const today = new Date().toISOString().split('T')[0];

  // Tell Claude what images are available so it can reference them correctly
  const imageInfo = matchingImages.length > 0
    ? `Images available (already named for you): heroImage will be ./hero${path.extname(matchingImages[0])}, additional images will be ./photo-1.jpg, ./photo-2.jpg etc. Include these in the frontmatter.`
    : 'No images available — omit heroImage and images fields.';

  const prompt = `You are processing raw text for a personal family food website called "Recipes for My Kids".

The site has three content types:
- recipe: A recipe with a personal family story
- story: A food memory or story about family life
- reflection: A personal reflection about food, family, or life

Family members (ONLY use these names in the people field): Patrick (dad/author), Pam (wife/mum), Penny (daughter, born 2021), Pippa (daughter, born 2025).

Filename hint (use as basis for the slug): "${txtBasename}"
Today's date (use if no date mentioned): ${today}
${imageInfo}

Output a JSON object with exactly two fields:
- "contentType": one of "recipe", "story", "reflection"
- "slug": kebab-case slug derived from the filename hint
- "markdown": the complete markdown file content including YAML frontmatter

The markdown must follow this structure exactly depending on content type:

FOR RECIPES:
---
title: "Title Here"
date: YYYY-MM-DD
story: "Short 1-3 sentence personal narrative about this recipe and the family memory around it."
people: ["Pam", "Penny"]
place: "Location, City"
tags: ["tag1", "tag2"]
servings: 4 (must be a whole number — if a range like "4-6" is given, use the larger value)
prepTime: 20
cookTime: 45
heroImage: ./hero.jpg
images: [./photo-1.jpg]
ingredients:
  - group: "Group Name"
    items:
      - "ingredient one"
      - "ingredient two"
method:
  - "Step one."
  - "Step two."
notes: "Optional notes."
tips:
  - "Cooking tip one."
  - "Cooking tip two."
draft: false
---

FOR STORIES:
---
title: "Title Here"
date: YYYY-MM-DD
people: ["Penny"]
place: "Location, City"
tags: ["tag1", "tag2"]
heroImage: ./hero.jpg
images: []
draft: false
---

Story body in markdown here.

FOR REFLECTIONS:
---
title: "Title Here"
date: YYYY-MM-DD
people: []
tags: ["tag1", "tag2"]
heroImage: ./hero.jpg
draft: false
---

Reflection body in markdown here.

Rules:
- Only include fields relevant to the content type
- Omit optional fields (place, notes, story, servings, prepTime, cookTime) if not applicable
- Omit heroImage/images if no images available
- Omit empty arrays
- Generate thoughtful tags that reflect content, mood, occasion, season, people
- Write clean, minimal markdown — no HTML

Raw text to process:
---
${rawText}
---`;

  console.log(`  Processing: ${txtBasename}.txt`);

  const response = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 2048,
    messages: [{ role: 'user', content: prompt }],
  });

  let result;
  const responseText = response.content[0].text;
  try {
    // Strip markdown code fences if present
    const cleaned = responseText.replace(/^```(?:json)?\n?/m, '').replace(/\n?```$/m, '').trim();
    result = JSON.parse(cleaned);
  } catch {
    const match = responseText.match(/\{[\s\S]*\}/);
    if (match) result = JSON.parse(match[0]);
    else throw new Error(`Could not parse response as JSON:\n${responseText}`);
  }

  const { contentType, slug, markdown } = result;
  const kebabSlug = toKebabCase(slug || txtBasename);
  const contentTypeDir = { recipe: 'recipe', story: 'story', reflection: 'reflection' }[contentType];

  if (!contentTypeDir) throw new Error(`Unknown content type: ${contentType}`);

  let outputFile;

  if (matchingImages.length > 0) {
    const outputDir = path.join(CONTENT, contentTypeDir, kebabSlug);
    fs.mkdirSync(outputDir, { recursive: true });
    outputFile = path.join(outputDir, 'index.md');

    // Copy images with standardised names
    const heroSrc = matchingImages.find(f => f.toLowerCase().includes('hero')) || matchingImages[0];
    const heroExt = path.extname(heroSrc);
    const heroFilename = `hero${heroExt}`;
    fs.copyFileSync(path.join(INBOX, heroSrc), path.join(outputDir, heroFilename));

    const others = matchingImages.filter(f => f !== heroSrc);
    const photoFilenames = others.map((f, i) => {
      const ext = path.extname(f);
      const destName = `photo-${i + 1}${ext}`;
      fs.copyFileSync(path.join(INBOX, f), path.join(outputDir, destName));
      return destName;
    });

    // Inject image references into frontmatter, overriding whatever Claude produced
    let finalMarkdown = markdown.trim();
    const frontmatterEnd = finalMarkdown.indexOf('\n---', 3);
    if (frontmatterEnd !== -1) {
      let fm = finalMarkdown.slice(0, frontmatterEnd);
      // Remove any existing heroImage/images lines Claude may have written
      fm = fm.replace(/^heroImage:.*$/m, '').replace(/^images:.*$/m, '').replace(/\n{2,}/g, '\n').trimEnd();
      fm += `\nheroImage: ./${heroFilename}`;
      if (photoFilenames.length > 0) {
        fm += `\nimages: [${photoFilenames.map(p => `./${p}`).join(', ')}]`;
      }
      finalMarkdown = fm + finalMarkdown.slice(frontmatterEnd);
    }

    console.log(`  → ${contentTypeDir}/${kebabSlug}/ (${matchingImages.length} image${matchingImages.length > 1 ? 's' : ''})`);
  } else {
    outputFile = path.join(CONTENT, contentTypeDir, `${kebabSlug}.md`);
    console.log(`  → ${contentTypeDir}/${kebabSlug}.md`);
  }

  fs.writeFileSync(outputFile, (typeof finalMarkdown !== 'undefined' ? finalMarkdown : markdown).trim() + '\n', 'utf-8');

  // Clean up inbox
  fs.unlinkSync(txtPath);
  for (const img of matchingImages) {
    fs.unlinkSync(path.join(INBOX, img));
  }
}

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('Error: ANTHROPIC_API_KEY is not set.\nExport it first: export ANTHROPIC_API_KEY=your-key-here');
    process.exit(1);
  }

  const txtFiles = fs.readdirSync(INBOX).filter(f => f.endsWith('.txt') && !f.startsWith('.'));

  if (txtFiles.length === 0) {
    console.log('No .txt files found in _inbox/ — nothing to process.');
    process.exit(0);
  }

  console.log(`\nProcessing ${txtFiles.length} file${txtFiles.length > 1 ? 's' : ''}...\n`);

  for (const f of txtFiles) {
    try {
      await processFile(path.join(INBOX, f));
    } catch (err) {
      console.error(`  ✗ Failed: ${f}\n    ${err.message}`);
    }
  }

  console.log('\nDone. Review src/content/ then run: git add . && git push');
}

main();
