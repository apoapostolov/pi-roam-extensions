// Session Highlight's settings: the section of the person's own settings (Preferences → Your preferences → Session
// Highlight) with the theme cards (each showing its up to 8 colors) and the auto-rule templates editor, and the theme
// row under Preferences → Appearance.

import { Button, IconButton, Input } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	RowHeading,
	RowNote,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { useState } from "react";
import {
	type HighlightRule,
	HighlightRulesPreference,
	type HighlightStyle,
	HighlightThemePreference,
} from "./contract.ts";
import { glyphOf } from "./glyphs.ts";
import { messages } from "./messages.ts";
import { ColorPalette, GlyphPicker, PhosphorIcon, StylePreview, StyleSwitches } from "./pickers.tsx";
import { usePreferenceState } from "./preference-state.ts";
import { EMPTY_STYLE, newRuleId, normalizeStyle, parseKeywords, ruleStyle } from "./rules.ts";
import styles from "./session-highlight.module.css";
import { THEME_COLORS_MAX, THEMES, themeOf } from "./themes.ts";

/** The "Highlight theme" row of Preferences → Appearance: the active theme's name, offering every theme. */
export function HighlightThemeRow({ label, description }: PreferenceControlProps) {
	const [themeId, setTheme] = usePreference(HighlightThemePreference);
	return (
		<PreferenceChoice
			data={{ "data-session-highlight-theme-choice": "" }}
			description={description}
			label={label}
			onPick={(value, ctx) => setTheme(value, ctx)}
			options={THEMES.map((theme) => ({ value: theme.id, label: theme.name }))}
			value={themeOf(themeId).id}
		/>
	);
}

/** The person's Session Highlight settings section: the theme cards and the auto rules. */
export function SessionHighlightSettings() {
	const { t } = useMessages(messages);
	const [themeId, setTheme] = usePreference(HighlightThemePreference);
	const themeAction = useAction();
	const activeTheme = themeOf(themeId);
	const rules = usePreferenceState(HighlightRulesPreference);

	const [editingId, setEditingId] = useState<string | undefined>(undefined);
	const [keywordsText, setKeywordsText] = useState("");
	const [draft, setDraft] = useState<HighlightStyle>(EMPTY_STYLE);
	const [saved, setSaved] = useState<string | undefined>(undefined);

	const resetForm = () => {
		setEditingId(undefined);
		setKeywordsText("");
		setDraft(EMPTY_STYLE);
	};
	const startEdit = (rule: HighlightRule) => {
		setEditingId(rule.id);
		setKeywordsText(rule.keywords.join(" "));
		setDraft(ruleStyle(rule));
		setSaved(undefined);
	};
	const saveRule = () => {
		const keywords = parseKeywords(keywordsText);
		if (keywords.length === 0) return;
		const id = editingId ?? newRuleId();
		rules.update((list) => {
			const exists = list.some((rule) => rule.id === id);
			const next: HighlightRule = { id, keywords, ...draft };
			return exists ? list.map((rule) => (rule.id === id ? next : rule)) : [...list, next];
		});
		setSaved(keywords.join(" "));
		setEditingId(undefined);
		setKeywordsText("");
		setDraft(EMPTY_STYLE);
	};
	const deleteRule = (id: string) => {
		rules.update((list) => list.filter((rule) => rule.id !== id));
		if (editingId === id) resetForm();
	};

	return (
		<div className={styles.settings} data-session-highlight-settings="">
			<RowHeading>{t("themeHeading")}</RowHeading>
			<RowNote data={{ "data-session-highlight-theme-note": "" }}>{t("themeNote")}</RowNote>
			<div
				aria-label={t("themeHeading")}
				className={styles.themeGrid}
				data-session-highlight-theme-grid=""
				role="radiogroup"
			>
				{THEMES.map((theme) => {
					const active = theme.id === activeTheme.id;
					return (
						<label
							className={active ? `${styles.themeCard} ${styles.themeCardActive}` : styles.themeCard}
							key={theme.id}
						>
							<input
								checked={active}
								className={styles.themeRadio}
								data-session-highlight-theme={theme.id}
								name="session-highlight-theme"
								onChange={() => {
									if (active) return;
									void themeAction.overlap((ctx) => setTheme(theme.id, ctx));
								}}
								type="radio"
							/>
							<span className={styles.themeCardHead}>
								<span className={styles.themeName}>{theme.name}</span>
								{active ? <CheckIcon aria-hidden className={styles.themeCheck} /> : null}
							</span>
							<span aria-hidden className={styles.themeColors} data-session-highlight-theme-colors="">
								{theme.colors.slice(0, THEME_COLORS_MAX).map((color) => (
									<span
										className={styles.themeColor}
										data-session-highlight-theme-color={color}
										key={color}
										style={{ backgroundColor: color }}
									/>
								))}
							</span>
						</label>
					);
				})}
			</div>
			<ErrorLine text={themeAction.error} />

			<RowHeading>{t("rulesHeading")}</RowHeading>
			<RowNote>{t("rulesHeadingNote")}</RowNote>
			{rules.value.length === 0 ? (
				<RowNote data={{ "data-session-highlight-no-rules": "" }}>{t("noRules")}</RowNote>
			) : (
				<ul className={styles.ruleList} data-session-highlight-rule-list="">
					{rules.value.map((rule) => {
						const ruleIcon = rule.glyph === null ? undefined : glyphOf(rule.glyph);
						return (
							<li
								className={
									editingId === rule.id ? `${styles.ruleRow} ${styles.ruleRowEditing}` : styles.ruleRow
								}
								data-session-highlight-rule=""
								key={rule.id}
							>
								<span
									className={styles.ruleSwatch}
									data-session-highlight-rule-color={rule.color ?? ""}
									style={rule.color === null ? undefined : { backgroundColor: rule.color }}
								/>
								<span
									aria-hidden
									className={styles.ruleGlyph}
									data-session-highlight-rule-glyph={rule.glyph ?? ""}
								>
									{ruleIcon === undefined ? null : (
										<PhosphorIcon className={styles.ruleGlyphSvg} d={ruleIcon.d} />
									)}
								</span>
								{rule.bold ? (
									<span className={styles.ruleBold} data-session-highlight-rule-bold="" title={t("boldLabel")}>
										B
									</span>
								) : null}
								<span className={styles.ruleKeywords} data-session-highlight-rule-text="">
									{rule.keywords.join(" ")}
								</span>
								<IconButton
									aria-label={t("editRule")}
									data-session-highlight-rule-edit=""
									density="compact"
									hierarchy="tertiary"
									onClick={() => startEdit(rule)}
								>
									<EditIcon />
								</IconButton>
								<IconButton
									aria-label={t("deleteRule")}
									data-session-highlight-rule-delete=""
									density="compact"
									hierarchy="tertiary"
									onClick={() => deleteRule(rule.id)}
									semantic="negative"
								>
									<DeleteIcon />
								</IconButton>
							</li>
						);
					})}
				</ul>
			)}
			<ErrorLine text={rules.error} />

			<section className={styles.ruleEditor} data-session-highlight-rule-editor="">
				<div className={styles.ruleEditorHead}>
					<h3 className={styles.sectionTitle}>
						{editingId === undefined ? t("newRuleTitle") : t("editRuleTitle")}
					</h3>
					{saved === undefined ? null : (
						<output className={styles.ruleSaved} data-session-highlight-rule-saved="">
							{t("ruleSavedAt", saved)}
						</output>
					)}
				</div>
				<StylePreview name={t("sampleName")} style={draft} />
				<div className={styles.field}>
					<span className={styles.fieldLabel}>{t("keywordsLabel")}</span>
					<Input
						aria-label={t("keywordsLabel")}
						data-session-highlight-form-keywords=""
						onChange={(event) => {
							setKeywordsText(event.currentTarget.value);
							setSaved(undefined);
						}}
						placeholder={t("keywordsPlaceholder")}
						value={keywordsText}
					/>
					<span className={styles.fieldHint}>{t("keywordsHint")}</span>
				</div>
				<div className={styles.field}>
					<span className={styles.fieldLabel}>
						{t("templateColor")} · {activeTheme.name}
					</span>
					<ColorPalette
						colorLabel={(index) => t("colorLabel", activeTheme.name, index)}
						newColor={t("newColor")}
						noColor={t("noColor")}
						onPick={(color) => setDraft({ ...draft, color })}
						theme={activeTheme}
						value={draft.color}
					/>
				</div>
				<div className={styles.field}>
					<span className={styles.fieldLabel}>{t("templateGlyph")}</span>
					<GlyphPicker
						empty={t("glyphEmpty")}
						none={t("glyphNone")}
						onPick={(glyph) => setDraft({ ...draft, glyph })}
						search={t("glyphSearch")}
						searchClear={t("clearSearch")}
						value={draft.glyph}
					/>
				</div>
				<StyleSwitches
					dataAttributes={{
						bold: "data-session-highlight-form-bold",
						pill: "data-session-highlight-form-pill",
						chip: "data-session-highlight-form-chip",
						underline: "data-session-highlight-form-underline",
						glow: "data-session-highlight-form-glow",
						iconInside: "data-session-highlight-form-icon-inside",
						frame: "data-session-highlight-form-frame",
						beam: "data-session-highlight-form-beam",
						dot: "data-session-highlight-form-dot",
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
					onChange={(change) => setDraft((current) => normalizeStyle({ ...current, ...change }))}
					style={draft}
				/>
				<div className={styles.ruleEditorActions}>
					{editingId === undefined ? null : (
						<Button data-session-highlight-rule-cancel="" hierarchy="tertiary" onClick={resetForm}>
							{t("cancel")}
						</Button>
					)}
					<Button
						data-session-highlight-rule-save=""
						disabled={parseKeywords(keywordsText).length === 0}
						hierarchy="secondary"
						onClick={saveRule}
					>
						{t("save")}
					</Button>
				</div>
			</section>
		</div>
	);
}
