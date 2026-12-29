// The highlight dialog: opened from a session row's right-click menu (the rail's `CodingRailActions`), it styles that
// session live — a color from the active theme, a glyph before its name, bold while not selected — and saves the look
// as an auto rule matched by keywords in the session name. A modal on a desktop, a bottom drawer on a phone; its own
// history entry closes with Back.

import { Button, Drawer, Dropdown, IconButton, Input, Modal } from "@earendil-works/elanor-react";
import { CloseIcon, ErrorLine, useMessages, useNarrowViewport, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, Fragment, type ReactNode, useCallback, useEffect, useState } from "react";
import {
	HighlightRulesPreference,
	HighlightSessionsPreference,
	type HighlightStyle,
	HighlightThemePreference,
} from "./contract.ts";
import { glyphName } from "./glyphs.ts";
import { messages } from "./messages.ts";
import { ColorPalette, GlyphPicker, StylePreview, StyleSwitches } from "./pickers.tsx";
import { usePreferenceState } from "./preference-state.ts";
import {
	EMPTY_STYLE,
	isEmptyStyle,
	matchRule,
	newRuleId,
	normalizeStyle,
	parseKeywords,
	ruleStyle,
	sameKeywords,
} from "./rules.ts";
import styles from "./session-highlight.module.css";
import { closeHighlight, type HighlightTarget, useHighlightTarget } from "./store.ts";
import { THEMES, themeOf } from "./themes.ts";

/** What a modal's or a drawer's title part is (Elanor's Title component). */
type TextPart = ComponentType<{ readonly className?: string; readonly children?: ReactNode }>;

/** The templates the dialog's dropdown offers: every theme by id and name. */
const TEMPLATE_OPTIONS = THEMES.map((each) => ({ value: each.id, label: each.name }));

/** The keyboard handling of a phone drawer with fields; skipped on Android, where the page resizes with the keyboard. */
const DrawerKeyboard = /Android/.test(navigator.userAgent) ? Fragment : Drawer.VirtualKeyboardProvider;

/**
 * The dialog's sheet: opens its own history entry at mount (`useDialog`'s shape) and answers whether the entry landed;
 * when the sheet ends for any reason (Done, Escape, Back, the component gone) the store's target is cleared, which
 * unmounts the dialog.
 */
function useDialogSheet(): { readonly open: boolean; readonly close: () => void } {
	const { open: openSheet, isOpen, close } = useSheet();
	useEffect(() => {
		openSheet("dialog", { ended: closeHighlight });
	}, [openSheet]);
	const closeDialog = useCallback(() => close(), [close]);
	return { open: isOpen("dialog"), close: closeDialog };
}

/** The dialog host: draws the dialog while the rail's menu asked for a session. */
export function HighlightDialogHost() {
	const target = useHighlightTarget();
	if (target === undefined) return null;
	// Keyed by session, so another session's open starts from its own untouched draft.
	return <HighlightDialog key={target.session} target={target} />;
}

function HighlightDialog({ target }: { readonly target: HighlightTarget }) {
	const { open, close } = useDialogSheet();
	if (!open) return null;
	return <DialogFrame close={close} target={target} />;
}

/** The open dialog over `target`: its pickers, its live preview and its auto rule form. */
function DialogFrame({ close, target }: { readonly close: () => void; readonly target: HighlightTarget }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const themeState = usePreferenceState(HighlightThemePreference);
	const theme = themeOf(themeState.value);
	const rules = usePreferenceState(HighlightRulesPreference);
	const sessions = usePreferenceState(HighlightSessionsPreference);
	const [keywords, setKeywords] = useState("");
	const [saved, setSaved] = useState(false);

	const manual = sessions.value[target.session];
	const matched = matchRule(target.name, rules.value);
	const style: HighlightStyle = manual ?? (matched === undefined ? EMPTY_STYLE : ruleStyle(matched));

	/** Saves one field of this session's own highlight, starting from what it shows now (the rule's look when none). */
	const apply = (change: Partial<HighlightStyle>) => {
		setSaved(false);
		sessions.update((all) => {
			const own = all[target.session];
			const base = own ?? (matched === undefined ? EMPTY_STYLE : ruleStyle(matched));
			return { ...all, [target.session]: normalizeStyle({ ...base, ...change }) };
		});
	};
	const clear = () => {
		setSaved(false);
		sessions.update((all) => ({ ...all, [target.session]: { ...EMPTY_STYLE } }));
	};
	const useMatchedRule = () => {
		setSaved(false);
		sessions.update((all) => {
			const next = { ...all };
			delete next[target.session];
			return next;
		});
	};
	const saveRule = () => {
		const parsed = parseKeywords(keywords);
		if (parsed.length === 0) return;
		rules.update((list) => {
			const at = list.findIndex((rule) => sameKeywords(rule.keywords, parsed));
			const template = {
				color: style.color,
				glyph: style.glyph,
				bold: style.bold,
				pill: style.pill,
				chip: style.chip,
				underline: style.underline,
				glow: style.glow,
				iconInside: style.iconInside,
				frame: style.frame,
				beam: style.beam,
				dot: style.dot,
			};
			if (at >= 0) return list.map((rule, index) => (index === at ? { ...rule, ...template } : rule));
			return [...list, { id: newRuleId(), keywords: parsed, ...template }];
		});
		setKeywords("");
		setSaved(true);
	};

	const error = sessions.error ?? rules.error ?? themeState.error;
	const hasLook = !isEmptyStyle(style);
	const keywordList = matched?.keywords.join(" ") ?? "";

	const content = (Title: TextPart) => (
		<>
			<div className={styles.dialogHead}>
				<div className={styles.dialogHeadText}>
					<Title className={styles.dialogTitle}>{t("dialogTitle")}</Title>
				</div>
				<IconButton
					aria-label={t("close")}
					data-session-highlight-close=""
					density="compact"
					hierarchy="tertiary"
					onClick={close}
				>
					<CloseIcon />
				</IconButton>
			</div>
			<div className={styles.dialogBody}>
				<StylePreview name={target.name} style={style} />

				<section className={styles.section}>
					<div className={styles.sectionHead}>
						<h3 className={styles.sectionTitle}>{t("colorTitle")}</h3>
						<Dropdown.Root<string>
							items={TEMPLATE_OPTIONS}
							onValueChange={(next) => {
								if (typeof next === "string" && next !== theme.id) {
									themeState.update(() => next);
								}
							}}
							value={theme.id}
						>
							<Dropdown.Trigger
								aria-label={t("templateLabel")}
								className={styles.templateTrigger}
								data-session-highlight-template=""
								density="compact"
								variant="ghost"
							>
								<Dropdown.Value />
								<Dropdown.Icon />
							</Dropdown.Trigger>
							<Dropdown.Portal>
								<Dropdown.Positioner align="end" sideOffset={4}>
									<Dropdown.Popup>
										<Dropdown.List>
											{THEMES.map((each) => (
												<Dropdown.Item
													data-session-highlight-template-option={each.id}
													key={each.id}
													value={each.id}
												>
													<Dropdown.ItemText>{each.name}</Dropdown.ItemText>
													<Dropdown.ItemIndicator />
												</Dropdown.Item>
											))}
										</Dropdown.List>
									</Dropdown.Popup>
								</Dropdown.Positioner>
							</Dropdown.Portal>
						</Dropdown.Root>
					</div>
					<ColorPalette
						colorLabel={(index) => t("colorLabel", theme.name, index)}
						newColor={t("newColor")}
						noColor={t("noColor")}
						onPick={(color) => apply({ color })}
						theme={theme}
						value={style.color}
					/>
				</section>

				<section className={styles.section}>
					<div className={styles.sectionHead}>
						<h3 className={styles.sectionTitle}>{t("glyphTitle")}</h3>
						<span className={styles.sectionMeta} data-session-highlight-glyph-value="">
							{glyphName(style.glyph) ?? t("none")}
						</span>
					</div>
					<GlyphPicker
						empty={t("glyphEmpty")}
						none={t("glyphNone")}
						onPick={(glyph) => apply({ glyph })}
						search={t("glyphSearch")}
						searchClear={t("clearSearch")}
						value={style.glyph}
					/>
				</section>

				<StyleSwitches
					dataAttributes={{
						bold: "data-session-highlight-bold",
						pill: "data-session-highlight-pill",
						chip: "data-session-highlight-chip",
						underline: "data-session-highlight-underline",
						glow: "data-session-highlight-glow",
						iconInside: "data-session-highlight-icon-inside",
						frame: "data-session-highlight-frame",
						beam: "data-session-highlight-beam",
						dot: "data-session-highlight-dot",
					}}
					labels={{
						bold: t("boldLabel"),
						pill: t("pillLabel"),
						chip: t("chipLabel"),
						underline: t("underlineLabel"),
						glow: t("glowLabel"),
						iconInside: t("iconInsideLabel"),
						frame: t("frameLabel"),
						beam: t("beamLabel"),
						dot: t("dotLabel"),
					}}
					onChange={apply}
					style={style}
				/>

				<section className={styles.section}>
					<h3 className={styles.sectionTitle}>{t("rulesTitle")}</h3>
					{matched === undefined ? null : (
						<div className={styles.ruleLine} data-session-highlight-rule-match={keywordList}>
							<span className={styles.ruleLineText}>
								{manual === undefined ? t("ruleMatches", keywordList) : t("ruleOverridden", keywordList)}
							</span>
							{manual === undefined ? null : (
								<Button
									data-session-highlight-use-rule=""
									density="compact"
									hierarchy="tertiary"
									onClick={useMatchedRule}
								>
									{t("useRule")}
								</Button>
							)}
						</div>
					)}
					<div className={styles.ruleForm}>
						<Input
							aria-label={t("ruleKeywords")}
							className={styles.ruleInput}
							data-session-highlight-rule-keywords=""
							onChange={(event) => {
								setKeywords(event.currentTarget.value);
								setSaved(false);
							}}
							onKeyDown={(event) => {
								if (event.key === "Enter") {
									event.preventDefault();
									saveRule();
								}
							}}
							placeholder={t("ruleKeywordsPlaceholder")}
							value={keywords}
						/>
						<Button
							data-session-highlight-save-rule=""
							density="compact"
							disabled={parseKeywords(keywords).length === 0}
							hierarchy="secondary"
							onClick={saveRule}
						>
							{t("saveRule")}
						</Button>
					</div>
					{saved ? <output className={styles.ruleHint}>{t("ruleSaved")}</output> : null}
				</section>

				<ErrorLine text={error} />
			</div>
			<div className={styles.dialogActions}>
				<Button
					data-session-highlight-clear=""
					density="compact"
					disabled={!hasLook}
					hierarchy="tertiary"
					onClick={clear}
				>
					{t("clearHighlight")}
				</Button>
				<Button data-session-highlight-done="" density="compact" hierarchy="primary" onClick={close}>
					{t("done")}
				</Button>
			</div>
		</>
	);

	if (narrow) {
		return (
			<Drawer.Root
				onOpenChange={(next) => {
					if (!next) close();
				}}
				open
			>
				<DrawerKeyboard>
					<Drawer.Portal>
						<Drawer.Backdrop />
						<Drawer.Viewport className={styles.drawerViewport}>
							<Drawer.Popup
								aria-label={t("dialogTitle")}
								className={`${styles.dialog} ${styles.drawerDialog}`}
								data-session-highlight-dialog=""
							>
								<span aria-hidden className={styles.drawerHandle} />
								{content(Drawer.Title)}
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</DrawerKeyboard>
			</Drawer.Root>
		);
	}
	return (
		<Modal.Root
			onOpenChange={(next) => {
				if (!next) close();
			}}
			open
		>
			<Modal.Portal>
				<Modal.Backdrop variant="blur" />
				<Modal.Viewport>
					<Modal.Popup aria-label={t("dialogTitle")} className={styles.dialog} data-session-highlight-dialog="">
						{content(Modal.Title)}
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}
