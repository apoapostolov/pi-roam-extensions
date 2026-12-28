// The icon names a block's item may ask for (a list row, a timeline stop, a KPI tile, later a flow node): the names
// hermes-genui's blocks use, drawn by icon.tsx. Data only, so the reader stays free of React.

export const ICON_NAMES = [
	"mail",
	"rupee",
	"bell",
	"cal",
	"check",
	"clock",
	"chart",
	"photo",
	"spark",
	"chat",
	"brain",
	"sun",
	"moon",
	"sunset",
	"note",
	"globe",
	"search",
	"heart",
	"plane",
	"bed",
	"food",
	"walk",
	"pin",
	"trophy",
	"lock",
	"star",
	"leaf",
	"flame",
	"ticket",
	"info",
	"alert",
] as const;

/** One of the icon names a block may use (see ICON_NAMES). */
export type IconName = (typeof ICON_NAMES)[number];
