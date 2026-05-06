// thenewsapi.com response shape
// Docs: https://www.thenewsapi.com/documentation
// Endpoint: https://api.thenewsapi.com/v1/news/top

export interface NewsApiArticle {
	uuid: string;
	title: string;
	description: string;
	keywords: string;
	snippet: string;
	url: string;
	image_url: string;
	language: string;
	published_at: string;
	source: string;
	categories: string[];
	relevance_score: number | null;
	locale: string;
}

export interface NewsApiResponse {
	meta?: {
		found?: number;
		returned?: number;
		limit?: number;
		page?: number;
	};
	data?: NewsApiArticle[];
	error?: { code?: string; message?: string };
}

export interface NewsPollTarget {
	locale: string;
}
