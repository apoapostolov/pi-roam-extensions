// The fixed endpoint selectors and connection kinds shared by the server and page facets.
import { admin, editor, obj, oneOf, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { genuiPlugin } from "./plugin.ts";

export const WIKIMEDIA_URL = "https://commons.wikimedia.org/w/api.php";
export const OPENVERSE_SEARCH_URL = "https://api.openverse.org/v1/images/";
export const OPENVERSE_TOKEN_URL = "https://api.openverse.org/v1/auth_tokens/token/";
export const UNSPLASH_URL = "https://api.unsplash.com/search/photos";
export const WEATHER_GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
export const WEATHER_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
export const VIDEO_YOUTUBE_URL = "https://www.youtube.com/oembed";
export const VIDEO_VIMEO_URL = "https://vimeo.com/api/oembed.json";
export const MARKET_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/";

export const WikimediaInput = obj({ endpoint: oneOf("wikimedia") });
export const UnsplashInput = obj({ endpoint: oneOf("unsplash") });
export const WeatherGeocodingInput = obj({ endpoint: oneOf("geocoding") });
export const WeatherForecastInput = obj({ endpoint: oneOf("forecast") });
export const MarketConnectionInput = obj({ symbol: str({ min: 1, max: 12 }) });

const ticks = {
	read: { label: messages.message("connectionRead"), gives: ["endpoint"] as ["endpoint"], atLeast: viewer },
} as const;
const make = { atLeast: { people: editor, agents: admin } } as const;

export const GenuiConnectionKind = genuiPlugin.thing("connection", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: WikimediaInput,
});
export const UnsplashConnectionKind = genuiPlugin.thing("unsplash-connection", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: UnsplashInput,
});
export const WeatherGeocodingKind = genuiPlugin.thing("weather-geocoding", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: WeatherGeocodingInput,
});
export const MarketConnectionKind = genuiPlugin.thing("market-connection", {
	version: 1,
	make,
	state: { endpoint: str(), symbol: str() },
	ticks: { read: { label: messages.message("connectionRead"), gives: ["endpoint", "symbol"], atLeast: viewer } },
	input: MarketConnectionInput,
});
export const WeatherForecastKind = genuiPlugin.thing("weather-forecast", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: WeatherForecastInput,
});

export const VideoYoutubeKind = genuiPlugin.thing("video-youtube", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: obj({ endpoint: oneOf("youtube") }),
});
export const VideoVimeoKind = genuiPlugin.thing("video-vimeo", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: obj({ endpoint: oneOf("vimeo") }),
});
export const VideoTargetInput = obj({ target: str({ min: 1, max: 500 }) });
export const VideoTargetKind = genuiPlugin.thing("video-target", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: VideoTargetInput,
});

export const OpenverseSearchInput = obj({ endpoint: oneOf("search") });
export const OpenverseTokenInput = obj({ endpoint: oneOf("token") });
export const OpenverseSearchKind = genuiPlugin.thing("openverse-search", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: OpenverseSearchInput,
});
export const OpenverseTokenKind = genuiPlugin.thing("openverse-token", {
	version: 1,
	make,
	state: { endpoint: str() },
	ticks,
	input: OpenverseTokenInput,
});
