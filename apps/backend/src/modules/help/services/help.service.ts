import { createSupabaseAdminClient, createUserScopedSupabaseClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';

function mapArticle(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    slug: String(row.slug),
    categoryKey: String(row.category_key),
    categoryLabel: String(row.category_label),
    title: String(row.title),
    summary: String(row.summary),
    steps: Array.isArray(row.steps) ? row.steps.map(String) : [],
    warnings: Array.isArray(row.warnings) ? row.warnings.map(String) : [],
    relatedSlugs: Array.isArray(row.related_slugs) ? row.related_slugs.map(String) : [],
    isPopular: Boolean(row.is_popular),
    viewCount: Number(row.view_count ?? 0),
    updatedAt: String(row.updated_at),
  };
}

function mapFaq(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    slug: String(row.slug),
    categoryKey: String(row.category_key),
    question: String(row.question),
    answer: String(row.answer),
    relatedArticleSlug: (row.related_article_slug as string | null) ?? null,
    sortOrder: Number(row.sort_order ?? 100),
    updatedAt: String(row.updated_at),
  };
}

export const helpService = {
  async searchHelp(query: { q?: string; category?: string }) {
    const client = createUserScopedSupabaseClient('');
    const search = (query.q ?? '').trim().toLowerCase();
    const category = (query.category ?? '').trim();

    const [{ data: artRows, error: artErr }, { data: faqRows, error: faqErr }] = await Promise.all([
      client.from('help_articles').select('*').order('is_popular', { ascending: false }).order('updated_at', { ascending: false }),
      client.from('help_faqs').select('*').order('sort_order', { ascending: true }),
    ]);

    if (artErr || faqErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load Help Center articles and FAQs.');
    }

    const allArticles = (artRows ?? []).map((r) => mapArticle(r as Record<string, unknown>));
    const allFaqs = (faqRows ?? []).map((r) => mapFaq(r as Record<string, unknown>));

    // Build complete category summary across all articles before filtering
    const catMap = new Map<string, { categoryKey: string; categoryLabel: string; articleCount: number }>();
    for (const a of allArticles) {
      const existing = catMap.get(a.categoryKey);
      if (existing) existing.articleCount += 1;
      else catMap.set(a.categoryKey, { categoryKey: a.categoryKey, categoryLabel: a.categoryLabel, articleCount: 1 });
    }

    const filteredArticles = allArticles.filter((a) => {
      if (category && a.categoryKey !== category) return false;
      if (!search) return true;
      const haystack = `${a.title} ${a.summary} ${a.steps.join(' ')} ${a.warnings.join(' ')} ${a.categoryLabel}`.toLowerCase();
      return haystack.includes(search);
    });

    const filteredFaqs = allFaqs.filter((f) => {
      if (category && f.categoryKey !== category) return false;
      if (!search) return true;
      return `${f.question} ${f.answer}`.toLowerCase().includes(search);
    });

    return {
      query: query.q ?? '',
      categories: Array.from(catMap.values()),
      articles: filteredArticles,
      faqs: filteredFaqs,
    };
  },

  async getArticleBySlug(slug: string) {
    const client = createUserScopedSupabaseClient('');
    const { data: row, error } = await client.from('help_articles').select('*').eq('slug', slug).maybeSingle();
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve help article.');
    }
    if (!row) {
      throw new ApiError(404, 'NOT_FOUND', 'Help article not found.');
    }

    const article = mapArticle(row as Record<string, unknown>);

    try {
      const admin = createSupabaseAdminClient();
      await admin
        .from('help_articles')
        .update({ view_count: article.viewCount + 1 })
        .eq('id', article.id);
    } catch {
      // Optional view count increment
    }

    let related: ReturnType<typeof mapArticle>[] = [];
    if (article.relatedSlugs.length > 0) {
      const { data: relRows } = await client.from('help_articles').select('*').in('slug', article.relatedSlugs);
      related = (relRows ?? []).map((r) => mapArticle(r as Record<string, unknown>));
    }

    return { article, related };
  },

  async recordArticleFeedback(slug: string, userId: string | null, input: { helpful: boolean; comment?: string }) {
    const admin = createSupabaseAdminClient();
    const { data: art } = await admin.from('help_articles').select('id').eq('slug', slug).maybeSingle();
    if (!art) {
      throw new ApiError(404, 'NOT_FOUND', 'Help article not found.');
    }

    const { error } = await admin.from('help_article_feedback').insert({
      article_id: art.id,
      user_id: userId,
      helpful: input.helpful,
      comment: input.comment?.trim() || null,
    });
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to record article feedback.');
    }
    return { recorded: true };
  },
};
