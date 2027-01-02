// Provider connections use fixed endpoints: their make forms never accept an address from the page.
import { type MakeProps, RowNote, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	OPENVERSE_SEARCH_URL,
	OPENVERSE_TOKEN_URL,
	UNSPLASH_URL,
	VIDEO_VIMEO_URL,
	VIDEO_YOUTUBE_URL,
	WEATHER_FORECAST_URL,
	WEATHER_GEOCODING_URL,
	WIKIMEDIA_URL,
} from "./connection-contract.ts";
import { messages } from "./messages.ts";

type Endpoint = "wikimedia" | "unsplash" | "geocoding" | "forecast" | "youtube" | "vimeo" | "search" | "token";
type Props<E extends Endpoint> = MakeProps<{ endpoint: E }>;
type Title =
	| "connectionWikimediaTitle"
	| "connectionUnsplashTitle"
	| "connectionGeocodingTitle"
	| "connectionForecastTitle"
	| "connectionYoutubeTitle"
	| "connectionVimeoTitle"
	| "connectionOpenverseSearchTitle"
	| "connectionOpenverseTokenTitle";

function FixedConnectionMake<E extends Endpoint>({
	blocked,
	onState,
	endpoint,
	url,
	title,
}: Props<E> & { endpoint: E; url: string; title: Title }) {
	const { t } = useMessages(messages);
	const name = t(title);
	useMakeState(onState, () => ({ kind: "ready", input: { endpoint }, name }), [endpoint, name]);
	return (
		<div inert={blocked ? true : undefined}>
			<RowNote>{t("connectionMakeNote", url)}</RowNote>
		</div>
	);
}

export function WikimediaConnectionMake(props: Props<"wikimedia">) {
	return <FixedConnectionMake {...props} endpoint="wikimedia" url={WIKIMEDIA_URL} title="connectionWikimediaTitle" />;
}
export function UnsplashConnectionMake(props: Props<"unsplash">) {
	return <FixedConnectionMake {...props} endpoint="unsplash" url={UNSPLASH_URL} title="connectionUnsplashTitle" />;
}
export function WeatherGeocodingMake(props: Props<"geocoding">) {
	return (
		<FixedConnectionMake
			{...props}
			endpoint="geocoding"
			url={WEATHER_GEOCODING_URL}
			title="connectionGeocodingTitle"
		/>
	);
}
export function WeatherForecastMake(props: Props<"forecast">) {
	return (
		<FixedConnectionMake {...props} endpoint="forecast" url={WEATHER_FORECAST_URL} title="connectionForecastTitle" />
	);
}

export function VideoYoutubeMake(props: Props<"youtube">) {
	return <FixedConnectionMake {...props} endpoint="youtube" url={VIDEO_YOUTUBE_URL} title="connectionYoutubeTitle" />;
}
export function VideoVimeoMake(props: Props<"vimeo">) {
	return <FixedConnectionMake {...props} endpoint="vimeo" url={VIDEO_VIMEO_URL} title="connectionVimeoTitle" />;
}

export function OpenverseSearchMake(props: Props<"search">) {
	return (
		<FixedConnectionMake
			{...props}
			endpoint="search"
			url={OPENVERSE_SEARCH_URL}
			title="connectionOpenverseSearchTitle"
		/>
	);
}
export function OpenverseTokenMake(props: Props<"token">) {
	return (
		<FixedConnectionMake
			{...props}
			endpoint="token"
			url={OPENVERSE_TOKEN_URL}
			title="connectionOpenverseTokenTitle"
		/>
	);
}
