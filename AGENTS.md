# AGENTS.md — astro-tina-starter

## Komponentstruktur (blocks & MDX)

Varje CMS-block och MDX-komponent har sin **egen mapp** i `src/components/blocks/` (respektive `src/components/mdx/`):

```
blocks/
  hero/
    Hero.astro          # rendering/layout (PascalCase)
    hero.template.ts    # TinaCMS Template-schema (camelCase)
  callout/
    Callout.astro
    callout.template.ts
  ...
Blocks.astro             # dispatcher som renderar block i ordning — ligger på blocks/-nivå
shared-style.fields.ts   # fält delade mellan flera block — ligger på blocks/-nivå
mdx/
  youtubeEmbed/
    YouTubeEmbed.astro
    YouTubeEmbed.template.ts
  codeBlock/
    CodeBlock.astro
  components.ts          # mdxComponents-registret — ligger på mdx/-nivå
```

### Regler

- **Ny block?** Skapa en mapp med camelCase-namnet (`hero/`, `linkCard/`). `.astro`-filen (rendering, PascalCase) och `.template.ts`-filen (Tina-schema från `tinacms`, camelCase) hamnar i samma mapp.
- **Registrera** nya block på två ställen: importera schemat i `tina/collections/page.ts` (eller `blog.ts`) och komponenten i `blocks/Blocks.astro`.
- **Shared fält** (t.ex. bakgrundStil i `shared-style.fields.ts`) importeras från mappens nivå (`'../shared-style.fields'`), aldrig kopieras in i enskilda scheman.
- Flytta aldrig en block-fil ut ur sin mapp eller slå ihop .astro + .template.ts till en enda fil — Tina-scheman måste vara importerbara TS-moduler.
- Interna imports uppdateras vid flytt: `./shared-style.fields` → `../shared-style.fields`, `../../lib` → `../../../lib` osv.

## Kvalitet (alltid vid ny kod/block)

Kör båda innan arbetet lämnas över (standard, inte valfritt):

```sh
npm run lint          # biome check . (fixa med npm run lint:fix)
npx astro check       # 0 errors krävs
```

- Biome täcker bara ts/js — `astro check` är den enda lintern som fångar fel i `.astro`-filer.
- `.astro`/`.md`/`.yaml`/`.json` ska aldrig formatteras av Biome — configen inkluderar bara ts/tsx/js/mjs.

## Syskonrepo

Detta projekt är baserat på `~/projects/astro-tina-starter`. Håll strukturen konsistent mellan repos när nya block läggs till.
