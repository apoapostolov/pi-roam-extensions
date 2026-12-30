// The texts people read: the tools kind's switches and the settings face. Written once here, in English.

import { humanizerPlugin } from "./plugin.ts";

export const messages = humanizerPlugin.messages({
	en: {
		title: "Humanizer",
		toolsNote:
			"The agent can check prose it writes for people with Humanizer's editorial checks. Nothing checks your replies unless the agent asks it to.",
		toolsHidden: "Off here: agents here and below get no Humanizer tools.",
		settingsHeadTools: "Agent tools",
		checkSwitch: "Check a document",
		checkSwitchLine: "Runs the editorial checks over text or files: READMEs, CHANGELOGs and docs.",
		planSwitch: "Read the review guidance",
		planSwitchLine: "Says what a finding means, how to repair it, and which patterns only a reader can judge.",
		tickRead: "See the writing settings",
		tickEdit: "Edit the writing settings",
		settingsNote:
			"How Humanizer reads the prose the agent checks. The register follows the file name (a README, a CHANGELOG and docs pages read as docs) unless you pick one here.",
		contextLabel: "Register",
		contextDescription: "The kind of writing to judge by. Auto takes it from the file name.",
		contextAuto: "Auto (from the file name)",
		contextDocs: "Docs: READMEs, CHANGELOGs, guides",
		contextTechnicalBlog: "Technical blog",
		contextBlog: "Blog",
		contextCasual: "Casual",
		contextLinkedin: "LinkedIn",
		contextInvestorEmail: "Investor email",
		proseEmDashLabel: "Flag every prose em dash",
		proseEmDashDescription: "A bullet's label separator and an em dash in a table stay allowed.",
		bannedWordsLabel: "Words to flag",
		bannedWordsDescription: "Your own avoid list, separated by commas. Any occurrence is reported.",
		bannedWordsPlaceholder: "leverage, seamless, delve",
		bannedWordsNone: "None",
		saveValue: "Save",
	},
});
