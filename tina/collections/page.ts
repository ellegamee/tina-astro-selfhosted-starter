import type { Collection } from 'tinacms';
import { calloutBlockSchema } from '../../src/components/blocks/callout/callout.template';
import { contentBlockSchema } from '../../src/components/blocks/content/content.template';
import { ctaBlockSchema } from '../../src/components/blocks/cta/cta.template';
import { featuresBlockSchema } from '../../src/components/blocks/features/features.template';
import { heroBlockSchema } from '../../src/components/blocks/hero/hero.template';
import { splitBlockSchema } from '../../src/components/blocks/split/split.template';
import { statsBlockSchema } from '../../src/components/blocks/stats/stats.template';
import { testimonialBlockSchema } from '../../src/components/blocks/testimonial/testimonial.template';
import { videoBlockSchema } from '../../src/components/blocks/video/video.template';

export const PageCollection: Collection = {
  name: 'page',
  label: 'Pages',
  path: 'src/content/page',
  format: 'mdx',
  ui: {
    router: ({ document }) => `/${document._sys.filename}`
  },
  fields: [
    {
      name: 'seoTitle',
      label: 'Meta Title (SEO)',
      type: 'string',
      isTitle: true,
      required: true,
      description: "Shown in the browser tab and search results — not on the page itself. To change the heading visitors see at the top of the page, edit the Headline of the page's Hero block (if it has one) in Page Sections below."
    },
    {
      type: 'object',
      list: true,
      name: 'blocks',
      label: 'Page Sections',
      description: 'The visible content of the page. When the page starts with a Hero block, its Headline is the main on-page heading — edit that to change what visitors see at the top.',
      ui: { visualSelector: true },
      templates: [heroBlockSchema, calloutBlockSchema, featuresBlockSchema, statsBlockSchema, ctaBlockSchema, contentBlockSchema, testimonialBlockSchema, videoBlockSchema, splitBlockSchema]
    }
  ]
};
