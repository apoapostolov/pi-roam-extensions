// A refused profile catalog must reach the picker as a failure, never look like an empty list and never let the
// start screen send with no profile or hide a refusal behind a session-only error.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ProfilesKind } from "../contract.ts";
import { messages } from "../messages.ts";
import { ProfilePicker, useProfiles } from "../picker.tsx";
import { defaultProfiles } from "../profile.ts";
import { createBlocked } from "../session-picker.tsx";
import { startReady } from "../start.tsx";

function Probe({ workspace }: { workspace: WorkspaceId }) {
	const { failure } = useProfiles(workspace);
	return (
		<div>
			<output data-failure="">{failure ?? "none"}</output>
			<ProfilePicker workspace={workspace} value={defaultProfiles[0]!} model={null} onChange={() => {}} />
		</div>
	);
}

it("surfaces an unavailable catalog hold with the refusal's words", async () => {
	const page = await componentPage({ as: "owner" });
	page.calls.refuseHolds(ProfilesKind, "Profiles revoked");
	page.render(<Probe workspace={page.pi} />);
	await page.loaded();
	assert.match(document.querySelector("[data-failure]")?.textContent ?? "", /Profiles revoked/);
	const trigger = document.querySelector<HTMLElement>("[data-profile-trigger]");
	assert.ok(trigger, "the picker still shows the active profile");
	await page.user.click(trigger);
	assert.match(document.body.innerText, /Profiles revoked/);
});

it("localizes the generic fallback when the refusal has no message", async () => {
	const page = await componentPage({ as: "owner", language: "zh-Hans" });
	page.calls.refuseHolds(ProfilesKind, "");
	page.render(<Probe workspace={page.pi} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-failure]")?.textContent, "此处无法使用角色预设。");
});

it("startReady blocks sending when the profile catalog was refused", () => {
	const t = messages.in(undefined);
	assert.equal(startReady({ loading: false, failure: undefined }, true, {}, []), true);
	assert.equal(startReady({ loading: true, failure: undefined }, true, {}, []), false);
	assert.equal(startReady({ loading: false, failure: t("pickerProfilesUnavailable") }, true, {}, []), false);
	assert.equal(startReady({ loading: false, failure: undefined }, false, {}, []), false);
	assert.equal(startReady({ loading: false, failure: undefined }, true, undefined, []), false);
	assert.equal(startReady({ loading: false, failure: undefined }, true, {}, undefined), false);
});

it("createBlocked reports a refused parent catalog before a session-only profile", () => {
	const t = messages.in(undefined);
	const profile = defaultProfiles[0]!;
	const refusal = t("pickerProfilesUnavailable");
	assert.equal(createBlocked({ loading: true, failure: refusal, profiles: [] }, profile, t), t("pickerNoParent"));
	assert.equal(createBlocked({ loading: false, failure: refusal, profiles: [] }, profile, t), refusal);
	assert.equal(
		createBlocked({ loading: false, failure: undefined, profiles: [] }, profile, t),
		t("pickerSessionOnly"),
	);
	assert.equal(createBlocked({ loading: false, failure: undefined, profiles: [profile] }, profile, t), undefined);
});
