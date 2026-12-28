// The names the plugin installs its tool under: the tools kind's agent form, and the show verb. Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { GenuiToolsKind } from "./contract.ts";

/** The tools' namespace: the genui tools kind's. */
export const GENUI_TOOLS = agentKind(GenuiToolsKind.name);

/** `show`: draws a board of blocks in the reply; the person's response comes back as the next message. */
export const GENUI_SHOW = agentTool(GenuiToolsKind.name, "show");

/** `find-photos` (`apo__genui__tools__find_photos`): searches real photos for an images or image block. */
export const GENUI_FIND_PHOTOS = agentTool(GenuiToolsKind.name, "find-photos");

/** check_render_capability: whether this surface draws boards, and with which block kinds. */
export const GENUI_CHECK_RENDER = agentTool(GenuiToolsKind.name, "check_render_capability");

/** block_guide: the compact menu of block kinds (one line each), beside the full catalog. */
export const GENUI_BLOCK_GUIDE = agentTool(GenuiToolsKind.name, "block_guide");

/** market_history: prices for tickers from Yahoo Finance. */
export const GENUI_MARKET_HISTORY = agentTool(GenuiToolsKind.name, "market_history");

/** standin_photos: a testing aid standing in for an image tool (https, local, broken or failed). */
export const GENUI_STANDIN_PHOTOS = agentTool(GenuiToolsKind.name, "standin_photos");

/** recipes: the menu of recipes that ship with the plugin. */
export const GENUI_RECIPES = agentTool(GenuiToolsKind.name, "recipes");

/** save_recipe: checks a new recipe and keeps it when every check passes. */
export const GENUI_SAVE_RECIPE = agentTool(GenuiToolsKind.name, "save_recipe");

/** videos: looks up a YouTube or Vimeo video's own facts (name, by, ratio, poster) through oEmbed. */
export const GENUI_VIDEOS = agentTool(GenuiToolsKind.name, "videos");

/** board_page: a board as one self-contained HTML page. */
export const GENUI_BOARD_PAGE = agentTool(GenuiToolsKind.name, "board_page");

/** prompt_ideas: the ✦ prompt ideas: shipped templates with their blanks, and saved prompts. */
export const GENUI_PROMPT_IDEAS = agentTool(GenuiToolsKind.name, "prompt_ideas");

/** assistant: the personal-assistant loop — waiting items, their states, and ideas recorded for them. */
export const GENUI_ASSISTANT = agentTool(GenuiToolsKind.name, "assistant");

/** dashboard: saves a board as a kept (live) dashboard and opens it from the store. */
export const GENUI_DASHBOARD = agentTool(GenuiToolsKind.name, "dashboard");

/** boards: saved boards — list, get, save (updates in place), live, remove. */
export const GENUI_BOARDS = agentTool(GenuiToolsKind.name, "boards");
