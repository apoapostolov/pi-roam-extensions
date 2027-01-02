// A model's window as a bar: two handles (the first reminder and the next one, so the step), the marks after them, and
// the end where Pi compacts by itself. Each handle is a range input, so the keyboard and a screen reader have it as
// any slider. A mouse and a finger have 44px for each: the second handle hangs under the bar, so a small step never hides
// one behind the other.

import { type PointerEvent, type ReactNode, useId, useRef, useState } from "react";
import styles from "./bar.module.css";
import { COMPACTS_BELOW, marksBefore, type Rule } from "./rules.ts";

/** A window, and the grid its handles keep to, in tokens. */
export type Band = { readonly window: number; readonly snap: number };

export type ThresholdTexts = {
	readonly window: (tokens: number) => string;
	readonly first: string;
	readonly step: string;
	readonly firstValue: (tokens: number) => string;
	readonly stepValue: (tokens: number) => string;
	readonly tokens: (count: number) => string;
	readonly compacts: (tokens: number) => string;
	readonly rule: (first: number, step: number) => string;
	readonly count: (reminders: number) => string;
};

type Handle = "first" | "step";

/** The earliest first reminder a handle sets. */
const EARLIEST = 20_000;
/** Half of the 44px a finger needs. */
const REACH = 22;
/** The first handle is on the bar, the second hangs under it: above this line a press is the first's, below the second's. */
const UNDER = 44;
/** Below this part of the window the second label would run into the first. */
const LABELS_APART = 0.12;

const between = (least: number, value: number, most: number) => Math.max(least, Math.min(value, most));

export function ThresholdBar({
	name,
	band,
	rule,
	texts,
	disabled,
	off,
	onRule,
	...marked
}: {
	readonly name: string;
	readonly band: Band;
	readonly rule: Rule;
	readonly texts: ThresholdTexts;
	readonly disabled: boolean;
	/** The reminders are switched off: the bar stands back. */
	readonly off: boolean;
	/** `moving`: a drag goes on; `keys`: more keys may follow; `done`: let go. */
	readonly onRule: (rule: Rule, settled: "moving" | "keys" | "done") => void;
	readonly [data: `data-${string}`]: string;
}): ReactNode {
	const heading = useId();
	const inputs = { first: useRef<HTMLInputElement>(null), step: useRef<HTMLInputElement>(null) };
	const drag = useRef<{ handle: Handle; pointer: number; from: number; was: Rule; now: Rule }>(undefined);
	const [held, setHeld] = useState<Handle>();
	const { window, snap } = band;
	const end = window - COMPACTS_BELOW;
	const latest = Math.floor((end - 1) / snap) * snap;
	const marks = marksBefore(window, rule);
	const second = Math.min(rule.first + rule.step, window);
	const at = (tokens: number) => `${(Math.min(tokens, window) / window) * 100}%`;

	const moved = (from: Rule, handle: Handle, tokens: number): Rule => {
		const to = Math.round(tokens / snap) * snap;
		if (handle === "first") return { ...from, first: between(EARLIEST, to, latest) };
		// The step itself keeps to the grid, wherever the first reminder is.
		const step = Math.round((tokens - from.first) / snap) * snap;
		return { ...from, step: between(snap, step, Math.max(snap, Math.floor((window - from.first) / snap) * snap)) };
	};
	const place = (handle: Handle, of: Rule) => (handle === "first" ? of.first : of.first + of.step);

	const press = (event: PointerEvent<HTMLDivElement>) => {
		if (disabled || event.button !== 0 || drag.current !== undefined) return;
		const box = event.currentTarget.getBoundingClientRect();
		const [x, y] = [event.clientX - box.left, event.clientY - box.top];
		const near = (tokens: number) => Math.abs(x - (Math.min(tokens, window) / window) * box.width) <= REACH;
		const [first, next] = [near(rule.first), near(second)];
		if (!first && !next) return;
		const handle: Handle = first && next ? (y < UNDER ? "first" : "step") : first ? "first" : "step";
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		inputs[handle].current?.focus({ preventScroll: true });
		drag.current = { handle, pointer: event.pointerId, from: event.clientX, was: rule, now: rule };
		setHeld(handle);
	};
	const slide = (event: PointerEvent<HTMLDivElement>) => {
		const going = drag.current;
		if (going?.pointer !== event.pointerId) return;
		const width = event.currentTarget.getBoundingClientRect().width;
		const by = event.clientX - going.from;
		// A press alone, a pixel off, changes nothing.
		const now =
			Math.abs(by) < 2
				? going.was
				: moved(going.was, going.handle, place(going.handle, going.was) + (by / width) * window);
		if (now.first === going.now.first && now.step === going.now.step) return;
		going.now = now;
		onRule(now, "moving");
	};
	const release = (event: PointerEvent<HTMLDivElement>) => {
		const going = drag.current;
		if (going?.pointer !== event.pointerId) return;
		drag.current = undefined;
		setHeld(undefined);
		// The browser took the finger to scroll: as if it was never here.
		onRule(event.type === "pointercancel" ? going.was : going.now, "done");
	};

	const slider = (handle: Handle) => (
		<>
			<input
				aria-label={`${name}: ${texts[handle]}`}
				aria-valuetext={handle === "first" ? texts.firstValue(rule.first) : texts.stepValue(rule.step)}
				className={styles.input}
				data-reminder-handle={handle}
				disabled={disabled}
				max={handle === "first" ? latest : window}
				min={handle === "first" ? EARLIEST : rule.first + snap}
				onChange={(event) => onRule(moved(rule, handle, Number(event.currentTarget.value)), "keys")}
				ref={inputs[handle]}
				step={snap}
				type="range"
				value={handle === "first" ? rule.first : second}
			/>
			<span
				className={styles.handle}
				data-handle={handle}
				data-reminder-grip={handle}
				data-held={held === handle ? "" : undefined}
				style={{ insetInlineStart: at(handle === "first" ? rule.first : second) }}
			/>
		</>
	);

	return (
		<section {...marked} aria-labelledby={heading} className={styles.band} data-off={off ? "" : undefined}>
			<header className={styles.head}>
				<h3 className={styles.name} id={heading}>
					{name}
				</h3>
				<span className={styles.quiet}>{texts.window(window)}</span>
			</header>
			<div
				className={styles.bar}
				data-disabled={disabled ? "" : undefined}
				onPointerCancel={release}
				onPointerDown={press}
				onPointerMove={slide}
				onPointerUp={release}
			>
				<div className={styles.track}>
					<div className={styles.zone} style={{ insetInlineStart: at(end) }} />
				</div>
				{marks.slice(2).map((mark) => (
					<i className={styles.tick} data-reminder-tick={mark} key={mark} style={{ insetInlineStart: at(mark) }} />
				))}
				<span aria-hidden="true" className={styles.label} style={{ insetInlineStart: at(rule.first) }}>
					{texts.tokens(rule.first)}
				</span>
				{rule.step / window < LABELS_APART ? null : (
					<span aria-hidden="true" className={styles.label} style={{ insetInlineStart: at(second) }}>
						+{texts.tokens(rule.step)}
					</span>
				)}
				{slider("first")}
				{slider("step")}
			</div>
			<div className={styles.ends}>
				<span>0</span>
				<span className={styles.end}>{texts.compacts(end)}</span>
			</div>
			<p className={styles.say} data-reminder-say="">
				{strongNumbers(texts.rule(rule.first, rule.step))} {texts.count(marks.length)}
			</p>
		</section>
	);
}

/** `250K` and the like stand out. */
const strongNumbers = (text: string): ReactNode[] =>
	text.split(/(\d[\d.]*[KM])/).map((part, index) =>
		index % 2 === 0 ? (
			part
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence keep their places.
			<b key={index}>{part}</b>
		),
	);
